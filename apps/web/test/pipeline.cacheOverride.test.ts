// Covers cacheOverride on a handler outcome replacing the route's default Cache-Control.
// It does not cover the default cache windows themselves or any route handler.
import { describe, expect, it } from "vitest";

import { runPipeline, type PipelineDeps } from "../src/pipeline";

const request = () => new Request("https://aavi.example/api/count", { method: "GET" });

const open: Partial<PipelineDeps> = {
  runGuard: async () => ({ ok: true }),
  clientKey: () => "client-1",
  limits: () => ({ allowClient: async () => true, beforeRequest: async () => true }),
  writeLog: () => {},
};

describe("cacheOverride", () => {
  it("replaces the default Cache-Control of an ok count reply", async () => {
    const response = await runPipeline(
      request(),
      "count",
      async () => ({ body: { state: "x" }, state: "x", cacheOverride: "public, s-maxage=30" }),
      open,
    );
    expect(response.headers.get("Cache-Control")).toBe("public, s-maxage=30");
  });

  it("leaves the default Cache-Control alone when no override is given", async () => {
    const response = await runPipeline(
      request(),
      "count",
      async () => ({ body: { state: "x" }, state: "x" }),
      open,
    );
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=600");
  });
});
