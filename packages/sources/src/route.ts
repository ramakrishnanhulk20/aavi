import { asciiUpper } from './address.js';
import { buildAnswer } from './answer.js';
import { layerEditAsOf } from './asof.js';
import { stepLimit } from './deadline.js';
import { epaSystemsAt } from './epa.js';
import { cachedFieldList, specFingerprint } from './feed.js';
import { geocode } from './geocode.js';
import { matchAtGeocoded, pickMatch } from './lookup.js';
import { specs as registry } from './specs.js';
import type { Answer, Deps, GeoCodes, GeocoderMatch, LookupResult, NonAnswer, SourceSpec } from './types.js';

export const TIME_BUDGET_MS = 25_000;
const MAX_ADDRESS = 100;
const MAX_CONFIRM = 200;

type PlainState =
  | 'address-not-found'
  | 'source-unavailable'
  | 'source-changed'
  | 'could-not-confirm-unique-match'
  | 'no-exact-match'
  | 'not-covered';

// The only place this file makes a non-answer. The object has one property, so no
// class can ride along with a failure (C3).
function plain(state: PlainState): NonAnswer {
  return Object.freeze({ state });
}

// Codes are compared as whole strings and names are never compared (C42).
// A null place code matches no placeGeoids list.
export function candidatesFor(geo: GeoCodes | null, specs: readonly SourceSpec[]): SourceSpec[] {
  if (geo === null) return [];
  const out: SourceSpec[] = [];
  for (const spec of specs) {
    const loc = spec.locality;
    if (loc.stateFips !== geo.stateFips) continue;
    if (loc.placeGeoids !== undefined) {
      if (geo.placeGeoid !== null && loc.placeGeoids.includes(geo.placeGeoid)) out.push(spec);
    } else if (loc.countyGeoids !== undefined) {
      if (loc.countyGeoids.includes(geo.countyGeoid)) out.push(spec);
    } else {
      out.push(spec);
    }
  }
  return out;
}

// Reads the live field list (cached) and compares its fingerprint with the Spec's. A failed read
// and a changed shape are both non-answers, so no class can follow either (C3, C14).
export async function checkFields(spec: SourceSpec, deps: Deps = {}): Promise<'ok' | 'source-unavailable' | 'source-changed'> {
  const read = await cachedFieldList(spec, deps);
  if (read.kind !== 'fields') return 'source-unavailable';
  const live = specFingerprint(spec, read.fields);
  if (live === 'fields-missing') return 'source-changed';
  return live === spec.fieldsHash ? 'ok' : 'source-changed';
}

// One source, one Census match already chosen. It shares matchAtGeocoded with lookup (C8)
// and makes no Census call.
export async function lookupAtMatch(spec: SourceSpec, match: GeocoderMatch, deps: Deps = {}): Promise<LookupResult> {
  try {
    const fieldCheck = await checkFields(spec, deps);
    if (fieldCheck !== 'ok') return plain(fieldCheck);
    const matched = await matchAtGeocoded(spec, match, deps);
    if (matched.state !== 'matched') return matched;
    const answer = buildAnswer(spec, matched.matchedAddress, matched.kept);
    if (spec.asOf.kind !== 'layer-edit') return answer;
    return { ...answer, asOf: await layerEditAsOf(spec, deps) };
  } catch {
    return plain('source-unavailable');
  }
}

// Rules 6.3 to 6.7, in that order. results[i] belongs to specs[i]. Anything that is
// not an answer or a named definite result counts as unavailable, so an unknown
// state can never let an answer through.
export function combine(results: readonly LookupResult[], specs: readonly SourceSpec[]): LookupResult {
  try {
    if (results.length !== specs.length) return plain('source-unavailable');
    if (results.length === 0) return plain('not-covered');

    const answers: { answer: Answer; spec: SourceSpec }[] = [];
    let unavailable = false;
    let unconfirmed = false;
    let changed = false;
    results.forEach((r, i) => {
      const spec = specs[i] as SourceSpec;
      if (r === undefined || r === null) {
        unavailable = true;
      } else if (r.state === 'answer') {
        answers.push({ answer: r, spec });
      } else if (r.state === 'could-not-confirm-unique-match') {
        unconfirmed = true;
      } else if (r.state === 'source-changed') {
        changed = true;
      } else if (r.state !== 'no-exact-match') {
        unavailable = true;
      }
    });

    if (unavailable) return plain('source-unavailable');
    // Owner decision: source-changed answers only when it is the sole non-definite kind.
    // Next to an unconfirmed match it falls to source-unavailable (Requirement 1.12).
    if (changed && unconfirmed) return plain('source-unavailable');
    if (changed) return plain('source-changed');
    if (unconfirmed) return plain('could-not-confirm-unique-match');
    if (answers.length >= 2) {
      return Object.freeze({
        state: 'could-not-confirm-utility' as const,
        utilities: Object.freeze(
          answers.map((a) => Object.freeze({ name: a.spec.name, publisherPage: a.spec.publisherPage })),
        ),
      });
    }
    const only = answers[0];
    if (only !== undefined) return { ...only.answer, source: only.spec.key };
    return plain('no-exact-match');
  } catch {
    return plain('source-unavailable');
  }
}

// The one form both sides of a confirm comparison are put in (Requirement 5.6).
// Upper-casing uses the one shared helper, which maps a-z only. Both sides get the
// same treatment, so a non-ASCII letter can only make two strings differ, never match.
export function canonicalConfirm(text: string): string {
  return asciiUpper(text.normalize('NFC').trim().replace(/ +/g, ' '));
}

export interface LookupAddressInput {
  address: unknown;
  confirm?: unknown;
}

// budgetMs and specList exist so tests can shorten the budget and pass their own specs.
// Callers on the site leave both out and get 25 seconds and the registry.
export interface LookupAddressOptions {
  budgetMs?: number;
  specList?: readonly SourceSpec[];
}

// The link must parse and be https. The returned text is the parser's own href (C26).
function checkedHref(page: string): string | null {
  try {
    const url = new URL(page);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function withCheckedLinks(result: LookupResult): LookupResult {
  if (result.state !== 'could-not-confirm-utility') return result;
  const utilities: { name: string; publisherPage: string }[] = [];
  for (const u of result.utilities) {
    const href = checkedHref(u.publisherPage);
    if (href === null) return plain('source-unavailable');
    utilities.push(Object.freeze({ name: u.name, publisherPage: href }));
  }
  return Object.freeze({ state: 'could-not-confirm-utility' as const, utilities: Object.freeze(utilities) });
}

// Runs every candidate in parallel under one timer. A candidate still running when the
// timer fires counts as unavailable. The timer is always cleared.
async function runCandidates(
  candidates: readonly SourceSpec[],
  match: GeocoderMatch,
  deps: Deps,
  budgetMs: number,
): Promise<LookupResult[]> {
  const results: LookupResult[] = candidates.map(() => plain('source-unavailable'));
  const work = Promise.all(
    candidates.map(async (spec, i) => {
      results[i] = await lookupAtMatch(spec, match, deps);
    }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, stepLimit(deps.deadline, budgetMs));
  });
  try {
    await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
  return results;
}

// One Census call, then every candidate source, then the combiner (C7, C12, C42).
// The confirm text is only compared with matches from this same call. It is never
// sent, returned or logged (C40).
export async function lookupAddress(
  input: LookupAddressInput,
  deps: Deps = {},
  options: LookupAddressOptions = {},
): Promise<LookupResult> {
  try {
    const address = input?.address;
    const confirm = input?.confirm;
    if (typeof address !== 'string' || address.trim().length === 0 || address.length > MAX_ADDRESS) {
      return plain('address-not-found');
    }
    if (confirm !== undefined && (typeof confirm !== 'string' || confirm.length > MAX_CONFIRM)) {
      return plain('address-not-found');
    }

    if (deps.beforeRequest !== undefined && !(await deps.beforeRequest('census'))) {
      return plain('source-unavailable');
    }
    const geo = await geocode(address, deps);
    if (!geo.ok) return plain('source-unavailable');

    let match: GeocoderMatch;
    if (confirm === undefined) {
      const picked = pickMatch(address, geo.matches);
      if (picked.state !== 'picked') return picked;
      match = picked.match;
    } else {
      const wanted = canonicalConfirm(confirm);
      const equal = geo.matches.filter(
        (m) => typeof m.matchedAddress === 'string' && canonicalConfirm(m.matchedAddress) === wanted,
      );
      const only = equal[0];
      if (equal.length === 1 && only !== undefined) {
        match = only;
      } else if (geo.matches.length === 0) {
        return plain('address-not-found');
      } else if (geo.matches.length === 1) {
        const one = geo.matches[0] as GeocoderMatch;
        if (typeof one.matchedAddress !== 'string' || one.matchedAddress === '') return plain('source-unavailable');
        return Object.freeze({
          state: 'confirm-address' as const,
          choices: Object.freeze([one.matchedAddress]) as unknown as readonly [string],
        });
      } else {
        // Several matches never pick one. pickMatch builds the capped choice list.
        return pickMatch(address, geo.matches) as NonAnswer;
      }
    }

    // Without a usable geography no source can be chosen, so no source is called.
    // The list is empty because no utility was identified.
    if (match.geo === null) return Object.freeze({ state: 'could-not-confirm-utility' as const, utilities: Object.freeze([]) });

    const candidates = candidatesFor(match.geo, options.specList ?? [...registry.values()]);
    if (candidates.length === 0) {
      const notCovered = plain('not-covered');
      if (match.point === null) return notCovered;
      if (deps.beforeRequest !== undefined && !(await deps.beforeRequest('epa'))) return notCovered;
      const systems = await epaSystemsAt(match.point, deps);
      if (systems === null || systems.length === 0) return notCovered;
      return Object.freeze({ state: 'not-covered' as const, waterSystems: Object.freeze(systems) });
    }

    const results = await runCandidates(candidates, match, deps, options.budgetMs ?? TIME_BUDGET_MS);
    return withCheckedLinks(combine(results, candidates));
  } catch {
    return plain('source-unavailable');
  }
}
