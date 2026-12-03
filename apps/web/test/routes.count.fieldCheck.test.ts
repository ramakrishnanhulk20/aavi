// Covers the count route's check of Detroit's field list before the census: a changed or short list,
// an unreadable list, a matching list, the 15 minute cache and the per-source draw.
// It does not cover the census itself, the date read or the time budget. census and sourceAsOf are
// in-memory, and the field list is served by a stubbed fetch built from the spec's own covered names,
// so it says nothing about Detroit's real columns. Real shapes are covered by the engine's replay tests.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const shared = vi.hoisted(() => ({ names: [] as string[], endpoint: "" }));

vi.mock("@aavi/sources", async (importOriginal) => {
  const real = await importOriginal<typeof import("@aavi/sources")>();
  const feed = await import("../../../packages/sources/src/feed.js");
  const base = real.specs.get("detroit");
  if (base === undefined) throw new Error("test setup: detroit is not registered");
  const names = feed.fieldCoverage(base);
  const fieldsHash = feed.specFingerprint(
    base,
    names.map((name) => ({ name, type: "text" })),
  );
  shared.names = names;
  shared.endpoint = base.endpoint;
  const specs = new Map(real.specs);
  specs.set("detroit", { ...base, fieldsHash });
  return { ...real, census: vi.fn(), sourceAsOf: vi.fn(), specs };
});
vi.mock("../src/db", () => ({ readStoreRows: vi.fn(), WINDOW_DAYS: 90 }));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));

const gate = vi.hoisted(() => ({ beforeRequest: vi.fn() }));
vi.mock("../src/limits", () => ({
  limits: () => ({ allowClient: async () => true, beforeRequest: gate.beforeRequest }),
}));

import { census, sourceAsOf } from "@aavi/sources";
import type { Census } from "@aavi/sources";

import { GET } from "../app/api/count/route";

const MINUTE = 60_000;
const WINDOW = 15 * MINUTE;
const AS_OF = { date: "2025-02-27", basis: "dataset last updated" } as const;
const COUNTED = {
  source: "detroit",
  takenAt: "2025-03-02T10:15:00.000Z",
  version: "12",
  basis: "combined sides",
  total: 10,
  counts: { lead: 4, "non-lead": 5, unknown: 1 },
  rawCounts: { Lead: 4 },
} as unknown as Census;

type Mode = "match" | "type-changed" | "name-missing" | "down";
let mode: Mode = "match";
let clock = Date.UTC(2041, 0, 1);

const fieldFetch = vi.fn(async (input: unknown): Promise<Response> => {
  const url = String(input);
  if (!url.startsWith(shared.endpoint)) throw new Error("unexpected outside call");
  if (mode === "down") return new Response("{}", { status: 503 });
  const names = mode === "name-missing" ? shared.names.slice(1) : shared.names;
  const fields = names.map((name, at) => ({
    name,
    type: mode === "type-changed" && at === 0 ? "esriFieldTypeInteger" : "text",
  }));
  return new Response(JSON.stringify({ fields }), { status: 200, headers: { "content-type": "application/json" } });
});

const countMock = vi.mocked(census);
const asOfMock = vi.mocked(sourceAsOf);

function get(): Promise<Response> {
  return GET(new Request("https://aavi.example/api/count"));
}

beforeEach(() => {
  // A new clock per test, an hour on, so the engine's 15 minute cache never carries over
  // (one test moves the clock 15 minutes and 1 second ahead of its start).
  clock += 60 * MINUTE;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock);
  mode = "match";
  vi.stubGlobal("fetch", fieldFetch);
  gate.beforeRequest.mockImplementation(async () => true);
  countMock.mockResolvedValue(COUNTED);
  asOfMock.mockResolvedValue(AS_OF);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fieldFetch.mockClear();
  countMock.mockReset();
  asOfMock.mockReset();
  gate.beforeRequest.mockReset();
});

async function expectNonAnswer(state: string): Promise<void> {
  const response = await get();
  const text = await response.text();
  expect(JSON.parse(text)).toEqual({ state });
  expect(text).not.toMatch(/counts|total|lead/);
  expect(response.headers.get("Cache-Control")).not.toContain("s-maxage=600");
  expect(countMock).not.toHaveBeenCalled();
}

describe("GET /api/count, field check before the census", () => {
  /** **Validates: Requirements 3.1, 3.4** */
  it.each(["type-changed", "name-missing"] as const)(
    "answers source-changed with no number and no census call when the list has %s",
    async (changed) => {
      mode = changed;
      await expectNonAnswer("source-changed");
      expect(fieldFetch).toHaveBeenCalledTimes(1);
    },
  );

  /** **Validates: Requirements 3.2** */
  it("gives the number when the list matches", async () => {
    const response = await get();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.total).toBe(10);
    expect(body.counts).toEqual(COUNTED.counts);
    expect(fieldFetch).toHaveBeenCalledTimes(1);
    expect(countMock).toHaveBeenCalledTimes(1);
  });

  /** **Validates: Requirements 3.3, 3.4** */
  it("answers source-unavailable with no number and no census call when the list is unreadable", async () => {
    mode = "down";
    await expectNonAnswer("source-unavailable");
    expect(fieldFetch).toHaveBeenCalledTimes(1);
  });

  /** **Validates: Requirements 3.3** */
  it("does not keep a failed read, so the next call reads again and can answer", async () => {
    mode = "down";
    await expectNonAnswer("source-unavailable");
    mode = "match";
    const body = await (await get()).json();
    expect(body.total).toBe(10);
    expect(fieldFetch).toHaveBeenCalledTimes(2);
  });

  /** **Validates: Requirements 3.6** */
  it("reads the list once per 15 minutes, like a lookup", async () => {
    await get();
    vi.setSystemTime(clock + WINDOW);
    await get();
    expect(fieldFetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(clock + WINDOW + 1_000);
    await get();
    expect(fieldFetch).toHaveBeenCalledTimes(2);
  });

  /** **Validates: Requirements 3.7** */
  it("draws once for the source key per uncached read and none for a cached read", async () => {
    await get();
    const first = gate.beforeRequest.mock.calls.map((call) => call[0]);
    expect(first.filter((label) => label === "detroit")).toHaveLength(1);
    gate.beforeRequest.mockClear();
    await get();
    const second = gate.beforeRequest.mock.calls.map((call) => call[0]);
    expect(second).not.toContain("detroit");
  });

  /** **Validates: Requirements 3.7** */
  it("sends no field-list request and no census call when the source draw is refused", async () => {
    gate.beforeRequest.mockImplementation(async (label: string) => label !== "detroit");
    await expectNonAnswer("source-unavailable");
    expect(fieldFetch).not.toHaveBeenCalled();
  });
});
