// Covers the 8 second time budget on the Store read in GET /api/cities (a read that never ends gives the
// store-unavailable reply with no class) and the Retry-After header on a 429 from this route.
// It does not cover the shaping rules, the Guard, a real Postgres server or the real limiter.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gate = vi.hoisted(() => ({ allow: true }));

vi.mock("../src/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/db")>()),
  readStoreRows: vi.fn(),
}));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));
vi.mock("../src/limits", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/limits")>()),
  limits: () => ({ allowClient: async () => gate.allow, beforeRequest: async () => {} }),
}));

import { GET } from "../app/api/cities/route";
import { readStoreRows } from "../src/db";

const read = vi.mocked(readStoreRows);

const get = () => new Request("https://aavi.example/api/cities", { method: "GET" });

beforeEach(() => {
  gate.allow = true;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  read.mockReset();
});

describe("GET /api/cities time budget", () => {
  it("gives store-unavailable with no class when the Store read does not finish in 8 seconds", async () => {
    vi.useFakeTimers();
    read.mockReturnValue(new Promise(() => {}));
    let response: Response | undefined;
    void GET(get()).then((r) => {
      response = r;
    });
    await vi.advanceTimersByTimeAsync(8_001);
    expect(response).toBeDefined();
    const text = await response!.text();
    expect(response!.status).toBe(503);
    expect(JSON.parse(text)).toEqual({ state: "store-unavailable" });
    expect(text).not.toMatch(/"class"|"cities"/);
    expect(response!.headers.get("Cache-Control")).toBe("no-store");
  });

  it("still waits for a read that finishes inside the budget", async () => {
    vi.useFakeTimers();
    read.mockReturnValue(new Promise((resolve) => setTimeout(() => resolve({ census: [], fields: [] }), 5_000)));
    let response: Response | undefined;
    void GET(get()).then((r) => {
      response = r;
    });
    await vi.advanceTimersByTimeAsync(5_001);
    expect(response).toBeDefined();
    expect(response!.status).toBe(200);
  });
});

describe("GET /api/cities rate limit", () => {
  it("sends Retry-After as a positive whole number of seconds on a 429", async () => {
    gate.allow = false;
    const response = await GET(get());
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toMatch(/^[1-9]\d*$/);
    expect(read).not.toHaveBeenCalled();
  });
});
