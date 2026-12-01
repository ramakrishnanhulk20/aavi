// Covers the response keys of POST /api/lookup for an answer and for each non-answer state, the
// no-store header, a thrown lookup, the absence of any class on a non-answer, and the function log.
// It does not cover the real guard refusals, the real limiter, the cities' servers or the
// geocoder: lookupAddress is replaced with in-memory results and the limiter always allows.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@aavi/sources", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aavi/sources")>()),
  lookupAddress: vi.fn(),
}));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));
vi.mock("../src/limits", () => ({
  limits: () => ({ allowClient: async () => true, beforeRequest: async () => {} }),
}));

import { lookupAddress } from "@aavi/sources";
import type { LookupResult } from "@aavi/sources";

import { POST } from "../app/api/lookup/route";

const ADDRESS = "1600 Pennsylvania Ave NW, Washington, DC 20500";
const MATCHED = "1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500";
const CONFIRM = "1600 PENNSYLVANIA AVENUE NW, WASHINGTON, DC, 20500";

const lookup = vi.mocked(lookupAddress);

const ANSWER: LookupResult = {
  state: "answer",
  matchedAddress: MATCHED,
  class: "unknown",
  base: "unknown",
  wholeLine: "not-published",
  utilitySide: {
    class: "non-lead",
    parts: [{ field: "UTILITY_SIDE", role: "official", raw: "Copper", class: "non-lead" }],
  },
  homeSide: {
    class: "unknown",
    parts: [{ field: "HOME_SIDE", role: "official", raw: null, class: "unknown" }],
  },
  recordCount: 1,
  sourceName: "DC Water service line inventory",
  sourceUrl: "https://www.dcwater.com/lead-pipe-map",
  asOf: { date: "2024-06-30", basis: "record date" },
  source: "dc",
};

const NON_ANSWERS: { result: LookupResult; keys: string[] }[] = [
  { result: { state: "confirm-address", choices: [CONFIRM] }, keys: ["choices", "state"] },
  {
    result: { state: "more-than-one-address", choices: [MATCHED, CONFIRM], choicesCut: true },
    keys: ["choices", "choicesCut", "state"],
  },
  {
    result: { state: "not-covered", waterSystems: [{ id: "DC0000002", name: "DC Water" }] },
    keys: ["state", "waterSystems"],
  },
  { result: { state: "not-covered" }, keys: ["state"] },
  {
    result: {
      state: "could-not-confirm-utility",
      utilities: [{ name: "DC Water", publisherPage: "https://www.dcwater.com/lead-pipe-map" }],
    },
    keys: ["state", "utilities"],
  },
  { result: { state: "address-not-found" }, keys: ["state"] },
  { result: { state: "no-exact-match" }, keys: ["state"] },
  { result: { state: "could-not-confirm-unique-match" }, keys: ["state"] },
  { result: { state: "source-unavailable" }, keys: ["state"] },
] as { result: LookupResult; keys: string[] }[];

function post(body: unknown = { address: ADDRESS }): Request {
  return new Request("https://aavi.example/api/lookup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function hasClassKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasClassKey);
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([k, v]) => k === "class" || hasClassKey(v));
}

let logged: string[];

beforeEach(() => {
  logged = [];
  const capture = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "info").mockImplementation(capture);
  vi.spyOn(console, "warn").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
});

afterEach(() => {
  vi.restoreAllMocks();
  lookup.mockReset();
});

describe("POST /api/lookup", () => {
  it("returns exactly the answer keys, with no base class and no extra record", async () => {
    lookup.mockResolvedValue(ANSWER);
    const response = await POST(post());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(
      [
        "asOf",
        "class",
        "homeSide",
        "matchedAddress",
        "recordCount",
        "source",
        "sourceName",
        "sourceUrl",
        "state",
        "utilitySide",
        "wholeLine",
      ].sort(),
    );
    expect(body.class).toBe("unknown");
    expect(body.matchedAddress).toBe(MATCHED);
    expect(body.asOf).toEqual({ date: "2024-06-30", basis: "record date" });
    expect(body.wholeLine).toBe("not-published");
    expect(Object.keys(body.utilitySide).sort()).toEqual(["class", "parts"]);
    expect(Object.keys(body.utilitySide.parts[0]).sort()).toEqual(["class", "field", "raw", "role"]);
  });

  it("drops a source link that is not https", async () => {
    lookup.mockResolvedValue({ ...ANSWER, sourceUrl: "javascript:alert(1)" } as LookupResult);
    const body = await (await POST(post())).json();
    expect(body.sourceUrl).toBe("");
  });

  for (const { result, keys } of NON_ANSWERS) {
    it(`returns only ${keys.join(", ")} for ${result.state}, with no class`, async () => {
      lookup.mockResolvedValue(result);
      const response = await POST(post());
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(Object.keys(body).sort()).toEqual(keys);
      expect(body.state).toBe(result.state);
      expect(hasClassKey(body)).toBe(false);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    });
  }

  it("sends no-store on an answer", async () => {
    lookup.mockResolvedValue(ANSWER);
    expect((await POST(post())).headers.get("Cache-Control")).toBe("no-store");
  });

  it("gives source-unavailable with no class and no error text when the lookup throws", async () => {
    lookup.mockRejectedValue(new Error(`failed for ${ADDRESS}`));
    const response = await POST(post());
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toMatch(/failed|Error|1600|Pennsylvania/);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("gives source-unavailable for a state it does not know", async () => {
    lookup.mockResolvedValue({ state: "something-new", class: "non-lead" } as unknown as LookupResult);
    const body = await (await POST(post())).json();
    expect(body).toEqual({ state: "source-unavailable" });
  });

  it("passes the typed address and confirm string to the lookup as plain values", async () => {
    lookup.mockResolvedValue({ state: "address-not-found" });
    await POST(post({ address: ADDRESS, confirm: CONFIRM }));
    expect(lookup.mock.calls[0]?.[0]).toEqual({ address: ADDRESS, confirm: CONFIRM });
  });

  it("leaves no address, confirm string or matched address in the logs", async () => {
    lookup.mockImplementation(async (_input, deps) => {
      await deps?.beforeRequest?.("census");
      await deps?.beforeRequest?.("dc");
      return ANSWER;
    });
    await POST(post({ address: ADDRESS, confirm: CONFIRM }));
    lookup.mockResolvedValue({ state: "confirm-address", choices: [CONFIRM] });
    await POST(post({ address: ADDRESS }));
    lookup.mockRejectedValue(new Error(`${ADDRESS} ${MATCHED}`));
    await POST(post({ address: ADDRESS }));

    const text = logged.join("\n");
    expect(logged.length).toBeGreaterThan(0);
    expect(text).toContain('"sourceKeys":["census","dc"]');
    expect(text).not.toMatch(/1600|pennsylvania|20500|washington/i);
    expect(text).not.toContain("client-1");
  });
});
