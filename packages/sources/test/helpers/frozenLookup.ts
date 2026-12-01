// Byte-for-byte copy of the 0.7.0 lookup logic, kept only for comparison tests and never imported from src/.
// Only the import paths differ from src/lookup.ts. Not covered: confirmCandidates, which is frozenConfirm.ts.
import { buildAnswer } from '../../src/answer.js';
import { layerEditAsOf } from '../../src/asof.js';
import { splitMatched } from '../../src/address.js';
import { unconfirmedIsMoreSevere } from '../../src/confirm.js';
import { filterStyleFor, queryCandidates, readFeedReply } from '../../src/feed.js';
import { geocode } from '../../src/geocode.js';
import { assertValidSpec } from '../../src/spec.js';
import type { LookupResult, NonAnswer, NonAnswerState, Deps, SourceSpec } from '../../src/types.js';
import { buildCandidateWhere } from '../../src/where.js';
import { frozenConfirmCandidates } from './frozenConfirm.js';

const MAX_TYPED_LENGTH = 100;

// The only place a non-answer is made. The object has one property, so no class
// can ride along with a failure (C3).
function nonAnswer(
  state: Exclude<NonAnswerState, 'more-than-one-address' | 'confirm-address' | 'not-covered' | 'could-not-confirm-utility'>,
): NonAnswer {
  return Object.freeze({ state });
}
export async function frozenLookup(spec: SourceSpec, typedAddress: unknown, deps: Deps = {}): Promise<LookupResult> {
  try {
    assertValidSpec(spec);
    if (typeof typedAddress !== 'string') return nonAnswer('address-not-found');
    if (typedAddress.trim().length === 0 || typedAddress.length > MAX_TYPED_LENGTH) {
      return nonAnswer('address-not-found');
    }

    const geo = await geocode(typedAddress, deps);
    if (!geo.ok) return nonAnswer('source-unavailable');
    if (geo.matches.length === 0) return nonAnswer('address-not-found');
    // The 0.7.0 result had no choices list. The cast keeps that shape for comparison tests.
    if (geo.matches.length > 1) return Object.freeze({ state: 'more-than-one-address' }) as unknown as NonAnswer;
    const visitor = geo.matches[0];
    if (visitor === undefined) return nonAnswer('source-unavailable');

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
    const confirmed = await frozenConfirmCandidates(spec, home, visitor.matchedAddress, feed.rows, deps);
    if (confirmed === 'failed') return nonAnswer('source-unavailable');
    if (confirmed.kept.length === 0) return nonAnswer('no-exact-match');
    if (unconfirmedIsMoreSevere(spec, { ...confirmed, verdicts: [] })) return nonAnswer('could-not-confirm-unique-match');

    const answer = buildAnswer(spec, visitor.matchedAddress, confirmed.kept);
    if (spec.asOf.kind !== 'layer-edit') return answer;
    // The layer read runs only for an answer, on the spec's own timeout. layerEditAsOf
    // never throws, so a failed or slow read keeps the answer with an unavailable date.
    return { ...answer, asOf: await layerEditAsOf(spec, deps) };
  } catch {
    return nonAnswer('source-unavailable');
  }
}
