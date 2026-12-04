import {
  countDrops as engineCountDrops,
  parseStoredRow,
  specs,
  type CensusDayRow,
  type CountDayInput,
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

// Internal only. The version feeds countDrops and is never part of the public body.
interface StoredDay extends CityDay {
  readonly version: string;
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
// One run writes a source's census line and fields line within 65 ms of each other, and two runs of one source lie at
// least 135 s apart (every line on the Crew server, 2026-12-04). A minute keeps them apart with room on both sides.
export const SAME_RUN_MS = 60 * 1000;

function byDay(a: { day: string }, b: { day: string }): number {
  return a.day < b.day ? -1 : a.day > b.day ? 1 : 0;
}

// A day whose fields hash differs from the last recorded hash before it. A failed day
// carries no hash, so it is skipped and the next good day is compared with the last good one.
// The hash is only comparable between days the same engine version counted: a new version can change
// how the fingerprint is made without any field changing (all ten cities on 2026-12-03, 0.10.0 to 0.11.2).
// A day whose version differs from the previous good day's becomes the new base unflagged. A day whose version is unknown
// (a failed census, no census row, or rows from two runs) is skipped like a failed day: made the base, it would hide a
// change made that day for good, while skipped, the change shows on the next day of the same version.
function changedDays(rows: readonly FieldsDayRow[], versionOf: (row: FieldsDayRow) => string | undefined): string[] {
  const changed: string[] = [];
  let previous: { hash: string; version: string | undefined } | null = null;
  for (const row of rows) {
    if (row.status !== 'ok' || row.fieldsHash === null) continue;
    const version = versionOf(row);
    if (version === undefined) continue;
    const sameVersion = previous !== null && version !== undefined && version === previous.version;
    if (previous !== null && sameVersion && row.fieldsHash !== previous.hash) changed.push(row.day);
    previous = { hash: row.fieldsHash, version };
  }
  return changed;
}

function shape(spec: SourceSpec, census: readonly CensusDayRow[], fields: readonly FieldsDayRow[], now: number): CityEntry {
  const days = [...census].sort(byDay).slice(-MAX_DAYS);
  const storedDays: StoredDay[] = days.map((d) => ({
    day: d.day,
    status: d.status,
    version: d.version ?? '',
    total: d.total,
    counts: d.counts,
  }));
  const first = days[0]?.day;
  const window = first === undefined ? [] : [...fields].sort(byDay).filter((f) => f.day >= first);
  const censusByDay = new Map<string, CensusDayRow>();
  for (const row of census) censusByDay.set(row.day, row);
  // A fields row has the version of the census row from its own run. The store keeps the first row of each day per
  // table, so a day can hold a census row from one run and a fields row from a later one; that day's version is unknown.
  const versionOf = (row: FieldsDayRow): string | undefined => {
    const run = censusByDay.get(row.day);
    if (run === undefined || run.version === null) return undefined;
    return Math.abs(Date.parse(run.takenAt) - Date.parse(row.takenAt)) <= SAME_RUN_MS ? run.version : undefined;
  };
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
    fieldsChangedOn: changedDays(window, versionOf),
    countDrops: engineCountDrops(
      storedDays.map((d): CountDayInput => ({ day: d.day, status: d.status, version: d.version, counts: d.counts })),
    ).map((drop) => drop.day),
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
