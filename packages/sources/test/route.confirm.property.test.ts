// Does not cover the Census reply parser, the source calls after a match is chosen, the combiner, or the time budget.
// Matches carry no geography, so a chosen match ends at could-not-confirm-utility with no source called.
// The first match line comes from the recorded Census fixture. The other lines are public-building style text built here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lookupAddress } from '../src/route.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const recorded: string = fixture('geocode-2-woodward.json').result.addressMatches[0].matchedAddress;
const BASES: readonly string[] = [
  recorded,
  '100' + ' MTESTSTREET ST, MARTOWN, TS, 00000',
  '101' + ' MTESTSTREET ST, MARTOWN, TS, 00000',
  '12' + ' RUE CAFÉ ST, TESTVILLE, TS, 00001',
  '5 ÅNGSTRÖM AVE, TESTVILLE, TS, 00001',
];

// Written separately from the code under test: NFC, trim, collapse runs of spaces, upper-case a to z only.
function canonical(text: string): string {
  return text
    .normalize('NFC')
    .trim()
    .replace(/ +/g, ' ')
    .replace(/[a-z]/g, (c) => c.toUpperCase());
}

type Edit = (s: string) => string;
const edits: readonly Edit[] = [
  (s) => s,
  (s) => s.toLowerCase(),
  (s) => s.toUpperCase(),
  (s) => `  ${s}   `,
  (s) => s.replace(/ /g, '   '),
  (s) => s.normalize('NFD'),
  (s) => s.normalize('NFC'),
  (s) => s.replace(/ /g, '\u00a0'),
  (s) => s.replace(/,/g, ''),
  (s) => s.slice(0, -1),
  (s) => `${s}x`,
];

const form = fc.tuple(fc.constantFrom(...BASES), fc.constantFrom(...edits)).map(([base, edit]) => edit(base));
// A returned line is never blank, because a blank line is a different non-answer.
const line = form.filter((s) => s.trim() !== '');

const scenario = fc
  .tuple(
    fc.array(line, { minLength: 1, maxLength: 6 }),
    fc.oneof(
      form,
      fc.string({ maxLength: 60 }),
      fc.constantFrom('', '   ', 'x'),
    ),
    fc.nat(),
    fc.boolean(),
  )
  .map(([lines, free, at, fromList]) => {
    const confirm = fromList ? (lines[at % lines.length] as string) : free;
    return { lines, confirm: confirm.length > 200 ? confirm.slice(0, 200) : confirm };
  });

function transport(lines: readonly string[]) {
  const addressMatches = lines.map((matchedAddress) => ({ matchedAddress, addressComponents: {} }));
  return createFakeFetch((url) =>
    url.hostname === 'geocoding.geo.census.gov' ? { json: { result: { addressMatches } } } : undefined,
  );
}

describe('Feature: public-routes, Property 3: a confirm string selects only an exact, returned match', () => {
  it('answers only when exactly one returned line equals the confirm string in canonical form', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async ({ lines, confirm }) => {
        const net = transport(lines);
        const result = await lookupAddress({ address: 'any typed text', confirm }, { fetch: net.fetch }, { specList: [] });

        const wanted = canonical(confirm);
        const equal = lines.filter((l) => canonical(l) === wanted);

        if (equal.length === 1) {
          expect(result).toEqual({ state: 'could-not-confirm-utility', utilities: [] });
        } else {
          expect(result.state).toBe(lines.length === 1 ? 'confirm-address' : 'more-than-one-address');
          const choices = (result as { choices: readonly string[] }).choices;
          expect(Object.keys(result).filter((k) => k !== 'choicesCut').sort()).toEqual(['choices', 'state']);
          for (const c of choices) expect(lines).toContain(c);
        }
        expect(net.urls.length).toBe(1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('answers a case, spacing and Unicode-form variant of exactly one returned line', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...BASES), fc.constantFrom(...edits.slice(0, 7)), async (base, edit) => {
        const net = transport([base, '999' + ' MTESTSTREET ST, MARTOWN, TS, 00000']);
        const confirm = edit(base);
        fc.pre(canonical(confirm) === canonical(base));
        const result = await lookupAddress({ address: 'any typed text', confirm }, { fetch: net.fetch }, { specList: [] });
        expect(result).toEqual({ state: 'could-not-confirm-utility', utilities: [] });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('never answers when two returned lines are equal under the canonical form', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...BASES), fc.constantFrom(...edits.slice(0, 7)), async (base, edit) => {
        const twin = edit(base);
        fc.pre(canonical(twin) === canonical(base) && twin.trim() !== '');
        const net = transport([base, twin]);
        const result = await lookupAddress({ address: 'any typed text', confirm: base }, { fetch: net.fetch }, { specList: [] });
        expect(result.state).toBe('more-than-one-address');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
