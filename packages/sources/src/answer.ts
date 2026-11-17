import { classify, overallClass } from './classify.js';
import type { FeedRow } from './feed.js';
import type { Answer, Class, SourceSpec } from './types.js';

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

// Throws on anything unusable; the caller turns that into source-unavailable.
export function buildAnswer(spec: SourceSpec, matchedAddress: string, kept: readonly FeedRow[]): Answer {
  const classes: Class[] = kept.map((row) => classify(row[spec.wholeLineField], spec));
  const overall = overallClass(classes);
  // First in Feed order, so the same row is chosen on every run.
  const pick = kept[classes.indexOf(overall)];
  if (pick === undefined) throw new Error('no row carries the overall class');

  if (!nonEmpty(matchedAddress)) throw new Error('matched address unusable');
  if (!nonEmpty(spec.name) || !nonEmpty(spec.publisherPage)) throw new Error('source unusable');

  // The three raw values come from one row so they can never disagree.
  const raw = (field: string): unknown => (pick[field] === undefined ? null : pick[field]);

  return {
    state: 'answer',
    matchedAddress,
    class: overall,
    wholeLineRaw: raw(spec.wholeLineField),
    utilitySideRaw: raw(spec.utilitySideField),
    homeSideRaw: raw(spec.homeSideField),
    recordCount: kept.length,
    sourceName: spec.name,
    sourceUrl: spec.publisherPage,
    asOf: 'date not published',
  };
}
