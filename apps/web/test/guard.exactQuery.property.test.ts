// Covers only the guard's raw query-string rule for count, cities and check.
// It does not cover the lookup body, the headers, or what the routes do after the guard passes.
// A bare trailing "?" with nothing after it gives an empty url.search, so the rule in
// Requirement 8.1 to 8.3 cannot see it. These tests put the "?" after other text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { specs } from "@aavi/sources";

vi.mock("../src/db", () => ({ readStoreRows: vi.fn() }));

import { readStoreRows } from "../src/db";
import { runGuard } from "../src/guard";
import type { RouteName } from "../src/response";

const BASE = "https://aavi.example";
const fetchStub = vi.fn();
const KEYS = [...specs.keys()];
const KEY = KEYS[0] as string;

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

const ROUTES = ["count", "cities", "check"] as const;

function allowed(route: (typeof ROUTES)[number], search: string): boolean {
  if (route === "count") return search === "";
  const exact = /^\?source=([a-z][a-z0-9]{0,31})$/.exec(search);
  const registered = exact !== null && specs.has(exact[1] as string);
  if (route === "cities") return search === "" || registered;
  return registered;
}

async function accepted(route: RouteName, search: string): Promise<boolean> {
  const request = new Request(`${BASE}/api/${route}${search}`, { method: "GET" });
  return (await runGuard(request, route)).ok;
}

const fragment = fc.constantFrom(
  "",
  "?",
  "??",
  "&",
  "source=",
  "?source=",
  "&source=",
  "?&source=",
  "?other=1&source=",
  "?x=1",
  "?source=%64c",
  "?s%6Furce=",
  "?%73ource=",
  "source",
  "=",
  "%3F",
  "#",
);

const adversarial = fc
  .tuple(fragment, fc.constantFrom(...KEYS, "atlantis", "DC", "__proto__", ""), fragment)
  .map(([head, key, tail]) => `${head}${key}${tail}`);

const wellFormed = fc
  .tuple(fc.constantFrom("", "?source="), fc.constantFrom(...KEYS))
  .map(([head, key]) => (head === "" ? "" : `${head}${key}`));

describe("Property 18: the guard accepts only the exact raw query string", () => {
  /**
   * **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5**
   */
  it("agrees with the exact rule for every route and any adversarial query", async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...ROUTES), fc.oneof(adversarial, wellFormed), async (route, search) => {
        const url = new URL(`${BASE}/api/${route}${search}`);
        // The rule is about url.search as the runtime reports it.
        expect(await accepted(route, search)).toBe(allowed(route, url.search));
      }),
      { numRuns: 300 },
    );
  });
});

describe("refused query shapes on every route (8.6)", () => {
  const cases: Array<[string, (route: (typeof ROUTES)[number]) => string]> = [
    ["a repeated key", () => `?source=${KEY}&source=${KEY}`],
    ["a reordered extra key", () => `?other=1&source=${KEY}`],
    ["an extra key after the source", () => `?source=${KEY}&other=1`],
    ["an empty leading pair", () => `?&source=${KEY}`],
    ["an encoded variant of the key name", () => `?s%6Furce=${KEY}`],
    ["an encoded variant of the key value", () => `?source=${KEY.replace(/^./, (c) => "%" + c.charCodeAt(0).toString(16))}`],
    ["a trailing question mark", () => `?source=${KEY}?`],
  ];

  for (const route of ROUTES) {
    for (const [name, build] of cases) {
      it(`refuses ${name} on ${route}`, async () => {
        expect(await accepted(route, build(route))).toBe(false);
      });
    }
  }

  it("refuses a query made only of separators on count and cities", async () => {
    for (const search of ["?&", "??", "?=", "?&&"]) {
      expect(await accepted("count", search)).toBe(false);
      expect(await accepted("cities", search)).toBe(false);
    }
  });

  it("still accepts the documented forms", async () => {
    expect(await accepted("count", "")).toBe(true);
    expect(await accepted("cities", "")).toBe(true);
    expect(await accepted("cities", `?source=${KEY}`)).toBe(true);
    expect(await accepted("check", `?source=${KEY}`)).toBe(true);
  });
});
