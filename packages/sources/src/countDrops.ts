export interface CountDayInput {
  day: string;
  status: string;
  version: string;
  counts: { lead: number; unknown: number } | null;
}

export interface CountFall {
  count: 'lead' | 'unknown';
  before: number;
  after: number;
}

export interface CountDrop {
  day: string;
  baseDay: string;
  fell: CountFall[];
}

type OkDay = CountDayInput & { counts: NonNullable<CountDayInput['counts']> };

// Lead and unknown are compared on their own, because a rise in one must not hide a fall in
// the other. The test is integer arithmetic so a fall of exactly 10 percent is never listed.
// Each package version keeps its own base, because a new classifier can move counts by design.
// A returning version is still compared with its own latest ok day.
export function countDrops(days: readonly CountDayInput[]): CountDrop[] {
  const drops: CountDrop[] = [];
  const bases = new Map<string, OkDay>();
  for (const d of days) {
    if (d.status !== 'ok' || d.counts === null) continue;
    const base = bases.get(d.version);
    if (base !== undefined) {
      const fell: CountFall[] = [];
      for (const count of ['lead', 'unknown'] as const) {
        const before = base.counts[count];
        const after = d.counts[count];
        if (before > 0 && after * 10 < before * 9) fell.push({ count, before, after });
      }
      if (fell.length > 0) drops.push({ day: d.day, baseDay: base.day, fell });
    }
    bases.set(d.version, { ...d, counts: d.counts });
  }
  return drops;
}
