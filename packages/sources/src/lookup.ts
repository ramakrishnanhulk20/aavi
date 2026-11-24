import { buildAnswer } from './answer.js';
import { layerEditAsOf } from './asof.js';
import { splitMatched } from './address.js';
import { confirmCandidates, unconfirmedIsMoreSevere } from './confirm.js';
import { filterStyleFor, queryCandidates, readFeedReply } from './feed.js';
import { geocode } from './geocode.js';
import { assertValidSpec } from './spec.js';
import type { LookupResult, NonAnswer, NonAnswerState, Deps, SourceSpec } from './types.js';
import { buildCandidateWhere } from './where.js';

export { buildAnswer } from './answer.js';
export { runPool } from './confirm.js';

const MAX_TYPED_LENGTH = 100;

// The only place a non-answer is made. The object has one property, so no class
// can ride along with a failure (C3).
function nonAnswer(state: NonAnswerState): NonAnswer {
  return Object.freeze({ state });
}
export async function lookup(spec: SourceSpec, typedAddress: unknown, deps: Deps = {}): Promise<LookupResult> {
  try {
    assertValidSpec(spec);
    if (typeof typedAddress !== 'string') return nonAnswer('address-not-found');
    if (typedAddress.trim().length === 0 || typedAddress.length > MAX_TYPED_LENGTH) {
      return nonAnswer('address-not-found');
    }

    const geo = await geocode(typedAddress, deps);
    if (!geo.ok) return nonAnswer('source-unavailable');
    if (geo.matches.length === 0) return nonAnswer('address-not-found');
    if (geo.matches.length > 1) return nonAnswer('more-than-one-address');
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
    const confirmed = await confirmCandidates(spec, home, visitor.matchedAddress, feed.rows, deps);
    if (confirmed === 'failed') return nonAnswer('source-unavailable');
    if (confirmed.kept.length === 0) return nonAnswer('no-exact-match');
    if (unconfirmedIsMoreSevere(spec, confirmed)) return nonAnswer('could-not-confirm-unique-match');

    const answer = buildAnswer(spec, visitor.matchedAddress, confirmed.kept);
    if (spec.asOf.kind !== 'layer-edit') return answer;
    // The layer read runs only for an answer, on the spec's own timeout. layerEditAsOf
    // never throws, so a failed or slow read keeps the answer with an unavailable date.
    return { ...answer, asOf: await layerEditAsOf(spec, deps) };
  } catch {
    return nonAnswer('source-unavailable');
  }
}
