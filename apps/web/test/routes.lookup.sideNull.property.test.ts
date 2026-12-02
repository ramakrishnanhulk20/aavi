// Covers the lookup route body for a side whose class is null: the null stays null in the JSON and
// the raw values stay. It does not cover the overall class rule, the classifier, or the check route.
// lookupAddress is replaced with an in-memory result and the limiter always allows.
import { afterEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";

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

const lookup = vi.mocked(lookupAddress);

function post(): Request {
  return new Request("https://aavi.example/api/lookup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: "1600 Pennsylvania Ave NW, Washington, DC 20500" }),
  });
}

afterEach(() => {
  lookup.mockReset();
});

describe("lookup route, null side class", () => {
  it("Property 15 (lookup part): a null side class is JSON null in the body", async () => {
    // **Validates: Requirements 4.4**
    const rawValue = fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,19}$/);
    const classes = fc.constantFrom("non-lead", "unknown", "lead", "galvanized-requiring-replacement");
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("utility", "home"),
        rawValue,
        classes,
        async (nullSide, raw, otherClass) => {
          const nullBody = {
            class: null,
            parts: [{ field: "RAISE_ONLY", role: "raise-only", raw, class: "unknown" }],
          };
          const otherBody = {
            class: otherClass,
            parts: [{ field: "OFFICIAL", role: "official", raw: "x", class: otherClass }],
          };
          lookup.mockResolvedValue({
            state: "answer",
            matchedAddress: "1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500",
            class: "unknown",
            base: "unknown",
            wholeLine: "not-published",
            utilitySide: nullSide === "utility" ? nullBody : otherBody,
            homeSide: nullSide === "home" ? nullBody : otherBody,
            recordCount: 1,
            sourceName: "DC Water service line inventory",
            sourceUrl: "https://www.dcwater.com/lead-pipe-map",
            asOf: { date: "2024-06-30", basis: "record date" },
            source: "dc",
          } as unknown as LookupResult);

          const text = await (await POST(post())).text();
          const body = JSON.parse(text);
          const side = nullSide === "utility" ? body.utilitySide : body.homeSide;
          expect(side.class).toBeNull();
          expect(text).toContain('"class":null');
          expect(side.parts[0].raw).toBe(raw);
          const other = nullSide === "utility" ? body.homeSide : body.utilitySide;
          expect(other.class).toBe(otherClass);
        },
      ),
      { numRuns: 25 },
    );
  });
});
