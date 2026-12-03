// Covers the count route's 20-second time budget with fake timers: a census that never answers
// ends in source-unavailable with no counts. It does not cover the refresh limit, the cache
// window, the real census or the field check's outcomes (routes.count.fieldCheck.test.ts). The
// field list is a stub that matches, and it answers at once, so only the census is slow, and the
// census gets the whole 20 seconds. How the two steps share the limit is in
// routes.count.deadline.test.ts.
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
vi.mock("../src/limits", () => ({
  limits: () => ({ allowClient: async () => true, beforeRequest: async () => true }),
}));

import { census, sourceAsOf } from "@aavi/sources";
import type { Census } from "@aavi/sources";

import { GET } from "../app/api/count/route";

const countMock = vi.mocked(census);
const asOfMock = vi.mocked(sourceAsOf);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async (input: unknown) => {
    if (!String(input).startsWith(shared.endpoint)) throw new Error("unexpected outside call");
    const fields = shared.names.map((name) => ({ name, type: "text" }));
    return new Response(JSON.stringify({ fields }), { status: 200 });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  countMock.mockReset();
  asOfMock.mockReset();
});

describe("GET /api/count, time budget", () => {
  /** **Validates: Requirements 11.3** */
  it("ends in source-unavailable when the census is still running at 20 seconds", async () => {
    countMock.mockImplementation(() => new Promise<Census>(() => {}));
    asOfMock.mockResolvedValue({ date: "2025-02-27", basis: "dataset last updated" });

    let settled = false;
    const racing = GET(new Request("https://aavi.example/api/count")).then((response) => {
      settled = true;
      return response;
    });

    await vi.advanceTimersByTimeAsync(19_000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);

    const response = await racing;
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toMatch(/counts|total/);
    expect(response.headers.get("Cache-Control")).not.toContain("s-maxage=600");
  });
});
