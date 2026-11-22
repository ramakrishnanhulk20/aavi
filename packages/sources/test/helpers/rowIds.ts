// Row ids and the two-step reply for a Socrata sample read in tests. Does not cover the
// real id format beyond its three-group shape (test/quote.test.ts holds the live shapes).
import type { Scripted } from './fakeFetch.js';

// Same shape as a live id, built from the row position so a test can find the row again.
export function rowIdFor(index: number): string {
  return `row-${index.toString(36).padStart(4, '0')}.0000~0000`;
}

export function indexOfRowId(id: string): number | null {
  const match = /^row-([a-z0-9]{4})\.0000~0000$/.exec(id);
  return match === null ? null : Number.parseInt(match[1] as string, 36);
}

// Answers step one (the id at an offset) and step two (the row for an id) over a fixed list.
export function twoStepReply(url: URL, rows: readonly unknown[]): Scripted {
  const p = url.searchParams;
  if (p.get('$select') === ':id') {
    const index = Number(p.get('$offset'));
    return { json: index < rows.length ? [{ ':id': rowIdFor(index) }] : [] };
  }
  const asked = /^:id = '([^']*)'$/.exec(p.get('$where') ?? '');
  const index = asked === null ? null : indexOfRowId(asked[1] as string);
  const row = index === null ? undefined : rows[index];
  return { json: row === undefined ? [] : [row] };
}
