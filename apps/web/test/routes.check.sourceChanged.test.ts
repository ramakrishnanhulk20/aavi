// Covers the check route reply for source-changed (exact keys, no class, no error text) and the
// Retry-After header on a 429. It does not cover the guard refusals, the real limiter or the engine.
import { afterEach, describe, expect, it, vi } from "vitest";

const gate = vi.hoisted(() => ({ allow: true }));

vi.mock("@aavi/sources", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aavi/sources")>()),
  checkSample: vi.fn(),
}));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));
vi.mock("../src/limits", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/limits")>()),
  limits: () => ({ allowClient: async () => gate.allow, beforeRequest: async () => {} }),
}));

import { checkSample } from "@aavi/sources";
import type { CheckResult } from "@aavi/sources";

import { GET } from "../app/api/check/route";

const sample = vi.mocked(checkSample);

const request = () => new Request("https://aavi.example/api/check?source=dc", { method: "GET" });

afterEach(() => {
  sample.mockReset();
  gate.allow = true;
});

describe("GET /api/check, source-changed and 429", () => {
  it("returns only the state for source-changed, with no class and no error text", async () => {
    sample.mockResolvedValue({ state: "source-changed" } as unknown as CheckResult);
    const response = await GET(request());
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ state: "source-changed" });
    expect(text).not.toContain("class");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("sends Retry-After as a positive whole number of seconds on a 429", async () => {
    gate.allow = false;
    const response = await GET(request());
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toMatch(/^[1-9]\d*$/);
    expect(sample).not.toHaveBeenCalled();
  });
});
