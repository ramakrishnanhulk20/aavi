// Covers the deadline arithmetic in budget.ts: startDeadline and remaining, read against a fake system clock.
// It does not cover withBudget, how a route passes remaining time to its steps, or the real clock.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";

import { remaining, startDeadline } from "../src/budget";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const startTime = fc.integer({ min: 0, max: 4_000_000_000_000 });
const budget = fc.integer({ min: 0, max: 120_000 });
const clockOffset = fc.integer({ min: -60_000, max: 300_000 });

describe("deadline arithmetic", () => {
  /**
   * Feature: m8-fixes-2, C21: the remaining time never exceeds the start budget and never goes below zero
   * **Validates: Requirements 14.1, 14.2, 14.3**
   */
  it("keeps the remaining time between zero and the starting budget", () => {
    fc.assert(
      fc.property(startTime, budget, clockOffset, (start, ms, offset) => {
        vi.setSystemTime(start);
        const deadline = startDeadline(ms, start);
        vi.setSystemTime(Math.max(0, start + offset));
        const left = remaining(deadline);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(left).toBeLessThanOrEqual(ms);
      }),
      { numRuns: 200 },
    );
  });

  /**
   * Feature: m8-fixes-2, C21: the remaining time never exceeds the start budget and never goes below zero
   * **Validates: Requirements 14.1, 14.2, 14.3**
   */
  it("never gives more time after the clock moves forward", () => {
    fc.assert(
      fc.property(
        startTime,
        budget,
        fc.integer({ min: 0, max: 300_000 }),
        fc.integer({ min: 0, max: 300_000 }),
        (start, ms, first, step) => {
          vi.setSystemTime(start);
          const deadline = startDeadline(ms, start);
          vi.setSystemTime(start + first);
          const earlier = remaining(deadline);
          vi.setSystemTime(start + first + step);
          const later = remaining(deadline);
          expect(later).toBeLessThanOrEqual(earlier);
        },
      ),
      { numRuns: 200 },
    );
  });
});
