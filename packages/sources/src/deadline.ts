export interface Deadline {
  at: number;
  ms: number;
}

export function startDeadline(ms: number, now: number = Date.now()): Deadline {
  return { at: now + ms, ms };
}

// Never below zero, and never above the starting budget even if the clock moves backwards.
export function remaining(deadline: Deadline, now: number = Date.now()): number {
  return Math.min(deadline.ms, Math.max(0, deadline.at - now));
}

// The lesser of a step's own limit and the time that remains. Without a deadline, the own limit.
export function stepLimit(deadline: Deadline | undefined, ownMs: number): number {
  return deadline === undefined ? ownMs : Math.min(ownMs, remaining(deadline));
}
