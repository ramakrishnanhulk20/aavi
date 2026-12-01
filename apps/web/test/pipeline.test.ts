// Covers the order of steps in runPipeline, the missing client, limiter denial,
// a thrown handler and the log line. It does not cover the real guard checks, the
// real limiter, the route handlers, or the cache headers of success replies.
import { describe, expect, it } from "vitest";

import { runPipeline, type PipelineDeps } from "../src/pipeline";
import { jsonResponse } from "../src/response";
import type { LogLine } from "../src/log";

const ADDRESS = "1600 Pennsylvania Ave NW, Washington, DC";
const request = () =>
  new Request("https://aavi.example/api/lookup", {
    method: "POST",
    body: JSON.stringify({ address: ADDRESS }),
  });

function harness(options: { client?: string | null; allow?: boolean; guardOk?: boolean } = {}) {
  const calls: string[] = [];
  const logs: LogLine[] = [];
  const overrides: Partial<PipelineDeps> = {
    runGuard: async () => {
      calls.push("guard");
      return options.guardOk === false
        ? { ok: false, response: jsonResponse("lookup", { state: "refused" }, false, 403) }
        : { ok: true };
    },
    clientKey: () => (options.client === undefined ? "client-1" : options.client),
    limits: () => ({
      allowClient: async () => {
        calls.push("limiter");
        return options.allow ?? true;
      },
      beforeRequest: async () => true,
    }),
    writeLog: (line) => logs.push(line),
  };
  return { calls, logs, overrides };
}

describe("runPipeline", () => {
  it("runs the guard, then the limiter, then the handler", async () => {
    const { calls, overrides } = harness();
    const response = await runPipeline(
      request(),
      "lookup",
      async () => {
        calls.push("handler");
        return { body: { state: "answered" }, state: "answered" };
      },
      overrides,
    );
    expect(calls).toEqual(["guard", "limiter", "handler"]);
    expect(response.status).toBe(200);
  });

  it("stops at a guard refusal before the limiter and handler", async () => {
    const { calls, logs, overrides } = harness({ guardOk: false });
    const response = await runPipeline(
      request(),
      "lookup",
      async () => {
        calls.push("handler");
        return { body: {}, state: "answered" };
      },
      overrides,
    );
    expect(response.status).toBe(403);
    expect(calls).toEqual(["guard"]);
    expect(logs[0]?.state).toBe("refused");
  });

  it("answers 400 when there is no client address, with no limiter or handler call", async () => {
    const { calls, overrides } = harness({ client: null });
    const response = await runPipeline(
      request(),
      "lookup",
      async () => {
        calls.push("handler");
        return { body: {}, state: "answered" };
      },
      overrides,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ state: "refused", reason: "no-client" });
    expect(calls).toEqual(["guard"]);
  });

  it("answers 429 when the limiter denies, with no handler call", async () => {
    const { calls, overrides } = harness({ allow: false });
    const response = await runPipeline(
      request(),
      "lookup",
      async () => {
        calls.push("handler");
        return { body: {}, state: "answered" };
      },
      overrides,
    );
    expect(response.status).toBe(429);
    expect(calls).toEqual(["guard", "limiter"]);
  });

  it("turns a throw into the fixed failure body with no stack or message text", async () => {
    const { logs, overrides } = harness();
    const response = await runPipeline(
      request(),
      "lookup",
      async () => {
        throw new Error(`boom for ${ADDRESS}`);
      },
      overrides,
    );
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toMatch(/boom|Error|\bat\b.*\(|\.ts|1600/);
    expect(logs[0]?.state).toBe("source-unavailable");
  });

  it("uses the route's fixed status for a thrown count handler", async () => {
    const { overrides } = harness();
    const response = await runPipeline(
      request(),
      "count",
      async () => {
        throw new Error("x");
      },
      overrides,
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("writes one log line with only the route, state, source keys and timing", async () => {
    const { logs, overrides } = harness();
    await runPipeline(
      request(),
      "lookup",
      async ({ report }) => {
        report.addSourceKeys("dc", "census", "dc");
        return { body: { address: ADDRESS }, state: "answered" };
      },
      overrides,
    );
    expect(logs).toHaveLength(1);
    expect(logs[0]?.sourceKeys).toEqual(["dc", "census"]);
    const line = JSON.stringify(logs[0]);
    expect(line).not.toContain("1600");
    expect(line).not.toContain("client-1");
    expect(Object.keys(logs[0]!).sort()).toEqual(["elapsedMs", "route", "sourceKeys", "state"]);
  });

  it("keeps the address out of the log line when the handler throws", async () => {
    const { logs, overrides } = harness();
    await runPipeline(
      request(),
      "check",
      async ({ report }) => {
        report.addSourceKeys("dc");
        throw new Error(ADDRESS);
      },
      overrides,
    );
    expect(JSON.stringify(logs)).not.toContain("Pennsylvania");
  });
});
