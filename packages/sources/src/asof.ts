import { queryLayerEditDate } from './feed.js';
import type { AsOf, Deps, SourceSpec } from './types.js';

export const DATE_MIN = 946684800000;
export const DATE_MAX = 4102444800000;

type AsOfBasis = 'record date' | 'layer last edited' | 'dataset last updated';

// Only a record's own day text is accepted. A layer edit date is always a number.
function dayTextAsOf(text: string, basis: AsOfBasis): AsOf {
  if (basis !== 'record date' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return 'date unavailable';
  const ms = Date.UTC(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10)));
  if (!Number.isFinite(ms) || ms < DATE_MIN || ms > DATE_MAX) return 'date unavailable';
  if (new Date(ms).toISOString().slice(0, 10) !== text) return 'date unavailable';
  return { date: text, basis };
}

// This is the only file that makes a Date. It never reads the clock or deps.now,
// because a record's date must never be our own fetch time (C5).
export function asOfFromValue(value: unknown, basis: AsOfBasis): AsOf {
  try {
    if (typeof value === 'string') return dayTextAsOf(value, basis);
    if (typeof value !== 'number' || !Number.isInteger(value)) return 'date unavailable';
    if (value < DATE_MIN || value > DATE_MAX) return 'date unavailable';
    return { date: new Date(value).toISOString().slice(0, 10), basis };
  } catch {
    return 'date unavailable';
  }
}

// CKAN last_modified is a local timestamp with no zone. Only its day is kept, so no
// zone guess can move the date.
export function lastModifiedAsOf(value: unknown): AsOf {
  try {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(value)) {
      return 'date unavailable';
    }
    const day = value.slice(0, 10);
    const checked = dayTextAsOf(day, 'record date');
    if (checked === 'date unavailable') return 'date unavailable';
    return { date: day, basis: 'dataset last updated' };
  } catch {
    return 'date unavailable';
  }
}

// The source's own date with no row in hand. A row-field date lives on a record, so
// without one there is nothing to read. The gate is called inside the feed read, so
// it runs exactly once per request and never for a source that makes none.
export async function sourceAsOf(spec: SourceSpec, deps: Deps): Promise<AsOf> {
  try {
    if (spec.asOf.kind === 'none') return 'date not published';
    if (spec.asOf.kind === 'layer-edit') return await layerEditAsOf(spec, deps);
    return 'date unavailable';
  } catch {
    return 'date unavailable';
  }
}

export async function layerEditAsOf(spec: SourceSpec, deps: Deps): Promise<AsOf> {
  try {
    const outcome = await queryLayerEditDate(spec, deps);
    if (outcome.kind !== 'value') return 'date unavailable';
    if (spec.dialect === 'ckan') return lastModifiedAsOf(outcome.value);
    if (spec.dialect !== 'socrata') return asOfFromValue(outcome.value, 'layer last edited');
    // Socrata rowsUpdatedAt is epoch seconds. Milliseconds fall outside the range and are refused.
    const seconds = outcome.value;
    if (typeof seconds !== 'number' || !Number.isInteger(seconds)) return 'date unavailable';
    if (seconds < DATE_MIN / 1000 || seconds > DATE_MAX / 1000) return 'date unavailable';
    return asOfFromValue(seconds * 1000, 'dataset last updated');
  } catch {
    return 'date unavailable';
  }
}
