import { queryLayerEditDate } from './feed.js';
import type { AsOf, Deps, SourceSpec } from './types.js';

export const DATE_MIN = 946684800000;
export const DATE_MAX = 4102444800000;

// This is the only file that makes a Date. It never reads the clock or deps.now,
// because a record's date must never be our own fetch time (C5).
export function asOfFromEpoch(value: unknown, basis: 'record date' | 'layer last edited'): AsOf {
  try {
    if (typeof value !== 'number' || !Number.isInteger(value)) return 'date unavailable';
    if (value < DATE_MIN || value > DATE_MAX) return 'date unavailable';
    return { date: new Date(value).toISOString().slice(0, 10), basis };
  } catch {
    return 'date unavailable';
  }
}

export async function layerEditAsOf(spec: SourceSpec, deps: Deps): Promise<AsOf> {
  try {
    const outcome = await queryLayerEditDate(spec, deps);
    if (outcome.kind !== 'value') return 'date unavailable';
    return asOfFromEpoch(outcome.value, 'layer last edited');
  } catch {
    return 'date unavailable';
  }
}
