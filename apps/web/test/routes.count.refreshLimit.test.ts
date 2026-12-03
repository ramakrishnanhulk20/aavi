// Covers the count-refresh draw (a seventh draw in 60 seconds is refused with no census call),
// the short cache window on a failed or refused refresh, and the Retry-After header on a 429.
// It does not cover the real limiter's window, the Detroit cap or the time budget.
// The field check is stubbed to ok here. It is covered in routes.count.fieldCheck.test.ts.
import { afterEach, describe, expect, it, vi } from "vitest";

const gate = vi.hoisted(() => ({
  allowClient: true,
  refreshDraws: 0,
  refreshCap: 6,
  labels: [] as string[],
}));

vi.mock("@aavi/sources", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aavi/sources")>()),
  census: vi.fn(),
  sourceAsOf: vi.fn(),
  checkFields: vi.fn(async () => "ok"),
}));
vi.mock("../src/db", () => ({ readStoreRows: vi.fn(), WINDOW_DAYS: 90 }));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));
vi.mock("../src/limits", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/limits")>()),
  limits: () => ({
    allowClient: async () => gate.allowClient,
    beforeRequest: async (label: string) => {
      gate.labels.push(label);
      if (label !== "count-refresh") return true;
      gate.refreshDraws += 1;
      return gate.refreshDraws <= gate.refreshCap;
    },
  }),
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

const get = () => GET(new Request("https://aavi.example/api/count"));

afterEach(() => {
  countMock.mockReset();
  asOfMock.mockReset();
  gate.allowClient = true;
  gate.refreshDraws = 0;
  gate.labels = [];
});

describe("GET /api/count, refresh limit", () => {
  it("refuses a seventh draw within 60 seconds with no census call", async () => {
    countMock.mockResolvedValue(COUNTED);
    asOfMock.mockResolvedValue(AS_OF);
    for (let i = 0; i < 6; i += 1) {
      const body = await (await get()).json();
      expect(body.total).toBe(10);
    }
    expect(countMock).toHaveBeenCalledTimes(6);

    const response = await get();
    const text = await response.text();
    expect(countMock).toHaveBeenCalledTimes(6);
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toMatch(/counts|total/);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=30");
  });

  it("draws from count-refresh before the census call", async () => {
    const order: string[] = [];
    countMock.mockImplementation(async () => {
      order.push(`census after ${gate.labels.join(",")}`);
      return COUNTED;
    });
    asOfMock.mockResolvedValue(AS_OF);
    await get();
    expect(order).toEqual(["census after count-refresh"]);
  });

  it("carries s-maxage=30 when the refresh fails, not the full cache window", async () => {
    countMock.mockRejectedValue(new Error("upstream down"));
    asOfMock.mockResolvedValue(AS_OF);
    const response = await get();
    const cache = response.headers.get("Cache-Control") ?? "";
    expect(cache).toContain("s-maxage=30");
    expect(cache).not.toContain("s-maxage=600");
    expect(await response.json()).toEqual({ state: "source-unavailable" });
  });

  it("sends Retry-After as a positive whole number of seconds on a 429", async () => {
    gate.allowClient = false;
    const response = await get();
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toMatch(/^[1-9]\d*$/);
    expect(countMock).not.toHaveBeenCalled();
  });
});
