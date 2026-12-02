// Covers the count route's 20-second time budget with fake timers: a census that never answers
// ends in source-unavailable with no counts. It does not cover the refresh limit, the cache
// window or the real census.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@aavi/sources", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aavi/sources")>()),
  census: vi.fn(),
  sourceAsOf: vi.fn(),
}));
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
});
afterEach(() => {
  vi.useRealTimers();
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
