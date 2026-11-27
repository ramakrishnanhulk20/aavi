// Does not cover how the Choices_Result is built (its cap, order and duplicates), the Row_Id, or the visitor's pick in the accuracy command.
// It scripts the Geocoder by the exact typed string. Every address is built from parts at run time.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detroitSpec, lookup } from '../src/index.js';
import { matchAddress } from '../src/lookup.js';
import { createFakeFetch, type FakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, houseNumber, word, type GeneratedMatch } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;
if (!spec.wholeLine) throw new Error('the Detroit spec must declare a whole-line class');
const WHOLE_FIELD = spec.wholeLine.field;
const SIDE_FIELDS: readonly string[] = [spec.utilitySide, spec.homeSide].flatMap((side) => [
  ...(side?.official ? [side.official.field] : []),
  ...(side?.raiseOnly ?? []).map((p) => p.field),
]);

interface Scenario {
  choice: string;
  other: string;
  matches: GeneratedMatch[];
  rows: number;
}

// 0, 1 or 2 to 12 distinct matches, so each branch of the property is drawn often.
const matchesForReply: fc.Arbitrary<GeneratedMatch[]> = fc.oneof(
  fc.constant<GeneratedMatch[]>([]),
  fc.array(geocoderMatch, { minLength: 1, maxLength: 1 }),
  fc.uniqueArray(geocoderMatch, { minLength: 2, maxLength: 12, selector: (m) => m.matchedAddress }),
);

const typedText = fc.tuple(houseNumber, word).map(([n, w]) => `${n} ${w}`);

const foldedCopy = (line: string): string => line.toLowerCase().replace(/,/g, '');

const scenario: fc.Arbitrary<Scenario> = fc
  .record({
    choice: geocoderMatch.map((m) => m.matchedAddress),
    other: typedText,
    matches: matchesForReply,
    rows: fc.integer({ min: 0, max: 3 }),
  })
  .map((s): Scenario => {
    // One match: the Choice is the Geocoder's own line and the other text is a folded copy of it, so both are the same line.
    const only = s.matches.length === 1 ? s.matches[0] : undefined;
    return only === undefined ? s : { ...s, choice: only.matchedAddress, other: foldedCopy(only.matchedAddress) };
  })
  .filter((s) => s.choice !== s.other);

// The Geocoder answers the typed string with `matches`. A later call for a feed row gets one match.
function transport(typed: string, s: Scenario): FakeFetch {
  const rowReply: Scripted = { json: { result: { addressMatches: s.matches.slice(0, 1) } } };
  return createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const asked = url.searchParams.get('address') ?? '';
      return asked === typed ? { json: { result: { addressMatches: s.matches } } } : rowReply;
    }
    if (url.host === FEED_HOST) {
      if (!url.searchParams.has('where')) return { json: { editingInfo: { dataLastEditDate: 1_700_000_000_000 } } };
      const features = Array.from({ length: s.rows }, (_, i) => {
        const attributes: Record<string, unknown> = {
          OBJECTID: i + 1,
          [spec.addressField]: `${i + 1} ROWSTREET${i}`,
          [WHOLE_FIELD]: 'Lead Status Unknown',
        };
        for (const field of SIDE_FIELDS) attributes[field] = null;
        return { attributes };
      });
      return { json: { features } };
    }
    return undefined;
  });
}

function candidateQueries(urls: readonly string[]): number {
  return urls.filter((u) => new URL(u).host === FEED_HOST && new URL(u).searchParams.has('where')).length;
}

describe('a chosen Choice passed back as the typed address', () => {
  it('Property 7: gives the result any other string with the same scripted reply gives', async () => {
    // Feature: address-match, Property 7: A chosen Choice is looked up as any typed address would be
    // **Validates: Requirements 3.9, 3.10**
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const asChoice = transport(s.choice, s);
        const asOther = transport(s.other, s);
        const fromChoice = await matchAddress(spec, s.choice, { fetch: asChoice.fetch });
        const fromOther = await matchAddress(spec, s.other, { fetch: asOther.fetch });
        expect(fromChoice).toEqual(fromOther);

        const lookedUpChoice = await lookup(spec, s.choice, { fetch: transport(s.choice, s).fetch });
        const lookedUpOther = await lookup(spec, s.other, { fetch: transport(s.other, s).fetch });
        expect(lookedUpChoice).toEqual(lookedUpOther);

        if (s.matches.length === 0) {
          expect(fromChoice).toEqual({ state: 'address-not-found' });
          expect(lookedUpChoice).toEqual({ state: 'address-not-found' });
        }
        if (s.matches.length >= 2) {
          // A second Choices_Result, never an automatic pick, and no candidate query.
          expect(fromChoice.state).toBe('more-than-one-address');
          expect(lookedUpChoice.state).toBe('more-than-one-address');
          expect(candidateQueries(asChoice.urls)).toBe(0);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a Choice with one Geocoder match is matched like a typed address', async () => {
    const match = fc.sample(geocoderMatch, 1)[0]!;
    const s: Scenario = { choice: match.matchedAddress, other: foldedCopy(match.matchedAddress), matches: [match], rows: 1 };
    const fromChoice = await matchAddress(spec, s.choice, { fetch: transport(s.choice, s).fetch });
    expect(fromChoice.state).not.toBe('confirm-address');
    expect(fromChoice).toEqual(await matchAddress(spec, s.other, { fetch: transport(s.other, s).fetch }));
  });
});
