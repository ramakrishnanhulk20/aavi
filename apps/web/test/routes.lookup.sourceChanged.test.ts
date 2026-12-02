// Covers the lookup route reply for source-changed (exact keys, no class, no error text) and the
// Retry-After header on a 429. It does not cover the guard refusals, the real limiter or the engine.
import { afterEach, describe, expect, it, vi } from "vitest";

const gate = vi.hoisted(() => ({ allow: true }));

vi.mock("@aavi/sources", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aavi/sources")>()),
  lookupAddress: vi.fn(),
}));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));
vi.mock("../src/limits", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/limits")>()),
  limits: () => ({ allowClient: async () => gate.allow, beforeRequest: async () => {} }),
}));

import { lookupAddress } from "@aavi/sources";
import type { LookupResult } from "@aavi/sources";

import { POST } from "../app/api/lookup/route";

const lookup = vi.mocked(lookupAddress);

function post(): Request {
  return new Request("https://aavi.example/api/lookup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: "1600 Pennsylvania Ave NW, Washington, DC 20500" }),
  });
}

afterEach(() => {
  lookup.mockReset();
  gate.allow = true;
});

describe("POST /api/lookup, source-changed and 429", () => {
  it("returns only the state for source-changed, with no class and no error text", async () => {
    lookup.mockResolvedValue({ state: "source-changed" } as unknown as LookupResult);
    const response = await POST(post());
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ state: "source-changed" });
    expect(text).not.toContain("class");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("sends Retry-After as a positive whole number of seconds on a 429", async () => {
    gate.allow = false;
    const response = await POST(post());
    expect(response.status).toBe(429);
    const retry = response.headers.get("Retry-After");
    expect(retry).toMatch(/^[1-9]\d*$/);
    expect(lookup).not.toHaveBeenCalled();
  });
});
