// Covers the response keys of GET /api/check, the 5 rows, that no address field leaves the route,
// the no-store header, the guard refusal of a query parameter other than `source`, and a failure
// giving a state with no class. It does not cover the real sampler, the cities' servers, the real
// limiter or the log: checkSample is replaced with in-memory results and the limiter always allows.
import { afterEach, describe, expect, it, vi } from "vitest";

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

const ADDRESS = "1600 PENNSYLVANIA AVE NW";

const sample = vi.mocked(checkSample);

function row(n: number) {
  return {
    rowId: `row-${n}`,
    parts: {
      wholeLine: { raw: "Unknown", class: "unknown" },
      utilitySide: { raw: "Copper", class: "non-lead" },
      homeSide: { raw: "Lead", class: "lead" },
    },
    class: "lead",
    // A field the route must not pass on, even if the sampler were to return it.
    address: ADDRESS,
  };
}

const RESULT = {
  source: "DC Water service line inventory",
  asOf: { date: "2024-06-30", basis: "record date" },
  rows: [1, 2, 3, 4, 5, 6].map(row),
} as unknown as CheckResult;

function get(query = "?source=dc"): Request {
  return new Request(`https://aavi.example/api/check${query}`, { method: "GET" });
}

function hasClassKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasClassKey);
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([k, v]) => k === "class" || hasClassKey(v));
}

afterEach(() => {
  sample.mockReset();
});

describe("GET /api/check", () => {
  it("returns exactly source, asOf and 5 rows with the exact keys", async () => {
    sample.mockResolvedValue(RESULT);
    const response = await GET(get());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["asOf", "rows", "source"]);
    expect(body.source).toBe("DC Water service line inventory");
    expect(body.asOf).toEqual({ date: "2024-06-30", basis: "record date" });
    expect(body.rows).toHaveLength(5);
    for (const r of body.rows) {
      expect(Object.keys(r).sort()).toEqual(["class", "parts", "rowId"]);
      expect(Object.keys(r.parts).sort()).toEqual(["homeSide", "utilitySide", "wholeLine"]);
      expect(Object.keys(r.parts.homeSide).sort()).toEqual(["class", "raw"]);
    }
  });

  it("carries no address text and no address field", async () => {
    sample.mockResolvedValue(RESULT);
    const text = await (await GET(get())).text();
    expect(text).not.toContain(ADDRESS);
    expect(text).not.toMatch(/address|1600|pennsylvania/i);
  });

  it("sends no-store", async () => {
    sample.mockResolvedValue(RESULT);
    expect((await GET(get())).headers.get("Cache-Control")).toBe("no-store");
  });

  it("calls the sampler with the registered spec and no row ids or count", async () => {
    sample.mockResolvedValue(RESULT);
    await GET(get());
    expect(sample.mock.calls[0]?.[0].key).toBe("dc");
    expect(Object.keys(sample.mock.calls[0]?.[1] ?? {})).not.toContain("rowIds");
    expect(Object.keys(sample.mock.calls[0]?.[1] ?? {})).not.toContain("count");
  });

  for (const query of ["?source=dc&address=1600", "?source=dc&count=50", "?foo=bar", "?source=dc&source=dc"]) {
    it(`refuses ${query} with no sampler call and no class`, async () => {
      const response = await GET(get(query));
      const body = await response.json();
      expect(response.status).toBe(400);
      expect(body).toEqual({ state: "refused", reason: "bad-query" });
      expect(hasClassKey(body)).toBe(false);
      expect(sample).not.toHaveBeenCalled();
    });
  }

  it("refuses a missing or unregistered source", async () => {
    for (const query of ["", "?source=nowhere"]) {
      const response = await GET(get(query));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ state: "refused", reason: "bad-source" });
    }
    expect(sample).not.toHaveBeenCalled();
  });

  it("gives source-unavailable with no class when the sampler reports a failure", async () => {
    sample.mockResolvedValue({ state: "source-unavailable" });
    const response = await GET(get());
    const body = await response.json();
    expect(body).toEqual({ state: "source-unavailable" });
    expect(hasClassKey(body)).toBe(false);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("gives source-unavailable with no error text when the sampler throws", async () => {
    sample.mockRejectedValue(new Error(`failed for ${ADDRESS}`));
    const response = await GET(get());
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ state: "source-unavailable" });
    expect(text).not.toMatch(/failed|Error|1600/);
  });
});
