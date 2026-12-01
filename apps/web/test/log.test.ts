// Covers the log line shape and escaping only. It does not cover where routes
// call writeLog, or how the host collects console output.
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatLogLine, writeLog } from "../src/log";

const BUILDING = "1 Pennsylvania Ave NW, Washington, DC";
const CONFIRM = "confirm-9f3a1c";
const CLIENT_KEY = "client-key-77d2e0";

afterEach(() => vi.restoreAllMocks());

describe("formatLogLine", () => {
  it("holds only the four fields", () => {
    const out = JSON.parse(
      formatLogLine({ route: "/api/lookup", state: "answer", sourceKeys: ["dc"], elapsedMs: 12.4 }),
    );
    expect(Object.keys(out)).toEqual(["route", "state", "sourceKeys", "elapsedMs"]);
    expect(out).toEqual({ route: "/api/lookup", state: "answer", sourceKeys: ["dc"], elapsedMs: 12 });
  });

  it("escapes newlines and control characters from upstream text", () => {
    const line = formatLogLine({
      route: "/a\nb\r",
      state: "x\u0000y\u007f\u0085\u2028\u2029",
      sourceKeys: ["k\t\"q\""],
      elapsedMs: 1,
    });
    expect(line).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/);
    expect(JSON.parse(line.replace(/\\u(007f|0085|2028|2029)/g, "")).route).toBe("/a\nb\r");
  });

  it("turns a bad elapsed time into zero", () => {
    expect(JSON.parse(formatLogLine({ route: "r", state: "s", sourceKeys: [], elapsedMs: NaN })).elapsedMs).toBe(0);
    expect(JSON.parse(formatLogLine({ route: "r", state: "s", sourceKeys: [], elapsedMs: -5 })).elapsedMs).toBe(0);
  });
});

describe("writeLog", () => {
  it("writes one line and never a planted address, confirm string or Client_Key", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    writeLog({ route: "/api/lookup", state: "answer", sourceKeys: ["dc", "nys"], elapsedMs: 40 });
    expect(spy).toHaveBeenCalledTimes(1);
    const text = String(spy.mock.calls[0]?.[0]);
    expect(text.split("\n")).toHaveLength(1);
    for (const secret of [BUILDING, CONFIRM, CLIENT_KEY]) expect(text).not.toContain(secret);
  });
});
