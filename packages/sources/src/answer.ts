import { classifyRecord, overallClass } from './classify.js';
import type { FeedRow } from './feed.js';
import type { Answer, SourceSpec } from './types.js';

function usable(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

// Throws on anything unusable. The caller turns that into source-unavailable (C3).
export function buildAnswer(spec: SourceSpec, matchedAddress: string, kept: readonly FeedRow[]): Answer {
  if (kept.length === 0) throw new Error('no kept rows');
  if (!usable(matchedAddress)) throw new Error('matched address unusable');
  if (!usable(spec.name) || !usable(spec.publisherPage)) throw new Error('source unusable');

  const results = kept.map((row) => classifyRecord(row, spec));
  const overall = overallClass(results.map((r) => r.overall));
  // First in Feed order, so the same record is chosen on every run.
  const pick = results.find((r) => r.overall === overall);
  if (pick === undefined) throw new Error('no record carries the overall class');

  // All three parts come from one record so they can never disagree.
  return {
    state: 'answer',
    matchedAddress,
    class: overall,
    wholeLine: pick.wholeLine,
    utilitySide: pick.utilitySide,
    homeSide: pick.homeSide,
    recordCount: kept.length,
    sourceName: spec.name,
    sourceUrl: spec.publisherPage,
    asOf: 'date not published',
  };
}
