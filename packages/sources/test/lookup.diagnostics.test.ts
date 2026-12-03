// Does not cover the Non_Answer states of matchAddress, the layer date read, or how the accuracy command prints the block.
// Replies are scripted through the fake transport. Addresses are built from parts, never held as one literal.
import { describe, expect, it } from 'vitest';
import { buildAnswer } from '../src/answer.js';
import { rowIdOf } from '../src/feed.js';
import { GEOCODER_URL } from '../src/geocode.js';
import { lookup, matchAddress } from '../src/lookup.js';
import type { SourceSpec } from '../src/types.js';
import { arcgisCandidateReply } from './helpers/candidateReplies.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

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
  addressPattern: 'prefix',
  cityField: 'TOWN',
  zipField: 'ZIPCODE',
  wholeLine: { field: 'KIND', classMap: { Lead: 'lead', 'Non-Lead': 'non-lead' } },
  asOf: { kind: 'none' },
};

const GEOCODER_HOST = new URL(GEOCODER_URL).host;
const line = (n: string): string => [n, 'WOODWARD', 'AVE,', 'DETROIT,', 'MI,', '48226'].join(' ');
const street = (n: string): string => `${n} Woodward Ave`;
const TARGET = line('2');
const OTHER = line('4');
const TYPED = [street('2'), 'Detroit,', 'MI', '48226'].join(' ').toLowerCase();

const VERDICT_WORDS = [
  'keep',
  'drop-town-differs',
  'drop-zip-differs',
  'drop-fraction-differs',
  'drop-geocodes-elsewhere',
  'unconfirmed-town-unusable',
  'unconfirmed-zip-unusable',
  'unconfirmed-address-unusable',
  'unconfirmed-geocoder-matches-not-one',
];

const base = { TOWN: 'Detroit', ZIPCODE: '48226', KIND: 'Non-Lead' };
const ROWS: Record<string, unknown>[] = [
  { ...base, ADDR: street('2'), KIND: 'Lead' },
  { ...base, ADDR: street('4') },
  { ...base, ADDR: street('2'), TOWN: 'Dearborn' },
  { ...base, ADDR: street('2'), ZIPCODE: '' },
  { ...base, ADDR: street('6') },
];

function transport() {
  const answers: Record<string, string[]> = { '2': [TARGET], '4': [OTHER], '6': [TARGET, OTHER] };
  return createFakeFetch((url) => {
    if (url.host !== GEOCODER_HOST) return arcgisCandidateReply(ROWS);
    const query = url.searchParams.get('address') ?? '';
    const names = query === TYPED ? [TARGET] : (answers[query.split(' ')[0] ?? ''] ?? []);
    const addressMatches = names.map((matchedAddress) => ({
      matchedAddress,
      addressComponents: { streetName: 'WOODWARD', zip: '48226', city: 'DETROIT' },
    }));
    return { json: { result: { addressMatches } } };
  });
}

describe('the diagnostics block of a Matched_Result', () => {
  it('carries the counts and each candidate in feed order', async () => {
    const result = await matchAddress(spec, TYPED, { fetch: transport().fetch });
    expect(result.state).toBe('matched');
    if (result.state !== 'matched') return;
    const d = result.diagnostics;
    expect(d.candidateCount).toBe(5);
    expect(d.keptCount).toBe(1);
    expect(d.unconfirmedCount).toBe(2);
    expect(d.candidates.map((c) => c.verdict)).toEqual([
      'keep',
      'drop-geocodes-elsewhere',
      'drop-town-differs',
      'unconfirmed-zip-unusable',
      'unconfirmed-geocoder-matches-not-one',
    ]);
    expect(d.candidates.map((c) => c.addressText)).toEqual(ROWS.map((r) => r.ADDR));
    expect(d.candidates.map((c) => c.rowId)).toEqual(['1', '2', '3', '4', '5']);
    for (const c of d.candidates) expect(VERDICT_WORDS).toContain(c.verdict);
  });

  it('gives each candidate exactly a Row_Id, a verdict and address text, and freezes the block', async () => {
    const result = await matchAddress(spec, TYPED, { fetch: transport().fetch });
    if (result.state !== 'matched') throw new Error('expected a matched result');
    for (const c of result.diagnostics.candidates) {
      expect(Object.keys(c).sort()).toEqual(['addressText', 'rowId', 'verdict']);
      expect(Object.isFrozen(c)).toBe(true);
    }
    expect(Object.keys(result.diagnostics).sort()).toEqual(['candidateCount', 'candidates', 'keptCount', 'unconfirmedCount']);
    expect(Object.isFrozen(result.diagnostics)).toBe(true);
  });

  it('ties the kept count to the kept rows and their ids to the candidates', async () => {
    const result = await matchAddress(spec, TYPED, { fetch: transport().fetch });
    if (result.state !== 'matched') throw new Error('expected a matched result');
    expect(result.kept).toHaveLength(result.diagnostics.keptCount);
    const keptIds = result.kept.map((r) => rowIdOf(r));
    const keepIds = result.diagnostics.candidates.filter((c) => c.verdict === 'keep').map((c) => c.rowId);
    expect(keptIds).toEqual(keepIds);
  });
});

describe('the Answer from lookup', () => {
  it('has no new property and equals the answer built from the kept rows', async () => {
    const matched = await matchAddress(spec, TYPED, { fetch: transport().fetch });
    const answer = await lookup(spec, TYPED, { fetch: transport().fetch });
    if (matched.state !== 'matched') throw new Error('expected a matched result');
    expect(answer).toEqual(buildAnswer(spec, matched.matchedAddress, matched.kept));
    expect(Object.keys(answer).sort()).toEqual(
      [
        'asOf',
        'base',
        'class',
        'homeSide',
        'matchedAddress',
        'recordCount',
        'sourceName',
        'sourceUrl',
        'state',
        'utilitySide',
        'wholeLine',
      ].sort(),
    );
    const text = JSON.stringify(answer);
    for (const word of VERDICT_WORDS.slice(1)) expect(text).not.toContain(word);
    expect(text).not.toContain('diagnostics');
  });

  it('gives a Non_Answer with the state only', async () => {
    const fake = createFakeFetch((url) => (url.host === GEOCODER_HOST ? { json: { result: { addressMatches: [] } } } : undefined));
    const result = await lookup(spec, TYPED, { fetch: fake.fetch });
    expect(result).toEqual({ state: 'address-not-found' });
  });
});
