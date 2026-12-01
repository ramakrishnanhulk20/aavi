// Covers the guard's refusals and its pass cases only. It does not cover the
// client limiter, the route handlers that call the guard, or the order of calls
// inside a handler.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db", () => ({ readStoreRows: vi.fn() }));

import { readStoreRows } from "../src/db";
import { MAX_BODY_BYTES, runGuard } from "../src/guard";
import type { RouteName } from "../src/response";

const BASE = "https://aavi.example";
const fetchStub = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchStub);
});

afterEach(() => {
  expect(fetchStub).not.toHaveBeenCalled();
  expect(readStoreRows).not.toHaveBeenCalled();
  fetchStub.mockReset();
  vi.mocked(readStoreRows).mockReset();
  vi.unstubAllGlobals();
});

function post(body: BodyInit | null, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}/api/lookup`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

function get(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}${path}`, { method: "GET", headers });
}

async function expectRefusal(
  request: Request,
  route: RouteName,
  status: number,
  reason: string,
): Promise<void> {
  const result = await runGuard(request, route);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.response.status).toBe(status);
  expect(await result.response.json()).toEqual({ state: "refused", reason });
  expect(result.response.headers.get("access-control-allow-origin")).toBeNull();
}

describe("method (15.3)", () => {
  it("refuses GET on lookup with 405", async () => {
    await expectRefusal(get("/api/lookup"), "lookup", 405, "method");
  });

  it("refuses POST on count, cities and check with 405", async () => {
    for (const route of ["count", "cities", "check"] as const) {
      const request = new Request(`${BASE}/api/${route}?source=dc`, { method: "POST", body: "{}" });
      await expectRefusal(request, route, 405, "method");
    }
  });
});

describe("Sec-Fetch-Site (15.4)", () => {
  it("refuses cross-site, same-site and unknown values with 403", async () => {
    for (const value of ["cross-site", "same-site", "bogus", ""]) {
      await expectRefusal(get("/api/count", { "sec-fetch-site": value }), "count", 403, "cross-site");
    }
  });

  it("accepts same-origin and none", async () => {
    for (const value of ["same-origin", "none"]) {
      expect((await runGuard(get("/api/count", { "sec-fetch-site": value }), "count")).ok).toBe(true);
    }
  });
});

describe("Origin (15.5)", () => {
  it("refuses a different origin with 403", async () => {
    const request = post('{"address":"x"}', { origin: "https://evil.example" });
    await expectRefusal(request, "lookup", 403, "origin");
  });

  it("refuses the same host on another scheme or port", async () => {
    await expectRefusal(post("{}", { origin: "http://aavi.example" }), "lookup", 403, "origin");
    await expectRefusal(post("{}", { origin: "https://aavi.example:8443" }), "lookup", 403, "origin");
  });

  it("accepts the matching origin", async () => {
    const result = await runGuard(post('{"address":"x"}', { origin: BASE }), "lookup");
    expect(result).toEqual({ ok: true, body: { address: "x" } });
  });
});

describe("content type (15.6)", () => {
  it("refuses a missing content type with 415", async () => {
    const request = new Request(`${BASE}/api/lookup`, { method: "POST", body: new Uint8Array([123, 125]) });
    request.headers.delete("content-type");
    await expectRefusal(request, "lookup", 415, "content-type");
  });

  it("refuses text/plain, form and a lookalike with 415", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "application/jsonp", "application/json2"]) {
      await expectRefusal(post("{}", { "content-type": type }), "lookup", 415, "content-type");
    }
  });

  it("refuses a charset other than utf-8 with 415", async () => {
    for (const type of ["application/json; charset=latin1", "application/json; charset=utf-16", "application/json; boundary=x"]) {
      await expectRefusal(post("{}", { "content-type": type }), "lookup", 415, "content-type");
    }
  });

  it("accepts application/json with or without utf-8, in any case", async () => {
    for (const type of ["application/json", "application/json; charset=utf-8", "Application/JSON;charset=UTF-8"]) {
      expect((await runGuard(post("{}", { "content-type": type }), "lookup")).ok).toBe(true);
    }
  });
});

describe("body size (15.7)", () => {
  it("refuses a body over 2 KB with 413", async () => {
    const body = JSON.stringify({ address: "a".repeat(MAX_BODY_BYTES) });
    await expectRefusal(post(body), "lookup", 413, "too-large");
  });

  it("accepts a body of exactly 2 KB", async () => {
    const filler = "a".repeat(MAX_BODY_BYTES - '{"address":""}'.length);
    const body = JSON.stringify({ address: filler });
    expect(new TextEncoder().encode(body).byteLength).toBe(MAX_BODY_BYTES);
    expect((await runGuard(post(body), "lookup")).ok).toBe(true);
  });

  it("stops reading and cancels the stream once the cap is passed", async () => {
    const chunk = new Uint8Array(1024).fill(32);
    let pulled = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled += 1;
          if (pulled > 1000) controller.close();
          else controller.enqueue(chunk);
        },
        cancel() {
          cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    const request = new Request(`${BASE}/api/lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expectRefusal(request, "lookup", 413, "too-large");
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThanOrEqual(4);
  });
});

describe("body shape (15.8)", () => {
  it("refuses a stray key with 400", async () => {
    await expectRefusal(post('{"address":"x","extra":"y"}'), "lookup", 400, "bad-body");
  });

  it("refuses __proto__ in a raw body with 400", async () => {
    await expectRefusal(post('{"__proto__":{"address":"x"}}'), "lookup", 400, "bad-body");
  });

  it("refuses __proto__ built with JSON.parse with 400", async () => {
    const value = JSON.parse('{"address":"x","__proto__":"y"}') as object;
    expect(Object.keys(value)).toContain("__proto__");
    await expectRefusal(post(JSON.stringify(value)), "lookup", 400, "bad-body");
  });

  it("refuses non-string values, arrays, null, scalars and bad JSON with 400", async () => {
    for (const raw of ['{"address":5}', '{"confirm":null}', "[]", "null", '"x"', "12", "{", ""]) {
      await expectRefusal(post(raw), "lookup", 400, "bad-body");
    }
  });

  it("refuses bytes that are not valid utf-8 with 400", async () => {
    await expectRefusal(post(new Uint8Array([0x7b, 0xff, 0x7d])), "lookup", 400, "bad-body");
  });

  it("accepts address and confirm, and an empty object", async () => {
    expect(await runGuard(post('{"address":"a","confirm":"c"}'), "lookup")).toEqual({
      ok: true,
      body: { address: "a", confirm: "c" },
    });
    expect(await runGuard(post("{}"), "lookup")).toEqual({ ok: true, body: {} });
  });
});

describe("query parameters (15.9 to 15.12)", () => {
  it("refuses any query parameter on count with 400", async () => {
    await expectRefusal(get("/api/count?x=1"), "count", 400, "bad-query");
    await expectRefusal(get("/api/count?source=dc"), "count", 400, "bad-query");
  });

  it("refuses an extra parameter on cities and check with 400", async () => {
    await expectRefusal(get("/api/cities?other=1"), "cities", 400, "bad-query");
    await expectRefusal(get("/api/cities?source=dc&other=1"), "cities", 400, "bad-query");
    await expectRefusal(get("/api/check?source=dc&other=1"), "check", 400, "bad-query");
  });

  it("refuses a repeated source with 400", async () => {
    await expectRefusal(get("/api/check?source=dc&source=dc"), "check", 400, "bad-query");
  });

  it("refuses an unregistered source with 400", async () => {
    await expectRefusal(get("/api/cities?source=atlantis"), "cities", 400, "bad-source");
    await expectRefusal(get("/api/check?source=atlantis"), "check", 400, "bad-source");
    await expectRefusal(get("/api/check?source=__proto__"), "check", 400, "bad-source");
    await expectRefusal(get("/api/check?source=DC"), "check", 400, "bad-source");
  });

  it("refuses check without source with 400", async () => {
    await expectRefusal(get("/api/check"), "check", 400, "bad-source");
  });

  it("accepts a registered source on cities and check, and none on cities", async () => {
    expect(await runGuard(get("/api/cities?source=dc"), "cities")).toEqual({ ok: true, source: "dc" });
    expect(await runGuard(get("/api/check?source=dc"), "check")).toEqual({ ok: true, source: "dc" });
    expect(await runGuard(get("/api/cities"), "cities")).toEqual({ ok: true });
    expect(await runGuard(get("/api/count"), "count")).toEqual({ ok: true });
  });
});

describe("requests with no browser markers (15.14)", () => {
  it("passes a lookup with no Origin and no Sec-Fetch-Site", async () => {
    const request = post('{"address":"x"}');
    expect(request.headers.get("origin")).toBeNull();
    expect(request.headers.get("sec-fetch-site")).toBeNull();
    expect(await runGuard(request, "lookup")).toEqual({ ok: true, body: { address: "x" } });
  });

  it("passes a bare GET on count, cities and check", async () => {
    expect((await runGuard(get("/api/count"), "count")).ok).toBe(true);
    expect((await runGuard(get("/api/cities"), "cities")).ok).toBe(true);
    expect((await runGuard(get("/api/check?source=dc"), "check")).ok).toBe(true);
  });
});

describe("refusal shape (15.13, 15.15)", () => {
  it("never sets Access-Control-Allow-Origin and never caches a refusal", async () => {
    const result = await runGuard(get("/api/lookup"), "lookup");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.headers.get("access-control-allow-origin")).toBeNull();
    expect(result.response.headers.get("cache-control")).toBe("no-store");
  });
});
