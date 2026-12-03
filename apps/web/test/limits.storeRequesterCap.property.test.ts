// Covers readCapped against an in-memory stream of ASCII chunks. It does not cover the
// store requester's fetch call, multi-byte characters split across chunks, or a live Redis.
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { readCapped } from "../src/limits.ts";

const CAP = 100_000;

// Feature: m8-fixes-2, Property 11: The Store_Requester's read never holds more than one chunk past the cap
// Validates: Requirements 11.1, 11.2, 11.3
describe("readCapped", () => {
  it("throws once the cap is passed, after at most one chunk beyond it, and cancels the reader", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.integer({ min: 1, max: 30_000 }), { minLength: 1, maxLength: 40 }), async (drawn) => {
        const sizes = [...drawn];
        const total = sizes.reduce((sum, size) => sum + size, 0);
        if (total <= CAP) sizes.push(CAP + 1 - total);

        let next = 0;
        let delivered = 0;
        let lastChunk = 0;
        let cancelled = false;
        const stream = new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              if (next >= sizes.length) {
                controller.close();
                return;
              }
              const size = sizes[next++] as number;
              delivered += size;
              lastChunk = size;
              controller.enqueue(new Uint8Array(size).fill(97));
            },
            cancel() {
              cancelled = true;
            },
          },
          { highWaterMark: 0 },
        );

        await expect(readCapped(new Response(stream), CAP)).rejects.toThrow();

        expect(cancelled).toBe(true);
        expect(delivered).toBeGreaterThan(CAP);
        expect(delivered - lastChunk).toBeLessThanOrEqual(CAP);
      }),
      { numRuns: 50 },
    );
  });
});
