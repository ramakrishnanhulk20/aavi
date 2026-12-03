// Does not cover the Geocoder reply shapes, the diagnostics block of matchAddress, the accuracy command, or the real network.
// The Geocoder is a local stand-in that answers by the house number that leads the queried text. Addresses are built from parts.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HomeKey } from '../src/address.js';
import { confirmCandidates, rowPasses, toConfirmResult, type RowVerdict } from '../src/confirm.js';
import type { FeedRow } from '../src/feed.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { frozenConfirmCandidates } from './helpers/frozenConfirm.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec: SourceSpec = {
  key: 'example',
  name: 'Example',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
  fieldsHash: '0'.repeat(64),
  publisherPage: 'https://example.org/',
  dialect: 'arcgis',
  endpoint: 'https://example.org/FeatureServer/0',
  locality: { city: 'Detroit', state: 'MI', stateFips: '26', placeGeoids: ['2622000'] },
  addressField: 'ADDR',
  fractionField: 'FRAC',
  addressPattern: 'prefix',
  cityField: 'TOWN',
  zipField: 'ZIPCODE',
  asOf: { kind: 'none' },
};

const line = (n: string): string => [n, 'WOODWARD', 'AVE,', 'DETROIT,', 'MI,', '48226'].join(' ');
const TARGET = line('2');
const OTHER = line('4');
const HOME: HomeKey = { houseNumber: '2', suffix: null, streetPart: 'WOODWARD', zip: '48226', town: 'DETROIT' };
const street = (n: string): string => `${n} Woodward Ave`;

const ALL_WORDS: readonly RowVerdict[] = [
  'keep',
  'drop-town-differs',
  'drop-zip-differs',
  'drop-geocodes-elsewhere',
  'drop-fraction-differs',
  'unconfirmed-town-unusable',
  'unconfirmed-zip-unusable',
  'unconfirmed-address-unusable',
  'unconfirmed-geocoder-matches-not-one',
];

// One row per verdict word, and the Geocoder answers each house number its own way.
const CASES: readonly { word: RowVerdict; over: Record<string, unknown> }[] = [
  { word: 'keep', over: {} },
  { word: 'drop-town-differs', over: { TOWN: 'Dearborn' } },
  { word: 'drop-zip-differs', over: { ZIPCODE: '48201' } },
  { word: 'drop-geocodes-elsewhere', over: { ADDR: street('4') } },
  // The fraction check runs before the Geocoder, so this row is dropped for its fraction, not for where it geocodes.
  { word: 'drop-fraction-differs', over: { ADDR: street('4'), FRAC: '1/2' } },
  { word: 'unconfirmed-town-unusable', over: { TOWN: '  ' } },
  { word: 'unconfirmed-zip-unusable', over: { ZIPCODE: null } },
  { word: 'unconfirmed-address-unusable', over: { ADDR: '' } },
  { word: 'unconfirmed-geocoder-matches-not-one', over: { ADDR: street('6') } },
];

const ANSWERS: Record<string, string[]> = { '2': [TARGET], '4': [OTHER], '6': [TARGET, OTHER], '8': [] };

function row(over: Record<string, unknown> = {}): FeedRow {
  return { ADDR: street('2'), TOWN: 'Detroit', ZIPCODE: '48226', ...over } as FeedRow;
}

function geocoder(fail = false): Deps {
  const fetchStub = (async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (fail) return new Response('{}', { status: 500 });
    const query = url.searchParams.get('address') ?? '';
    const matches = (ANSWERS[query.split(' ')[0] ?? ''] ?? []).map((matchedAddress) => ({
      matchedAddress,
      addressComponents: {},
    }));
    return new Response(JSON.stringify({ result: { addressMatches: matches } }), { status: 200 });
  }) as typeof fetch;
  return { fetch: fetchStub };
}

describe('every Row_Verdict word', () => {
  it('lists nine distinct words', () => {
    expect(new Set(ALL_WORDS).size).toBe(9);
    expect(CASES.map((c) => c.word)).toEqual(ALL_WORDS);
  });

  for (const c of CASES) {
    it(`rowPasses gives ${c.word} from its fake reply`, async () => {
      expect(await rowPasses(spec, row(c.over), HOME, TARGET, geocoder())).toBe(c.word);
    });
  }

  it('confirmCandidates holds one verdict per row, in input order', async () => {
    const rows = CASES.map((c) => row(c.over));
    const result = await confirmCandidates(spec, HOME, TARGET, rows, geocoder());
    expect(result).not.toBe('failed');
    if (result === 'failed') return;
    expect(result.verdicts).toEqual(ALL_WORDS);
  });

  it('maps keep to keep, each unconfirmed word to unconfirmed and each drop word to drop', () => {
    const mapped = ALL_WORDS.map((w) => [w, toConfirmResult(w)]);
    expect(mapped).toEqual([
      ['keep', 'keep'],
      ['drop-town-differs', 'drop'],
      ['drop-zip-differs', 'drop'],
      ['drop-geocodes-elsewhere', 'drop'],
      ['drop-fraction-differs', 'drop'],
      ['unconfirmed-town-unusable', 'unconfirmed'],
      ['unconfirmed-zip-unusable', 'unconfirmed'],
      ['unconfirmed-address-unusable', 'unconfirmed'],
      ['unconfirmed-geocoder-matches-not-one', 'unconfirmed'],
    ]);
  });
});

describe('keep, unconfirmed and drop are the same as before', () => {
  it('confirmCandidates sorts the nine cases into the lists the 0.7.0 copy gives', async () => {
    const rows = CASES.map((c) => row(c.over));
    const now = await confirmCandidates(spec, HOME, TARGET, rows, geocoder());
    const then = await frozenConfirmCandidates(spec, HOME, TARGET, rows, geocoder());
    if (now === 'failed' || then === 'failed') throw new Error('expected both to finish');
    expect({ kept: now.kept, unconfirmed: now.unconfirmed }).toEqual(then);
    expect(now.kept).toEqual([rows[0]]);
    expect(now.unconfirmed).toEqual([rows[5], rows[6], rows[7], rows[8]]);
  });

  it('the Visitor_Pick test passes a row exactly when confirmCandidates keeps it', async () => {
    for (const c of CASES) {
      const r = row(c.over);
      const passes = (await rowPasses(spec, r, HOME, TARGET, geocoder())) === 'keep';
      const confirmed = await confirmCandidates(spec, HOME, TARGET, [r], geocoder());
      if (confirmed === 'failed') throw new Error('expected a result');
      expect(passes).toBe(confirmed.kept.length === 1);
    }
  });

  it('gives failed in both when the Geocoder fails', async () => {
    const rows = [row()];
    expect(await confirmCandidates(spec, HOME, TARGET, rows, geocoder(true))).toBe('failed');
    expect(await frozenConfirmCandidates(spec, HOME, TARGET, rows, geocoder(true))).toBe('failed');
  });

  it('holds for any mix of rows', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom(...CASES.map((c) => c.over).concat([{ ADDR: street('8') }])), { maxLength: 8 }), async (overs) => {
        const rows = overs.map((o) => row(o));
        const now = await confirmCandidates(spec, HOME, TARGET, rows, geocoder());
        const then = await frozenConfirmCandidates(spec, HOME, TARGET, rows, geocoder());
        if (now === 'failed' || then === 'failed') return now === then;
        const sameLists = JSON.stringify({ kept: now.kept, unconfirmed: now.unconfirmed }) === JSON.stringify(then);
        const verdictsAgree = now.verdicts.every((v, i) => {
          const r = rows[i] as FeedRow;
          const expected = now.kept.includes(r) ? 'keep' : now.unconfirmed.includes(r) ? 'unconfirmed' : 'drop';
          return toConfirmResult(v) === expected;
        });
        return sameLists && verdictsAgree && now.verdicts.length === rows.length;
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
