// Covers one 30-second deadline over the lookup route's chain of outside calls (the census geocode,
// then the city server), using fake timers and a stubbed fetch. It does not cover the guard, the
// rate limit, the shape of an answer, or any real server. The engine is read through its built
// dist, so these tests need the rebuild of task 40.5 before they can pass.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/guard", () => ({
  runGuard: async (request: Request) => ({ ok: true, body: await request.clone().json() }),
}));
vi.mock("../src/clientKey", () => ({ clientKey: () => "client-1" }));

const gate = vi.hoisted(() => ({ beforeRequestMs: 0 }));
vi.mock("../src/limits", () => ({
  WINDOW_SECONDS: 60,
  limits: () => ({
    allowClient: async () => true,
    beforeRequest: async () =>
      new Promise<boolean>((resolve) => setTimeout(() => resolve(true), gate.beforeRequestMs)),
  }),
}));

import { POST } from "../app/api/lookup/route";

const GEOCODER_HOST = "geocoding.geo.census.gov";
// The address is the same text the stubbed geocoder returns, so the engine takes it as the match.
const ADDRESS = "2 WOODWARD AVE, DETROIT, MI, 48226";
const DETROIT_PLACE = "2622000";

interface Started {
  host: string;
  at: number;
  abortedAt?: number;
}

let started: Started[] = [];

function geocoderReply() {
  return {
    result: {
      addressMatches: [
        {
          matchedAddress: ADDRESS,
          addressComponents: { streetName: "WOODWARD", zip: "48226" },
          coordinates: { x: -83.04, y: 42.33 },
          geographies: {
            States: [{ STATE: "26" }],
            Counties: [{ GEOID: "26163" }],
            "Incorporated Places": [{ GEOID: DETROIT_PLACE }],
          },
        },
      ],
    },
  };
}

// The geocoder answers after `geocodeMs`. Every other host never answers and only an abort ends the call.
function stubFetch(geocodeMs: number) {
  vi.stubGlobal(
    "fetch",
    (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const entry: Started = { host: new URL(raw).host, at: Date.now() };
      started.push(entry);
      const signal = init?.signal;
      return new Promise<Response>((resolve, reject) => {
        const abort = () => {
          entry.abortedAt = Date.now();
          const e = new Error("aborted");
          e.name = "AbortError";
          reject(e);
        };
        if (signal?.aborted) return abort();
        signal?.addEventListener("abort", abort, { once: true });
        if (entry.host === GEOCODER_HOST) {
          setTimeout(() => {
            signal?.removeEventListener("abort", abort);
            resolve(new Response(JSON.stringify(geocoderReply()), { status: 200 }));
          }, geocodeMs);
        }
      });
    },
  );
}

function ask(): { endedAt: () => number | null; response: Promise<Response> } {
  const t0 = Date.now();
  let ended: number | null = null;
  const response = POST(
    new Request("https://aavi.example/api/lookup", {
      method: "POST",
      body: JSON.stringify({ address: ADDRESS }),
    }),
  ).then((r) => {
    ended = Date.now() - t0;
    return r;
  });
  response.catch(() => {});
  return { endedAt: () => ended, response };
}

beforeEach(() => {
  vi.useFakeTimers();
  started = [];
  gate.beforeRequestMs = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("POST /api/lookup, one deadline", () => {
  /** **Validates: Requirements 22.1, 22.6** */
  it("ends by 30 seconds with source-unavailable when a 9.5-second geocode is followed by a call that never answers", async () => {
    // Each gate check takes 10 seconds, so the candidate call starts at 29.5 seconds with 0.5 left.
    // Without a shared deadline it keeps its own 10 seconds and the lookup ends near 39.5.
    gate.beforeRequestMs = 10_000;
    stubFetch(9_500);
    const { endedAt, response } = ask();
    await vi.advanceTimersByTimeAsync(30_001);

    expect(started.some((s) => s.host !== GEOCODER_HOST)).toBe(true);
    expect(endedAt()).not.toBeNull();
    expect(endedAt() as number).toBeLessThanOrEqual(30_001);
    const body = JSON.parse(await (await response).text());
    expect(body).toEqual({ state: "source-unavailable" });
    expect(body).not.toHaveProperty("class");
  });

  /** **Validates: Requirements 22.3, 22.7** */
  it("starts no candidate call when the geocode used the whole deadline", async () => {
    // 20.5 seconds at the gate, then a 9.5-second geocode, uses all 30 seconds before any candidate.
    gate.beforeRequestMs = 20_500;
    stubFetch(9_500);
    const { endedAt, response } = ask();
    await vi.advanceTimersByTimeAsync(30_001);
    expect(endedAt()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(started.filter((s) => s.host !== GEOCODER_HOST)).toEqual([]);
    const body = JSON.parse(await (await response).text());
    expect(body).toEqual({ state: "source-unavailable" });
  });

  /** **Validates: Requirements 22.3, 22.9** */
  it("gives a first call that starts 29 seconds after entry 1 second, not 30", async () => {
    gate.beforeRequestMs = 29_000;
    stubFetch(60_000);
    const { endedAt } = ask();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(started.map((s) => s.host)).toEqual([GEOCODER_HOST]);
    const first = started[0] as Started;

    await vi.advanceTimersByTimeAsync(999);
    expect(first.abortedAt).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(first.abortedAt).toBe(first.at + 1_000);
    expect(endedAt()).not.toBeNull();
  });
});
