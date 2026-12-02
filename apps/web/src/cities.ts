import {
  parseStoredRow,
  specs,
  type CensusDayRow,
  type FieldsDayRow,
  type SourceSpec,
} from '@aavi/sources';

type Counts = NonNullable<CensusDayRow['counts']>;

export interface CityDay {
  readonly day: string;
  readonly status: string;
  readonly total: number | null;
  readonly counts: Counts | null;
}

export interface CityEntry {
  readonly key: string;
  readonly name: string;
  readonly publisherPage: string;
  readonly city: string | null;
  readonly state: string;
  readonly status: string | null;
  readonly takenAt: string | null;
  readonly stale: boolean;
  readonly days: readonly CityDay[];
  readonly fieldsChangedOn: readonly string[];
  readonly countDrops: readonly string[];
}

export interface CitiesResult {
  readonly body: { readonly cities: readonly CityEntry[] };
  // Sources that had at least one row dropped. For the route's log. Never in the body.
  readonly flagged: readonly string[];
}

export const MAX_DAYS = 90;
export const STALE_AFTER_MS = 36 * 60 * 60 * 1000;

function byDay(a: { day: string }, b: { day: string }): number {
  return a.day < b.day ? -1 : a.day > b.day ? 1 : 0;
}

// A day whose fields hash differs from the last recorded hash before it. A failed day
// carries no hash, so it is skipped and the next good day is compared with the last good one.
function changedDays(rows: readonly FieldsDayRow[]): string[] {
  const changed: string[] = [];
  let previous: string | null = null;
  for (const row of rows) {
    if (row.status !== 'ok' || row.fieldsHash === null) continue;
    if (previous !== null && row.fieldsHash !== previous) changed.push(row.day);
    previous = row.fieldsHash;
  }
  return changed;
}

// Days on which lead plus unknown fell by more than 10 percent from the nearest earlier ok day.
// A zero base is never compared, and a day with no earlier ok day is never listed.
export function countDrops(days: readonly CityDay[]): readonly string[] {
  const drops: string[] = [];
  let previous: number | null = null;
  for (const d of days) {
    if (d.status !== 'ok' || d.counts === null) continue;
    const sum = d.counts.lead + d.counts.unknown;
    if (previous !== null && previous > 0 && sum < previous * 0.9) drops.push(d.day);
    previous = sum;
  }
  return drops;
}

function shape(spec: SourceSpec, census: readonly CensusDayRow[], fields: readonly FieldsDayRow[], now: number): CityEntry {
  const days = [...census].sort(byDay).slice(-MAX_DAYS);
  const first = days[0]?.day;
  const window = first === undefined ? [] : [...fields].sort(byDay).filter((f) => f.day >= first);
  const latest = days[days.length - 1];
  const lastOk = [...days].reverse().find((d) => d.status === 'ok');
  const stale = lastOk === undefined || now - Date.parse(lastOk.takenAt) > STALE_AFTER_MS;
  return {
    key: spec.key,
    name: spec.name,
    publisherPage: new URL(spec.publisherPage).href,
    city: spec.locality.city ?? null,
    state: spec.locality.state,
    status: latest?.status ?? null,
    takenAt: latest?.takenAt ?? null,
    stale,
    days: days.map((d) => ({ day: d.day, status: d.status, total: d.total, counts: d.counts })),
    fieldsChangedOn: changedDays(window),
    countDrops: countDrops(days),
  };
}

// Pure. `now` is a parameter so the stale rule can be tested. With `source` set, only
// that source is shaped, though the rows are still parsed and a bad one still flags.
export function shapeCities(rows: readonly unknown[], now: number, source?: string): CitiesResult {
  const census = new Map<string, CensusDayRow[]>();
  const fields = new Map<string, FieldsDayRow[]>();
  const flagged = new Set<string>();

  for (const row of rows) {
    const parsed = parseStoredRow(row, now);
    if (typeof parsed === 'string') {
      const raw = typeof row === 'object' && row !== null ? (row as Record<string, unknown>).source : undefined;
      if (typeof raw === 'string' && specs.has(raw)) flagged.add(raw);
      continue;
    }
    const bucket = parsed.kind === 'census' ? census : fields;
    const list = (bucket as Map<string, unknown[]>).get(parsed.source) ?? [];
    list.push(parsed);
    (bucket as Map<string, unknown[]>).set(parsed.source, list);
  }

  const chosen = [...specs.values()]
    .filter((s) => source === undefined || s.key === source)
    .sort((a, b) => a.order - b.order);

  return {
    body: { cities: chosen.map((s) => shape(s, census.get(s.key) ?? [], fields.get(s.key) ?? [], now)) },
    flagged: [...flagged].sort(),
  };
}
