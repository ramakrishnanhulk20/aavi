// Covers one shared 20-second deadline across the count refresh's two outside steps (the field
// check, then the census with the source date), using fake timers. It does not cover the cache
// window, the refresh limit, the real census or the field check's outcomes. Both steps are stubs
// whose only job is to take a set time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@aavi/sources", async (importOriginal) => {
  const real = await importOriginal<typeof import("@aavi/sources")>();
  return { ...real, census: vi.fn(), sourceAsOf: vi.fn(), checkFields: vi.fn() };
});
vi.mock("../src/db", () => ({ readStoreRows: vi.fn(), WINDOW_DAYS: 90 }));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));
vi.mock("../src/limits", () => ({
  limits: () => ({ allowClient: async () => true, beforeRequest: async () => true }),
}));

import { census, checkFields, sourceAsOf } from "@aavi/sources";
import type { Census } from "@aavi/sources";

import { GET } from "../app/api/count/route";

const fieldsMock = vi.mocked(checkFields);
const countMock = vi.mocked(census);
const asOfMock = vi.mocked(sourceAsOf);

const counted: Census = {
  source: "detroit",
  takenAt: "2025-03-01T00:00:00.000Z",
  total: 3,
  counts: { lead: 1, unknown: 1, "non-lead": 1 },
  basis: "records",
  version: "v1",
} as unknown as Census;

function after<T>(ms: number, value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

function ask(): { settled: () => boolean; response: Promise<Response> } {
  let done = false;
  const response = GET(new Request("https://aavi.example/api/count")).then((r) => {
    done = true;
    return r;
  });
  return { settled: () => done, response };
}

beforeEach(() => {
  vi.useFakeTimers();
  asOfMock.mockResolvedValue({ date: "2025-02-27", basis: "dataset last updated" });
});
afterEach(() => {
  vi.useRealTimers();
  fieldsMock.mockReset();
  countMock.mockReset();
  asOfMock.mockReset();
});

describe("GET /api/count, shared deadline", () => {
  /** **Validates: Requirements 14.2, 14.3** */
  it("gives the census only the time the field check left", async () => {
    fieldsMock.mockImplementation(() => after(15_000, "ok" as const));
    countMock.mockImplementation(() => new Promise<Census>(() => {}));

    const { settled, response } = ask();
    await vi.advanceTimersByTimeAsync(19_000);
    expect(settled()).toBe(false);
    // 15 seconds spent, so 5 remain. A fresh 20 would hold the answer until 35 seconds.
    await vi.advanceTimersByTimeAsync(2_000);
    expect(settled()).toBe(true);
    expect(countMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(await (await response).text())).toEqual({ state: "source-unavailable" });
  });

  /** **Validates: Requirements 14.4, 14.5** */
  it("never starts the census when the field check used the whole deadline", async () => {
    fieldsMock.mockImplementation(() => after(20_000, "ok" as const));
    countMock.mockResolvedValue(counted);

    const { response } = ask();
    await vi.advanceTimersByTimeAsync(20_500);

    const reply = await response;
    const text = await reply.text();
    expect(countMock).not.toHaveBeenCalled();
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toMatch(/counts|total/);
    expect(reply.headers.get("Cache-Control")).toContain("s-maxage=30");
  });

  /** **Validates: Requirements 14.2, 14.7** */
  it("finishes a refresh inside one 20-second limit in total", async () => {
    fieldsMock.mockImplementation(() => after(10_000, "ok" as const));
    countMock.mockImplementation(() => after(15_000, counted));

    const { settled, response } = ask();
    await vi.advanceTimersByTimeAsync(20_500);
    expect(settled()).toBe(true);
    const text = await (await response).text();
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toMatch(/counts|total/);
  });
});
