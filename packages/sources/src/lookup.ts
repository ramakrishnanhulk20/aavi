import { buildAnswer } from './answer.js';
import { layerEditAsOf } from './asof.js';
import { rowAddress, sameLine, splitMatched } from './address.js';
import { confirmCandidates, unconfirmedIsMoreSevere, type RowVerdict } from './confirm.js';
import { filterStyleFor, queryCandidates, readFeedReply, rowIdOf, type FeedRow } from './feed.js';
import { geocode } from './geocode.js';
import { assertValidSpec } from './spec.js';
import type { Deps, GeocoderMatch, LookupResult, NonAnswer, NonAnswerState, SourceSpec } from './types.js';
import { buildCandidateWhere } from './where.js';

export { buildAnswer } from './answer.js';
export { runPool } from './confirm.js';

const MAX_TYPED_LENGTH = 100;

// The only place a non-answer is made. The object has one property, so no class
// can ride along with a failure (C3).
function nonAnswer(
  state: Exclude<NonAnswerState, 'more-than-one-address' | 'confirm-address' | 'not-covered' | 'could-not-confirm-utility'>,
): NonAnswer {
  return Object.freeze({ state });
}
export interface CandidateDiagnostic {
  readonly rowId: string;
  readonly verdict: RowVerdict;
  readonly addressText: string;
}

// For the accuracy command only. lookup never copies it onto an Answer (C27).
export interface MatchDiagnostics {
  readonly candidateCount: number;
  readonly keptCount: number;
  readonly unconfirmedCount: number;
  readonly candidates: readonly CandidateDiagnostic[];
}

export type MatchResult =
  | {
      readonly state: 'matched';
      readonly matchedAddress: string;
      readonly kept: readonly FeedRow[];
      readonly diagnostics: MatchDiagnostics;
    }
  | NonAnswer;

const MAX_CHOICES = 10;

// Two or more Geocoder matches: the visitor picks, so no candidate request is made.
// choicesCut is left off the object unless the list was cut.
function choicesResult(matches: readonly { readonly matchedAddress?: unknown }[]): NonAnswer {
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const m of matches) {
    const text = m?.matchedAddress;
    if (typeof text !== 'string' || text === '') return nonAnswer('source-unavailable');
    if (seen.has(text)) continue;
    seen.add(text);
    texts.push(text);
  }
  if (texts.length > MAX_CHOICES) {
    return Object.freeze({
      state: 'more-than-one-address' as const,
      choices: Object.freeze(texts.slice(0, MAX_CHOICES)),
      choicesCut: true as const,
    });
  }
  return Object.freeze({ state: 'more-than-one-address' as const, choices: Object.freeze(texts) });
}

export type PickedMatch =
  | { readonly state: 'picked'; readonly match: GeocoderMatch }
  | NonAnswer;

// Chooses the one Census match to work from. Zero matches, a list to choose from,
// or a different real address than the one typed each end here as a non-answer,
// so no candidate request is made for them.
export function pickMatch(typedAddress: string, matches: readonly GeocoderMatch[]): PickedMatch {
  if (matches.length === 0) return nonAnswer('address-not-found');
  if (matches.length > 1) return choicesResult(matches);
  const visitor = matches[0];
  if (visitor === undefined) return nonAnswer('source-unavailable');
  if (typeof visitor.matchedAddress !== 'string' || visitor.matchedAddress === '') {
    return nonAnswer('source-unavailable');
  }
  if (!sameLine(typedAddress, visitor.matchedAddress)) {
    return Object.freeze({
      state: 'confirm-address' as const,
      choices: Object.freeze([visitor.matchedAddress]) as unknown as readonly [string],
    });
  }
  return { state: 'picked', match: visitor };
}

// Everything after Census returns one match: split the address, read candidates,
// confirm rows, apply the C7 rule. It makes no Census call and never reads the layer date.
export async function matchAtGeocoded(spec: SourceSpec, visitor: GeocoderMatch, deps: Deps = {}): Promise<MatchResult> {
  try {
    if (typeof visitor.matchedAddress !== 'string' || visitor.matchedAddress === '') {
      return nonAnswer('source-unavailable');
    }
    const home = splitMatched(visitor);
    if (home === null) return nonAnswer('source-unavailable');

    const where = buildCandidateWhere(spec, home, filterStyleFor(spec));
    if (where === null) return nonAnswer('no-exact-match');

    const feed = await queryCandidates(spec, where, deps, readFeedReply);
    if (feed.kind === 'failed' || feed.kind === 'error') return nonAnswer('source-unavailable');
    if (feed.kind === 'incomplete') return nonAnswer('could-not-confirm-unique-match');
    if (feed.rows.length === 0) return nonAnswer('no-exact-match');

    // home carries the Census town, which confirmCandidates checks against the
    // spec's cityField before any Geocoder call.
    const confirmed = await confirmCandidates(spec, home, visitor.matchedAddress, feed.rows, deps);
    if (confirmed === 'failed') return nonAnswer('source-unavailable');
    if (confirmed.kept.length === 0) {
      return nonAnswer(confirmed.unconfirmed.length > 0 ? 'could-not-confirm-unique-match' : 'no-exact-match');
    }
    if (unconfirmedIsMoreSevere(spec, confirmed)) return nonAnswer('could-not-confirm-unique-match');

    // Built from the verdicts confirmCandidates already holds, so no row is compared twice.
    const candidates = feed.rows.map((row, i): CandidateDiagnostic =>
      Object.freeze({
        rowId: rowIdOf(row) ?? '',
        verdict: confirmed.verdicts[i] ?? 'unconfirmed-address-unusable',
        addressText: rowAddress(spec, row) ?? '',
      }),
    );
    const diagnostics: MatchDiagnostics = Object.freeze({
      candidateCount: feed.rows.length,
      keptCount: confirmed.kept.length,
      unconfirmedCount: confirmed.unconfirmed.length,
      candidates: Object.freeze(candidates),
    });
    return { state: 'matched', matchedAddress: visitor.matchedAddress, kept: confirmed.kept, diagnostics };
  } catch {
    return nonAnswer('source-unavailable');
  }
}

// Every step before the Answer is built. It never reads the layer date.
export async function matchAddress(spec: SourceSpec, typedAddress: unknown, deps: Deps = {}): Promise<MatchResult> {
  try {
    assertValidSpec(spec);
    if (typeof typedAddress !== 'string') return nonAnswer('address-not-found');
    if (typedAddress.trim().length === 0 || typedAddress.length > MAX_TYPED_LENGTH) {
      return nonAnswer('address-not-found');
    }

    const geo = await geocode(typedAddress, deps);
    if (!geo.ok) return nonAnswer('source-unavailable');
    const picked = pickMatch(typedAddress, geo.matches);
    if (picked.state !== 'picked') return picked;
    return await matchAtGeocoded(spec, picked.match, deps);
  } catch {
    return nonAnswer('source-unavailable');
  }
}
export async function lookup(spec: SourceSpec, typedAddress: unknown, deps: Deps = {}): Promise<LookupResult> {
  const matched = await matchAddress(spec, typedAddress, deps);
  if (matched.state !== 'matched') return matched;
  try {
    const answer = buildAnswer(spec, matched.matchedAddress, matched.kept);
    if (spec.asOf.kind !== 'layer-edit') return answer;
    // The layer read runs only for an answer, on the spec's own timeout. layerEditAsOf
    // never throws, so a failed or slow read keeps the answer with an unavailable date.
    return { ...answer, asOf: await layerEditAsOf(spec, deps) };
  } catch {
    return nonAnswer('source-unavailable');
  }
}