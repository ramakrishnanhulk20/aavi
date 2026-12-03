// Does not cover the live servers, the census and count steps of a block, an answer after a confirmation, or the compiled script.
// Only the Geocoder is scripted. Every other request has no route, so a lookup after the typed-back line ends in a non-answer, which is enough to show the line was typed back.
// Addresses are built from the building's own parts, so no street address is written as one literal.
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { BUILDINGS, DEMO, buildingAddress } from '../scripts/buildings.js';
import type { Building } from '../scripts/buildings.js';
import { lookupWithConfirm, runBlock, runDemo } from '../scripts/prove.js';
import { specs } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function spec(key: string): SourceSpec {
  const found = specs.get(key);
  if (found === undefined) throw new Error(`no spec: ${key}`);
  return found;
}

function normalized(address: string): string {
  return address.toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ').trim();
}

function match(matchedAddress: string) {
  return { matchedAddress, addressComponents: { zip: '00000' } };
}

function geocodeBody(addressMatches: unknown[]) {
  return { result: { addressMatches } };
}

// The first typed line gets `first`. The typed-back line gets no match, so the lookup ends there.
function geocodeOnly(building: Building, first: unknown[]) {
  const typed = normalized(buildingAddress(building));
  return createFakeFetch((url) => {
    if (url.hostname !== 'geocoding.geo.census.gov') return undefined;
    const input = normalized(url.searchParams.get('address') ?? '');
    return { json: geocodeBody(input === typed ? first : []) };
  });
}

function typedLines(fake: { urls: string[] }): string[] {
  return fake.urls
    .map((u) => new URL(u))
    .filter((u) => u.hostname === 'geocoding.geo.census.gov')
    .map((u) => normalized(u.searchParams.get('address') ?? ''));
}

function choiceWith(building: Building, tag: string): string {
  return `${building.number} ${building.word}${tag} ST, ${building.tail}`;
}

function choiceWithout(building: Building, tag: string): string {
  return `${building.number} QQ${tag} ST, ${building.tail}`;
}

const ENTRIES: Array<[string, Building]> = [
  ...Object.entries(BUILDINGS),
  ...DEMO.map((entry, i): [string, Building] => [`demo ${i + 1}`, entry]),
];

describe('proof confirm path', () => {
  it.each(ENTRIES)('confirms %s when the one choice holds the check word, prints the line and types it back', async (_label, building) => {
    const choice = choiceWith(building, 'ZQ');
    const fake = geocodeOnly(building, [match(choice)]);
    const out: string[] = [];
    const result = await lookupWithConfirm(spec('detroit'), building, { fetch: fake.fetch }, (l) => out.push(l));

    expect(out).toEqual([`confirmed: ${JSON.stringify(choice)}`]);
    expect(typedLines(fake)).toEqual([normalized(buildingAddress(building)), normalized(choice)]);
    expect(result).toEqual({ state: 'address-not-found' });
  });

  it.each(ENTRIES)('fails %s when the choice lacks the check word and does not type it back', async (_label, building) => {
    const choice = choiceWithout(building, 'ZQ');
    const fake = geocodeOnly(building, [match(choice)]);
    const out: string[] = [];
    const result = await lookupWithConfirm(spec('detroit'), building, { fetch: fake.fetch }, (l) => out.push(l));

    expect(result).toBe('confirm-failed');
    expect(out).toEqual([]);
    expect(typedLines(fake)).toEqual([normalized(buildingAddress(building))]);
  });

  it('fails a block whose choice lacks the word, and keeps the first failure kind', async () => {
    const building = BUILDINGS.detroit as Building;
    const fake = geocodeOnly(building, [match(choiceWithout(building, 'ZQ'))]);
    const out: string[] = [];
    const result = await runBlock('detroit', spec('detroit'), { out: (l) => out.push(l), err: () => {} }, { fetch: fake.fetch });

    expect(result).toEqual({ key: 'detroit', pass: false, failureKind: 'confirm-failed' });
    expect(out).toContain('detroit\tfail\tconfirm-failed');
    expect(out.some((l) => l.startsWith('confirmed:'))).toBe(false);
    expect(typedLines(fake).filter((l) => l !== normalized(buildingAddress(building)))).toEqual([]);
  });

  it('fails a block that returns a Choices_Result and picks nothing', async () => {
    const building = BUILDINGS.detroit as Building;
    const fake = geocodeOnly(building, [match(choiceWith(building, 'AA')), match(choiceWith(building, 'BB'))]);
    const out: string[] = [];
    const result = await runBlock('detroit', spec('detroit'), { out: (l) => out.push(l), err: () => {} }, { fetch: fake.fetch });

    expect(result).toEqual({ key: 'detroit', pass: false, failureKind: 'confirm-failed' });
    expect(out.some((l) => l.startsWith('confirmed:'))).toBe(false);
    expect(typedLines(fake).filter((l) => l !== normalized(buildingAddress(building)))).toEqual([]);
  });

  it('prints confirmed lines for both demo buildings and fails each demo entry whose lookup does not answer', async () => {
    const typed = new Map(DEMO.map((entry) => [normalized(buildingAddress(entry)), entry]));
    const fake = createFakeFetch((url) => {
      if (url.hostname !== 'geocoding.geo.census.gov') return undefined;
      const entry = typed.get(normalized(url.searchParams.get('address') ?? ''));
      return { json: geocodeBody(entry === undefined ? [] : [match(choiceWith(entry, 'ZQ'))]) };
    });
    const out: string[] = [];
    const pass = await runDemo({ out: (l) => out.push(l), err: () => {} }, { fetch: fake.fetch });

    expect(pass).toBe(false);
    expect(out.filter((l) => l.startsWith('confirmed:'))).toEqual(DEMO.map((e) => `confirmed: ${JSON.stringify(choiceWith(e, 'ZQ'))}`));
    expect(out.at(-1)).toBe('demo: fail');
  });

  it('prints no confirmed line for a key that is not a building, and makes no request', async () => {
    const fake = createFakeFetch(() => undefined);
    const out: string[] = [];
    const result = await runBlock('not-a-city', spec('detroit'), { out: (l) => out.push(l), err: () => {} }, { fetch: fake.fetch });

    expect(result).toEqual({ key: 'not-a-city', pass: false, failureKind: 'no-building' });
    expect(out.some((l) => l.startsWith('confirmed:'))).toBe(false);
    expect(fake.calls()).toBe(0);
  });

  it('prints a confirmed line only when the choice holds the check word, for any building and any extra text', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...ENTRIES),
        fc.string({ unit: fc.constantFrom('q', 'v', 'x'), minLength: 1, maxLength: 6 }),
        fc.boolean(),
        fc.boolean(),
        async ([, building], tag, withWord, lower) => {
          const base = withWord ? choiceWith(building, tag) : choiceWithout(building, tag);
          const choice = withWord && lower ? base.replace(building.word, building.word.toLowerCase()) : base;
          const fake = geocodeOnly(building, [match(choice)]);
          const out: string[] = [];
          const result = await lookupWithConfirm(spec('detroit'), building, { fetch: fake.fetch }, (l) => out.push(l));

          if (withWord) {
            expect(out).toEqual([`confirmed: ${JSON.stringify(choice)}`]);
            expect(typedLines(fake)).toHaveLength(2);
            expect(result).not.toBe('confirm-failed');
          } else {
            expect(out).toEqual([]);
            expect(typedLines(fake)).toHaveLength(1);
            expect(result).toBe('confirm-failed');
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
