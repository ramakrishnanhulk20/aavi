// Covers the response keys of GET /api/cities, the cache headers, the 503 store-unavailable reply,
// the one-value query built from the validated source key, and that a Guard refusal reads no Store.
// It does not cover a real Postgres server, the real limiter, or the day-by-day shaping rules,
// which have their own tests: the Store read is replaced with in-memory rows or a recording reader.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/db")>()),
  readStoreRows: vi.fn(),
}));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));
vi.mock("../src/limits", () => ({
  limits: () => ({ allowClient: async () => true, beforeRequest: async () => {} }),
}));

import { CENSUS_TABLE, specs } from "@aavi/sources";

import { GET } from "../app/api/cities/route";
import { WINDOW_DAYS, readStoreRows } from "../src/db";

const read = vi.mocked(readStoreRows);
const realRead = async (source: string | undefined, reader: Parameters<typeof readStoreRows>[1]) =>
  (await vi.importActual<typeof import("../src/db")>("../src/db")).readStoreRows(source, reader);

const CITY_KEYS = [
  "city",
  "countDrops",
  "days",
  "fieldsChangedOn",
  "key",
  "name",
  "publisherPage",
  "stale",
  "state",
  "status",
  "takenAt",
];

function get(query = "", init: RequestInit = {}): Request {
  return new Request(`https://aavi.example/api/cities${query}`, { method: "GET", ...init });
}

let logged: string[];

beforeEach(() => {
  logged = [];
  const capture = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "info").mockImplementation(capture);
  vi.spyOn(console, "warn").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
  read.mockResolvedValue({ census: [], fields: [] });
});

afterEach(() => {
  vi.restoreAllMocks();
  read.mockReset();
});

describe("GET /api/cities", () => {
  it("returns only a cities list, one entry per registered city with exactly the listed keys", async () => {
    const response = await GET(get());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(Object.keys(body)).toEqual(["cities"]);
    expect(body.cities).toHaveLength(specs.size);
    for (const city of body.cities) expect(Object.keys(city).sort()).toEqual(CITY_KEYS);
    expect(read).toHaveBeenCalledWith(undefined);
  });

  it("returns publisherPage as the parsed href and an empty countDrops when there are no rows", async () => {
    const body = await (await GET(get())).json();
    for (const city of body.cities) {
      expect(city.publisherPage).toBe(new URL(specs.get(city.key)!.publisherPage).href);
      expect(city.countDrops).toEqual([]);
    }
  });

  it("lists a sharp drop and leaves out a fall of exactly 10 percent", async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const stamp = (n: number) => new Date(Date.now() - n * DAY).toISOString();
    const row = (source: string, n: number, lead: number) => {
      const takenAt = stamp(n);
      const counts = [lead, 0, 0, 5];
      const values = [source, takenAt.slice(0, 10), takenAt, "ok", "0.3.0", "city class", counts.reduce((a, b) => a + b, 0), ...counts];
      return Object.fromEntries(CENSUS_TABLE.columns.map((c, i) => [c, values[i]]));
    };
    read.mockResolvedValue({
      census: [row("dc", 4, 100), row("dc", 3, 89), row("denver", 4, 100), row("denver", 3, 90)],
      fields: [],
    });
    const body = await (await GET(get())).json();
    const byKey = (k: string) => body.cities.find((c: { key: string }) => c.key === k);
    expect(byKey("dc").countDrops).toEqual([stamp(3).slice(0, 10)]);
    expect(byKey("denver").countDrops).toEqual([]);
  });

  it("sends the public cache header and no cross-origin header on success", async () => {
    const response = await GET(get());
    expect(response.headers.get("Cache-Control")).toBe("public, s-maxage=300, stale-while-revalidate=60");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("returns only the one city asked for", async () => {
    const response = await GET(get("?source=dc"));
    const body = await response.json();
    expect(body.cities.map((c: { key: string }) => c.key)).toEqual(["dc"]);
    expect(read).toHaveBeenCalledWith("dc");
  });

  it("gives 503 store-unavailable with no-store and no error text when the Store read fails", async () => {
    read.mockRejectedValue(new Error("connect ECONNREFUSED postgres://user:secret@host/db"));
    const response = await GET(get());
    const text = await response.text();
    expect(response.status).toBe(503);
    expect(JSON.parse(text)).toEqual({ state: "store-unavailable" });
    expect(text).not.toMatch(/ECONNREFUSED|secret|postgres/);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("logs the key of a source with a dropped row and keeps the row out of the body", async () => {
    read.mockResolvedValue({ census: [{ source: "dc", note: "bad row" }], fields: [] });
    const response = await GET(get());
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(text).not.toContain("bad row");
    expect(logged.join("\n")).toContain('"sourceKeys":["dc"]');
  });

  describe("Guard refusals", () => {
    const refused: [string, Request, number][] = [
      ["an unregistered source", get("?source=atlantis"), 400],
      ["a stray query key", get("?city=dc"), 400],
      ["a repeated source", get("?source=dc&source=denver"), 400],
      ["a prototype-style source", get("?source=__proto__"), 400],
      ["a POST", get("", { method: "POST", body: "{}" }), 405],
      ["a cross-site request", get("", { headers: { "sec-fetch-site": "cross-site" } }), 403],
    ];
    for (const [name, request, status] of refused) {
      it(`refuses ${name} with no Store query and no cache`, async () => {
        const response = await GET(request);
        expect(response.status).toBe(status);
        expect((await response.json()).state).toBe("refused");
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(read).not.toHaveBeenCalled();
      });
    }
  });
});

describe("the Store query behind /api/cities", () => {
  function recorder() {
    const calls: { text: string; values: unknown[] }[] = [];
    return {
      calls,
      reader: {
        async query(text: string, values: unknown[]) {
          calls.push({ text, values });
          return { rows: [] };
        },
      },
    };
  }

  it("passes the validated key as the one value after the window, never inside the text", async () => {
    const { calls, reader } = recorder();
    await realRead("dc", reader);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.values).toEqual([WINDOW_DAYS, "dc"]);
      expect(call.text).toContain("source = $2");
      expect(call.text).not.toContain("dc'");
      expect(call.text).not.toMatch(/'dc'|"dc"/);
    }
  });

  it("sends only the window when no source is asked for", async () => {
    const { calls, reader } = recorder();
    await realRead(undefined, reader);
    for (const call of calls) {
      expect(call.values).toEqual([WINDOW_DAYS]);
      expect(call.text).not.toContain("$2");
    }
  });
});
