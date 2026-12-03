// Does not cover how readSuffix reads each form on its own, the other row verdicts, or the real network.
// The Geocoder is a local stand-in that always agrees with the target, so only the suffix check can stop a row.
// Every home comes from splitMatched, so no home carries a suffix that the parser cannot produce.
// The address is a public building, City-County Building, 414 Grant St, Pittsburgh.
import { describe, expect, it } from 'vitest';
import { splitMatched } from '../src/address.js';
import type { HomeKey } from '../src/address.js';
import { confirmCandidates, rowPasses, toConfirmResult } from '../src/confirm.js';
import type { FeedRow } from '../src/feed.js';
import type { Deps, SourceSpec } from '../src/types.js';

const split: SourceSpec = {
  key: 'example',
  name: 'Example',
  order: 1,
  testBuilding: { number: '414', typedStreet: 'Grant St', word: 'GRANT', tail: 'Pittsburgh, PA 15219' },
  fieldsHash: '0'.repeat(64),
  publisherPage: 'https://example.org/',
  dialect: 'arcgis',
  endpoint: 'https://example.org/FeatureServer/0',
  locality: { city: 'Pittsburgh', state: 'PA', stateFips: '42', placeGeoids: ['4261000'] },
  addressField: 'STREET',
  houseNumberField: 'HOUSE',
  fractionField: 'FRAC',
  addressPattern: 'split',
  cityField: 'TOWN',
  zipField: 'ZIPCODE',
  asOf: { kind: 'none' },
};

// A city that publishes no fraction column: the address is one text with the number in front.
const { houseNumberField: _h, fractionField: _f, ...rest } = split;
const prefix: SourceSpec = { ...rest, addressPattern: 'prefix' };

// The matched address text after the house number, as the Geocoder writes it: '', ' 1/2', ' A', 'A' or '-A'.
const matchedLine = (between: string): string => `414${between} GRANT ST, PITTSBURGH, PA, 15219`;

function homeFrom(matched: string): HomeKey {
  const home = splitMatched({
    matchedAddress: matched,
    addressComponents: { streetName: 'GRANT', zip: '15219', city: 'PITTSBURGH' },
  } as Parameters<typeof splitMatched>[0]);
  if (home === null) throw new Error('the matched line did not split');
  return home;
}

function row(frac: unknown): FeedRow {
  return { HOUSE: '414', STREET: 'GRANT ST', TOWN: 'Pittsburgh', ZIPCODE: '15219', FRAC: frac } as FeedRow;
}

function geocoder(target: string): { deps: Deps; calls: () => number } {
  let calls = 0;
  const stub = (async (): Promise<Response> => {
    calls++;
    const body = { result: { addressMatches: [{ matchedAddress: target, addressComponents: {} }] } };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { deps: { fetch: stub }, calls: () => calls };
}

describe('C7: a fraction or suffix that differs from the matched address', () => {
  const differs: [string, unknown, string][] = [
    ['row with 1/2 against matched with none', '1/2', ''],
    ['row with none against matched with 1/2', null, ' 1/2'],
    ['row with suffix A against matched with none', 'A', ''],
    ['row with none against matched with suffix A', null, ' A'],
    ['row with none against matched with suffix A joined to the number', null, 'A'],
    ['row with suffix B against matched with suffix A', 'B', ' A'],
    ['row with 1/4 against matched with 1/2', '1/4', ' 1/2'],
  ];

  for (const [name, rowFraction, between] of differs) {
    const matched = matchedLine(between);

    it(`C7: drops ${name} without a Geocoder call`, async () => {
      const g = geocoder(matched);
      expect(await rowPasses(split, row(rowFraction), homeFrom(matched), matched, g.deps)).toBe('drop-fraction-differs');
      expect(g.calls()).toBe(0);
    });

    it(`C7: keeps no row for ${name}`, async () => {
      const result = await confirmCandidates(split, homeFrom(matched), matched, [row(rowFraction)], geocoder(matched).deps);
      expect(result).not.toBe('failed');
      if (result === 'failed') return;
      expect(result.kept).toEqual([]);
      expect(result.unconfirmed).toEqual([]);
      expect(result.verdicts).toEqual(['drop-fraction-differs']);
    });
  }

  it('C7: drops a row from a city with no fraction column when the matched address has a fraction', async () => {
    const matched = matchedLine(' 1/2');
    const g = geocoder(matched);
    const plain = { ADDR: '414 GRANT ST', TOWN: 'Pittsburgh', ZIPCODE: '15219' } as FeedRow;
    const noFraction: SourceSpec = { ...prefix, addressField: 'ADDR' };
    expect(await rowPasses(noFraction, plain, homeFrom(matched), matched, g.deps)).toBe('drop-fraction-differs');
    expect(g.calls()).toBe(0);
  });

  it('C7: converts the verdict to drop', () => {
    expect(toConfirmResult('drop-fraction-differs')).toBe('drop');
  });
});

describe('C7: a fraction or suffix that matches the matched address', () => {
  it('C7: keeps a row with the same fraction on both sides', async () => {
    const matched = matchedLine(' 1/2');
    const g = geocoder(matched);
    expect(await rowPasses(split, row('1/2'), homeFrom(matched), matched, g.deps)).toBe('keep');
    expect(g.calls()).toBe(1);
  });

  it('C7: keeps a row with the same letter suffix on both sides', async () => {
    const matched = matchedLine(' A');
    expect(await rowPasses(split, row('A'), homeFrom(matched), matched, geocoder(matched).deps)).toBe('keep');
  });

  it('C7: compares trimmed, upper-case text', async () => {
    const matched = matchedLine(' A');
    expect(await rowPasses(split, row('  a '), homeFrom(matched), matched, geocoder(matched).deps)).toBe('keep');
  });

  it('C7: reads a blank or missing fraction as none', async () => {
    const matched = matchedLine('');
    const deps = geocoder(matched).deps;
    expect(await rowPasses(split, row(''), homeFrom(matched), matched, deps)).toBe('keep');
    expect(await rowPasses(split, row('   '), homeFrom(matched), matched, deps)).toBe('keep');
    expect(await rowPasses(split, row(null), homeFrom(matched), matched, deps)).toBe('keep');
  });
});
