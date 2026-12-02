// Covers the check route body for a side whose class is null: the null stays null in the JSON and
// the raw value stays. It does not cover the overall class rule, the classifier, or the lookup route.
// checkSample is replaced with an in-memory result and the limiter always allows.
import { afterEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";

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

const sample = vi.mocked(checkSample);

afterEach(() => {
  sample.mockReset();
});

describe("check route, null side class", () => {
  it("Property 15 (check part): a null side class is JSON null in the body", async () => {
    // **Validates: Requirements 4.5**
    const rawValue = fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,19}$/);
    const classes = fc.constantFrom("non-lead", "unknown", "lead", "galvanized-requiring-replacement");
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("utilitySide", "homeSide"),
        rawValue,
        classes,
        async (nullSide, raw, otherClass) => {
          const part = (cls: string | null, text: string) => ({ raw: text, class: cls });
          sample.mockResolvedValue({
            source: "DC Water service line inventory",
            asOf: { date: "2024-06-30", basis: "record date" },
            rows: [1, 2, 3, 4, 5].map((n) => ({
              rowId: `row-${n}`,
              parts: {
                utilitySide: nullSide === "utilitySide" ? part(null, raw) : part(otherClass, "x"),
                homeSide: nullSide === "homeSide" ? part(null, raw) : part(otherClass, "x"),
              },
              class: otherClass,
            })),
          } as unknown as CheckResult);

          const response = await GET(new Request("https://aavi.example/api/check?source=dc"));
          const text = await response.text();
          const body = JSON.parse(text);
          expect(text).toContain('"class":null');
          for (const row of body.rows) {
            expect(row.parts[nullSide].class).toBeNull();
            expect(row.parts[nullSide].raw).toBe(raw);
            const other = nullSide === "utilitySide" ? "homeSide" : "utilitySide";
            expect(row.parts[other].class).toBe(otherClass);
          }
        },
      ),
      { numRuns: 25 },
    );
  });
});
