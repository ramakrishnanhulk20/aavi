// Covers one burst of 100 concurrent GET /api/count requests in one instance: one census call,
// one draw from count-refresh, and the same reply for every request.
// It does not cover separate server instances, the real limiter or the real census.
// The field check is stubbed to ok here. It is covered in routes.count.fieldCheck.test.ts.
import { afterEach, describe, expect, it, vi } from "vitest";

const gate = vi.hoisted(() => ({ beforeRequest: vi.fn() }));

vi.mock("@aavi/sources", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aavi/sources")>()),
  census: vi.fn(),
  sourceAsOf: vi.fn(),
  checkFields: vi.fn(async () => "ok"),
}));
vi.mock("../src/db", () => ({ readStoreRows: vi.fn(), WINDOW_DAYS: 90 }));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));
vi.mock("../src/limits", () => ({
  limits: () => ({ allowClient: async () => true, beforeRequest: gate.beforeRequest }),
}));

import { census, sourceAsOf } from "@aavi/sources";
import type { Census } from "@aavi/sources";

import { GET } from "../app/api/count/route";

const COUNTED = {
  source: "detroit",
  takenAt: "2025-03-02T10:15:00.000Z",
  version: "12",
  basis: "combined sides",
  total: 10,
  counts: { lead: 4, "non-lead": 5, unknown: 1 },
  rawCounts: { Lead: 4 },
} as unknown as Census;

const AS_OF = { date: "2025-02-27", basis: "dataset last updated" } as const;

const countMock = vi.mocked(census);
const asOfMock = vi.mocked(sourceAsOf);

afterEach(() => {
  countMock.mockReset();
  asOfMock.mockReset();
  gate.beforeRequest.mockReset();
});

describe("GET /api/count, concurrent requests", () => {
  /** **Property 20: Concurrent count requests share one upstream call.** **Validates: Requirements 9.4** */
  it("makes one census call for 100 concurrent requests", async () => {
    gate.beforeRequest.mockResolvedValue(true);
    let release: (value: Census) => void = () => {};
    countMock.mockImplementation(
      () => new Promise<Census>((resolve) => (release = resolve)),
    );
    asOfMock.mockResolvedValue(AS_OF);

    const pending = Array.from({ length: 100 }, () =>
      GET(new Request("https://aavi.example/api/count")),
    );
    // Let every request reach the route while the one refresh is still open.
    await new Promise((resolve) => setTimeout(resolve, 50));
    release(COUNTED);

    const responses = await Promise.all(pending);
    const bodies = await Promise.all(responses.map((response) => response.json()));

    expect(countMock).toHaveBeenCalledTimes(1);
    expect(gate.beforeRequest.mock.calls.filter(([label]) => label === "count-refresh")).toHaveLength(1);
    for (const body of bodies) expect(body).toEqual(bodies[0]);
    expect(bodies[0].total).toBe(10);
  });
});
