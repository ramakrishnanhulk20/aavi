// Covers withBudget with fake timers: slow work gives 'timed-out', fast work gives its own result.
// It does not cover the per-route budget values or how each route maps a timeout to its state.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";

import { withBudget } from "../src/budget";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const delayed = <T>(value: T, ms: number) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe("withBudget", () => {
  /** **Validates: Requirements 11.1, 11.2, 11.3, 11.4** */
  it("gives 'timed-out' when the work is slower than the budget", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 30_000 }),
        fc.integer({ min: 1, max: 30_000 }),
        async (budget, extra) => {
          const racing = withBudget(delayed("late", budget + extra), budget);
          await vi.advanceTimersByTimeAsync(budget + extra);
          expect(await racing).toBe("timed-out");
        },
      ),
    );
  });

  /** **Validates: Requirements 11.1, 11.2, 11.3, 11.4** */
  it("gives the work's own result when it finishes inside the budget", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 2, max: 30_000 }),
        fc.string(),
        async (budget, value) => {
          const work = delayed(value, budget - 1);
          const racing = withBudget(work, budget);
          await vi.advanceTimersByTimeAsync(budget);
          expect(await racing).toBe(value);
        },
      ),
    );
  });

  it("leaves no timer running after the work finishes", async () => {
    const racing = withBudget(Promise.resolve("done"), 25_000);
    expect(await racing).toBe("done");
    expect(vi.getTimerCount()).toBe(0);
  });
});
