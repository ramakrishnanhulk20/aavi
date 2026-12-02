// Covers the 25 second budget of the check route with fake timers: a sampler that never finishes
// ends in source-unavailable with no class, and a sampler that finishes inside the budget still answers.
// It does not cover the budget helper itself, the real sampler or the cities' servers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@aavi/sources", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aavi/sources")>()),
  checkSample: vi.fn(),
}));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));
vi.mock("../src/limits", () => ({
  limits: () => ({ allowClient: async () => true, beforeRequest: async () => {} }),
}));

import { checkSample } from "@aavi/sources";
import type { CheckResult } from "@aavi/sources";

import { GET } from "../app/api/check/route";

const sample = vi.mocked(checkSample);

const request = () => new Request("https://aavi.example/api/check?source=dc", { method: "GET" });

const RESULT = {
  source: "DC Water service line inventory",
  asOf: { date: "2024-06-30", basis: "record date" },
  rows: [],
} as unknown as CheckResult;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  sample.mockReset();
});

describe("GET /api/check, time budget", () => {
  it("ends in source-unavailable with no class when the sampler is still running at 25 seconds", async () => {
    sample.mockImplementation(
      () => new Promise<CheckResult>((resolve) => setTimeout(() => resolve(RESULT), 60_000)),
    );
    const pending = GET(request());
    await vi.advanceTimersByTimeAsync(25_000);
    const response = await pending;
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toContain("class");
  });

  it("still answers when the sampler finishes before the budget", async () => {
    sample.mockImplementation(
      () => new Promise<CheckResult>((resolve) => setTimeout(() => resolve(RESULT), 24_000)),
    );
    const pending = GET(request());
    await vi.advanceTimersByTimeAsync(24_000);
    const body = await (await pending).json();
    expect(Object.keys(body).sort()).toEqual(["asOf", "rows", "source"]);
  });
});
