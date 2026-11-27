// This file does not cover the Choices_Result (two or more Geocoder matches), the layer date read,
// or recorded fixtures. Every address here is built by fast-check at run time.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { lookup, matchAddress } from '../src/lookup.js';
import { sameLine } from '../src/address.js';
import { buildAnswer } from '../src/answer.js';
import { detroitSpec } from '../src/specs.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { frozenLookup } from './helpers/frozenLookup.js';
import { geocoderMatch, houseNumber, word, rawValue } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const wholeField = spec.wholeLine!.field;
const utilityField = spec.utilitySide!.raiseOnly![0]!.field;
const homeField = spec.homeSide!.raiseOnly![0]!.field;

const raw = fc.oneof(fc.constantFrom(...Object.keys(spec.wholeLine!.classMap)), rawValue);

type RowMode = 'same' | 'other' | 'none' | 'two' | 'fault';
type GeoMode = 'one' | 'none' | 'fault' | 'bad-shape';
type FeedMode = 'rows' | 'fault' | 'bad-shape';
type TypedKind = 'normal' | 'blank' | 'too-long' | 'not-text';

const scenario = fc.record({
  visitor: geocoderMatch,
  other: geocoderMatch,
  typedWord: word,
  number: houseNumber,
  salt: fc.nat(1_000_000),
  sameText: fc.boolean(),
  typedKind: fc.constantFrom<TypedKind>('normal', 'normal', 'normal', 'blank', 'too-long', 'not-text'),
  geoMode: fc.constantFrom<GeoMode>('one', 'one', 'one', 'none', 'fault', 'bad-shape'),
  feedMode: fc.constantFrom<FeedMode>('rows', 'rows', 'rows', 'fault', 'bad-shape'),
  rows: fc.array(
    fc.record({
      mode: fc.constantFrom<RowMode>('same', 'same', 'other', 'none', 'two', 'fault'),
      whole: raw,
      utility: raw,
      home: raw,
    }),
    { maxLength: 5 },
  ),
});

describe('matchAddress and lookup against the 0.7.0 lookup', () => {
  // Feature: address-match, Property 1: matchAddress and lookup agree with 0.7.0 on every state, and the Answer is unchanged
  // **Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.6, 1.8**
  it('Property 1: states agree, Answers are deeply equal, and matchAddress matches lookup', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const typedText = `${s.number} ${s.typedWord} typed`;
        const typed: unknown =
          s.typedKind === 'normal' ? typedText
          : s.typedKind === 'blank' ? '   '
          : s.typedKind === 'too-long' ? 'x'.repeat(101)
          : 42;
        const asked = typedText;
        const other = { matchedAddress: `${s.other.matchedAddress} OTHER`, addressComponents: s.other.addressComponents };
        const rows = s.rows.map((r, i) => ({ ...r, address: `${s.number} ROW${i}X${s.salt}` }));

        const route = (url: URL): Scripted | undefined => {
          if (url.href.startsWith(spec.endpoint)) {
            if (s.feedMode === 'fault') return { fault: 'transport-error' };
            if (s.feedMode === 'bad-shape') return { json: { unexpected: true } };
            return {
              json: {
                features: rows.map((r, i) => ({
                  attributes: {
                    OBJECTID: i + 1,
                    [spec.addressField]: r.address,
                    [wholeField]: r.whole,
                    [utilityField]: r.utility,
                    [homeField]: r.home,
                  },
                })),
              },
            };
          }
          const q = url.searchParams.get('address') ?? '';
          if (q === asked) {
            if (s.geoMode === 'fault') return { fault: 'transport-error' };
            if (s.geoMode === 'bad-shape') return { json: { result: 'nope' } };
            return { json: { result: { addressMatches: s.geoMode === 'one' ? [s.visitor] : [] } } };
          }
          const row = rows.find((r) => q.startsWith(`${r.address}, `));
          if (!row) return undefined;
          switch (row.mode) {
            case 'same': return { json: { result: { addressMatches: [s.visitor] } } };
            case 'other': return { json: { result: { addressMatches: [other] } } };
            case 'none': return { json: { result: { addressMatches: [] } } };
            case 'two': return { json: { result: { addressMatches: [s.visitor, other] } } };
            case 'fault': return { fault: 'transport-error' };
          }
        };

        const run = async <T>(fn: (deps: { fetch: typeof fetch }) => Promise<T>): Promise<T> =>
          fn({ fetch: createFakeFetch(route).fetch });

        if (s.typedKind === 'normal' && s.geoMode === 'one' && !sameLine(typedText, s.visitor.matchedAddress)) {
          // The Geocoder's line is a different line: the visitor confirms it, and no candidate request is made.
          const net = createFakeFetch(route);
          const confirm = { state: 'confirm-address', choices: [s.visitor.matchedAddress] };
          expect(await matchAddress(spec, typed, { fetch: net.fetch })).toEqual(confirm);
          expect(net.urls.filter((u) => u.startsWith(spec.endpoint))).toEqual([]);
          expect(await lookup(spec, typed, { fetch: createFakeFetch(route).fetch })).toEqual(confirm);
          return;
        }

        const frozen = await run((d) => frozenLookup(spec, typed, d));
        const now = await run((d) => lookup(spec, typed, d));
        const matched = await run((d) => matchAddress(spec, typed, d));

        expect(now).toEqual(frozen);

        if (now.state === 'answer') {
          if (matched.state !== 'matched') throw new Error(`expected matched, got ${matched.state}`);
          expect(buildAnswer(spec, matched.matchedAddress, matched.kept)).toEqual(now);
        } else {
          expect(matched).toEqual({ state: now.state });
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
