// Covers the response keys of GET /api/count, askedAt apart from asOf, the cache header on success,
// the short s-maxage=30 window and 503 on a census failure, a non-answer with no census call when the
// count-refresh draw is refused, and that the Store is never read.
// It does not cover the real census, the real limiter, the guard refusals or Detroit's server, and not
// the field check's own outcomes (routes.count.fieldCheck.test.ts): census and sourceAsOf are replaced
// with in-memory results, the limiter always allows, and the field list is a stub that matches.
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
import { readStoreRows } from "../src/db";

const COUNTED_AT = "2025-03-02T10:15:00.000Z";
const AS_OF = { date: "2025-02-27", basis: "dataset last updated" } as const;

const COUNTED = {
  source: "detroit",
  takenAt: COUNTED_AT,
  version: "12",
  basis: "combined sides",
  total: 10,
  counts: { lead: 4, "non-lead": 5, unknown: 1 },
  rawCounts: { Lead: 4 },
} as unknown as Census;

const KEYS = ["asOf", "askedAt", "basis", "counts", "name", "source", "total", "version"];

const countMock = vi.mocked(census);
const asOfMock = vi.mocked(sourceAsOf);

function get(): Request {
  return new Request("https://aavi.example/api/count");
}

// The count route now reads Detroit's field list first. This list matches the spec, 20 minutes
// after the last test file's clock, so the engine's cache never carries over.
let clock = Date.UTC(2042, 0, 1);

beforeEach(() => {
  clock += 20 * 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock);
  vi.stubGlobal("fetch", async (input: unknown) => {
    if (!String(input).startsWith(shared.endpoint)) throw new Error("unexpected outside call");
    const fields = shared.names.map((name) => ({ name, type: "text" }));
    return new Response(JSON.stringify({ fields }), { status: 200 });
  });
  gate.beforeRequest.mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  countMock.mockReset();
  asOfMock.mockReset();
  gate.beforeRequest.mockReset();
  vi.mocked(readStoreRows).mockClear();
});

describe("GET /api/count", () => {
  it("returns exactly the count keys, with askedAt apart from asOf", async () => {
    countMock.mockResolvedValue(COUNTED);
    asOfMock.mockResolvedValue(AS_OF);
    const response = await GET(get());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(KEYS);
    expect(body.source).toBe("detroit");
    expect(body.askedAt).toBe(COUNTED_AT);
    expect(body.asOf).toEqual(AS_OF);
    expect(body.askedAt).not.toBe(body.asOf.date);
    expect(body.total).toBe(10);
    expect(body.counts).toEqual(COUNTED.counts);
    expect(body.basis).toBe("combined sides");
    expect(body.version).toBe("12");
    expect(body).not.toHaveProperty("rawCounts");
  });

  it("passes the date-not-published words through as asOf", async () => {
    countMock.mockResolvedValue(COUNTED);
    asOfMock.mockResolvedValue("date not published");
    const body = await (await GET(get())).json();
    expect(body.asOf).toBe("date not published");
    expect(body.askedAt).toBe(COUNTED_AT);
  });

  it("is cacheable on success", async () => {
    countMock.mockResolvedValue(COUNTED);
    asOfMock.mockResolvedValue(AS_OF);
    const response = await GET(get());
    expect(response.headers.get("Cache-Control")).toBe(
      "public, s-maxage=600, stale-while-revalidate=60",
    );
  });

  it("gives 503, a 30 second cache and no class when the census fails", async () => {
    countMock.mockRejectedValue(new Error("upstream said 500 for https://secret.example"));
    asOfMock.mockResolvedValue(AS_OF);
    const response = await GET(get());
    const text = await response.text();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("public, s-maxage=30");
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toMatch(/secret|500|counts|total/);
  });

  it("gives a non-answer with no census call when the count-refresh draw is refused", async () => {
    gate.beforeRequest.mockResolvedValue(false);
    countMock.mockResolvedValue(COUNTED);
    asOfMock.mockResolvedValue(AS_OF);
    const response = await GET(get());
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, s-maxage=30");
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toMatch(/counts|total/);
    expect(gate.beforeRequest).toHaveBeenCalledWith("count-refresh");
    expect(countMock).not.toHaveBeenCalled();
  });

  it("gives 503 when the source date read fails", async () => {
    countMock.mockResolvedValue(COUNTED);
    asOfMock.mockRejectedValue(new Error("down"));
    const response = await GET(get());
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("public, s-maxage=30");
    expect(await response.json()).toEqual({ state: "source-unavailable" });
  });

  it("answers 200 with no-store when only the date read failed", async () => {
    countMock.mockResolvedValue(COUNTED);
    asOfMock.mockResolvedValue("date unavailable");
    const response = await GET(get());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body.asOf).toBe("date unavailable");
    expect(body.total).toBe(10);
  });

  it("never reads the Store, on success or failure", async () => {
    countMock.mockResolvedValue(COUNTED);
    asOfMock.mockResolvedValue(AS_OF);
    await GET(get());
    countMock.mockRejectedValue(new Error("down"));
    await GET(get());
    expect(readStoreRows).not.toHaveBeenCalled();
  });
});
