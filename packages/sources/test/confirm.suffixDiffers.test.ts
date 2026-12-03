// Does not cover how readSuffix reads each form on its own, the town, ZIP and unit checks, the other row verdicts,
// the dialect filters, or the real network. The Census stand-in tidies every row's address to the target's, so only
// the local suffix comparison can drop a row. Every address is a public building, City-County Building, Grant St.
import { describe, expect, it } from 'vitest';
import { rowAddress, splitMatched } from '../src/address.js';
import type { HomeKey } from '../src/address.js';
import { confirmCandidates, rowPasses } from '../src/confirm.js';
import type { FeedRow } from '../src/feed.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { buildCandidateWhere } from '../src/where.js';

const NUMBER = ['4', '1', '4'].join('');
const STREET = 'GRANT ST';
const TAIL = 'PITTSBURGH, PA, 15219';

const base: SourceSpec = {
  key: 'example',
  name: 'Example',
  order: 1,
  testBuilding: { number: NUMBER, typedStreet: 'Grant St', word: 'GRANT', tail: 'Pittsburgh, PA 15219' },
  fieldsHash: '0'.repeat(64),
  publisherPage: 'https://example.org/',
  dialect: 'arcgis',
  endpoint: 'https://example.org/FeatureServer/0',
  locality: { city: 'Pittsburgh', state: 'PA', stateFips: '42', placeGeoids: ['4261000'] },
  addressField: 'ADDR',
  addressPattern: 'prefix',
  cityField: 'TOWN',
  zipField: 'ZIPCODE',
  asOf: { kind: 'none' },
};

const split: SourceSpec = {
  ...base,
  addressField: 'STREET',
  houseNumberField: 'HOUSE',
  fractionField: 'FRAC',
  addressPattern: 'split',
};

// The matched address as the Geocoder writes it: the house number, then the suffix text, then street and place.
function matchedLine(between: string): string {
  return `${NUMBER}${between} ${STREET}, ${TAIL}`;
}

function homeFrom(matched: string): HomeKey {
  const home = splitMatched({
    matchedAddress: matched,
    addressComponents: { streetName: 'GRANT', zip: '15219', city: 'PITTSBURGH' },
  } as Parameters<typeof splitMatched>[0]);
  if (home === null) throw new Error('the matched line did not split');
  return home;
}

function textRow(between: string): FeedRow {
  return { ADDR: `${NUMBER}${between} ${STREET}`, TOWN: 'Pittsburgh', ZIPCODE: '15219' } as FeedRow;
}

function splitRow(fraction: string | null): FeedRow {
  return { HOUSE: NUMBER, STREET, TOWN: 'Pittsburgh', ZIPCODE: '15219', FRAC: fraction } as FeedRow;
}

function tidyCensus(target: string): { deps: Deps; calls: () => number } {
  let calls = 0;
  const stub = (async (): Promise<Response> => {
    calls++;
    const body = { result: { addressMatches: [{ matchedAddress: target, addressComponents: {} }] } };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { deps: { fetch: stub }, calls: () => calls };
}

async function verdictOf(spec: SourceSpec, row: FeedRow, matchedBetween: string): Promise<string> {
  const matched = matchedLine(matchedBetween);
  const census = tidyCensus(matched);
  return rowPasses(spec, row, homeFrom(matched), matched, census.deps);
}

async function keptCount(spec: SourceSpec, row: FeedRow, matchedBetween: string): Promise<number> {
  const matched = matchedLine(matchedBetween);
  const result = await confirmCandidates(spec, homeFrom(matched), matched, [row], tidyCensus(matched).deps);
  if (result === 'failed') throw new Error('the Census stand-in failed');
  return result.kept.length;
}

describe('C7: a row whose suffix differs from the matched address is dropped, St. Louis shaped', () => {
  for (const [name, between] of [
    ['a row with 1/2 after the house number', ' 1/2'],
    ['a row with the letter A after the house number', ' A'],
  ] as const) {
    it(`C7: drops ${name} for a plain matched address, with no Census call`, async () => {
      const matched = matchedLine('');
      const census = tidyCensus(matched);
      const verdict = await rowPasses(base, textRow(between), homeFrom(matched), matched, census.deps);
      expect(verdict).toBe('drop-fraction-differs');
      expect(census.calls()).toBe(0);
      expect(await keptCount(base, textRow(between), '')).toBe(0);
    });
  }
});

describe('C7: a matched address with a suffix keeps no row that has none', () => {
  for (const [name, between] of [
    ['the fraction 1/2', ' 1/2'],
    ['the letter A after a space', ' A'],
    ['the letter A joined to the number', 'A'],
    ['the letter A joined with a hyphen', '-A'],
  ] as const) {
    it(`C7: keeps no plain row for a matched address with ${name}`, async () => {
      expect(await keptCount(base, textRow(''), between)).toBe(0);
      expect(await verdictOf(base, textRow(''), between)).toBe('drop-fraction-differs');
    });
  }
});

describe('C7: a direction letter is not a suffix', () => {
  it('C7: keeps a row with a direction letter after the house number for a plain matched address', async () => {
    expect(await keptCount(base, textRow(' N'), '')).toBe(1);
  });

  it('C7: keeps a plain row for a matched address with a direction letter after the house number', async () => {
    expect(await keptCount(base, textRow(''), ' NE')).toBe(1);
  });
});

describe('C7: Pittsburgh shaped, house number and fraction column apart', () => {
  it('C7: keeps a row with house number and column A for a matched address with A joined to the number', async () => {
    expect(await verdictOf(split, splitRow('A'), 'A')).toBe('keep');
    expect(await keptCount(split, splitRow('A'), 'A')).toBe(1);
  });

  it('C7: drops a row with no suffix for the same matched address', async () => {
    expect(await verdictOf(split, splitRow(null), 'A')).toBe('drop-fraction-differs');
    expect(await keptCount(split, splitRow(null), 'A')).toBe(0);
  });

  it('C7: reads the row text and the matched address the same way', () => {
    const row = splitRow('A');
    expect(rowAddress(split, row)).not.toBeNull();
    expect(homeFrom(matchedLine('A')).suffix).toBe('A');
  });
});

describe('C7: each dialect that publishes a fraction compares it with the matched address', () => {
  const dialects: [string, SourceSpec][] = [
    ['arcgis', { ...split, dialect: 'arcgis' }],
    ['socrata', { ...split, dialect: 'socrata', endpoint: 'https://example.org/resource/abcd-1234.json' }],
    [
      'ckan',
      {
        ...split,
        dialect: 'ckan',
        endpoint: 'https://example.org/api/3/action/datastore_search_sql',
        resource: '00000000-0000-4000-8000-000000000000',
      },
    ],
  ];

  for (const [dialect, spec] of dialects) {
    it(`C7: ${dialect} keeps no row with 1/2 for a plain matched address`, async () => {
      expect(await keptCount(spec, splitRow('1/2'), '')).toBe(0);
      expect(await verdictOf(spec, splitRow('1/2'), '')).toBe('drop-fraction-differs');
    });

    it(`C7: ${dialect} keeps no plain row for a matched address with 1/2`, async () => {
      expect(await keptCount(spec, splitRow(null), ' 1/2')).toBe(0);
      expect(await verdictOf(spec, splitRow(null), ' 1/2')).toBe('drop-fraction-differs');
    });

    it(`C7: ${dialect} keeps a row whose fraction equals the matched address's`, async () => {
      expect(await keptCount(spec, splitRow('1/2'), ' 1/2')).toBe(1);
    });
  }
});

describe('C7: a row whose suffix cannot be read is dropped against a plain home', () => {
  // Pittsburgh's live fraction column holds each of these. Expected verdicts are written here, not read from readSuffix.
  const columnValues = ['E', 'N', 'AB', 'REAR', '-307', 'A-B', '\u00bd', '1/2A'];

  for (const value of columnValues) {
    it(`C7: drops a row whose fraction column is ${JSON.stringify(value)} for a plain matched address`, async () => {
      expect(await verdictOf(split, splitRow(value), '')).toBe('drop-fraction-differs');
      expect(await keptCount(split, splitRow(value), '')).toBe(0);
    });
  }

  it('C7: drops a row whose address line has 2B as its second token for a plain matched address', async () => {
    expect(await verdictOf(base, textRow(' 2B'), '')).toBe('drop-fraction-differs');
    expect(await keptCount(base, textRow(' 2B'), '')).toBe(0);
  });
});

describe('C7: a street word after the house number is not a suffix, on both sides', () => {
  // The number and street change here, so the helpers above are not used.
  function homeOn(matched: string, streetName: string, town: string, zip: string): HomeKey {
    const home = splitMatched({
      matchedAddress: matched,
      addressComponents: { streetName, zip, city: town },
    } as Parameters<typeof splitMatched>[0]);
    if (home === null) throw new Error('the matched line did not split');
    return home;
  }

  const dc: SourceSpec = { ...base, key: 'dc-example', cityField: 'TOWN', zipField: 'ZIPCODE' };

  for (const [name, line, streetName] of [
    ['the DC lettered street', ['1500', 'K ST NW'].join(' '), 'K'],
    ['the DC numbered street with an ordinal', ['1500', '14TH ST NW'].join(' '), '14TH'],
  ] as const) {
    it(`C7: keeps a row for ${name} against an identical matched address`, async () => {
      const matched = `${line}, WASHINGTON, DC, 20005`;
      const home = homeOn(matched, streetName, 'WASHINGTON', '20005');
      const row = { ADDR: line, TOWN: 'Washington', ZIPCODE: '20005' } as FeedRow;
      expect(await rowPasses(dc, row, home, matched, tidyCensus(matched).deps)).toBe('keep');
      const result = await confirmCandidates(dc, home, matched, [row], tidyCensus(matched).deps);
      if (result === 'failed') throw new Error('the Census stand-in failed');
      expect(result.kept.length).toBe(1);
    });
  }

  // With no street type, the comma follows the letter. The home must still read the letter as the row does.
  it('C7: keeps the split row for a one-letter street with no street type, and reads both sides alike', async () => {
    const matched = ['1500', 'K'].join(' ') + ', WASHINGTON, DC, 20005';
    const home = homeOn(matched, 'K', 'WASHINGTON', '20005');
    const splitDc: SourceSpec = { ...dc, addressField: 'STREET', houseNumberField: 'HOUSE', addressPattern: 'split' };
    const row = { HOUSE: '1500', STREET: 'K', TOWN: 'Washington', ZIPCODE: '20005' } as FeedRow;
    expect(home.suffix).toBe('K');
    expect(await rowPasses(splitDc, row, home, matched, tidyCensus(matched).deps)).toBe('keep');
  });
});

describe('C7, C9: a home written 123A is found in Pittsburgh split rows end to end', () => {
  const pittsburgh: SourceSpec = { ...split, key: 'pgh-example' };
  const matched = `123A ${STREET}, ${TAIL}`;

  function row(number: string, fraction: string | null): FeedRow {
    return { HOUSE: number, STREET, TOWN: 'Pittsburgh', ZIPCODE: '15219', FRAC: fraction } as FeedRow;
  }

  it('C9: the filter for the joined home does not name the fraction column', () => {
    const where = buildCandidateWhere(pittsburgh, homeFrom(matched));
    expect(where).not.toBeNull();
    expect(where).not.toContain('FRAC');
  });

  it('C7: keeps the row with house number 123 and fraction column A, and drops the plain 123 row', async () => {
    const census = tidyCensus(matched);
    const home = homeFrom(matched);
    expect(await rowPasses(pittsburgh, row('123', 'A'), home, matched, census.deps)).toBe('keep');
    expect(await rowPasses(pittsburgh, row('123', null), home, matched, census.deps)).toBe('drop-fraction-differs');
    expect(await rowPasses(pittsburgh, row('123', 'B'), home, matched, census.deps)).toBe('drop-fraction-differs');
  });
});
