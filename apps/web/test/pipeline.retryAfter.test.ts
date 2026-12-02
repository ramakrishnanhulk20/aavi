// Covers the Retry-After header on a limiter refusal from runPipeline and from tooManyRequests.
// It does not cover which window the real limiter used, or the guard and route handlers.
import { describe, expect, it } from "vitest";

import { runPipeline, type PipelineDeps } from "../src/pipeline";
import { tooManyRequests } from "../src/response";

const request = () =>
  new Request("https://aavi.example/api/count", { method: "GET" });

const denied: Partial<PipelineDeps> = {
  runGuard: async () => ({ ok: true }),
  clientKey: () => "client-1",
  limits: () => ({ allowClient: async () => false, beforeRequest: async () => true }),
  writeLog: () => {},
};

describe("Retry-After on 429", () => {
  it("is set by tooManyRequests as the given whole number of seconds", () => {
    const response = tooManyRequests(60);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
  });

  it("is present when the pipeline's limiter denies a client, on every route", async () => {
    for (const route of ["lookup", "check", "count", "cities"] as const) {
      const response = await runPipeline(
        request(),
        route,
        async () => ({ body: {}, state: "answered" }),
        denied,
      );
      expect(response.status).toBe(429);
      const value = response.headers.get("Retry-After");
      expect(value).toMatch(/^[1-9]\d*$/);
    }
  });
});
