// Does not cover the Choices_Result (two or more matches), a Geocoder or Feed failure, the layer date,
// or the visitor's typing the line back. It covers only what one Geocoder match can lead to.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { matchAddress } from '../src/lookup.js';
import { sameLine } from '../src/address.js';
import { detroitSpec } from '../src/specs.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, houseNumber, word } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// Property 10: The Confirm_Result holds exactly one Geocoder string, and a single match yields exactly one of three outcomes.
// **Validates: Requirements 18.9, 18.10, 18.11, 18.12, 18.13, 18.14**

const spec = detroitSpec;
const wholeField = spec.wholeLine!.field;
const utilityField = spec.utilitySide!.raiseOnly![0]!.field;
const homeField = spec.homeSide!.raiseOnly![0]!.field;

type Typed = 'folded' | 'changed';
type MatchText = 'text' | 'missing' | 'empty' | 'number';

const scenario = fc.record({
  match: geocoderMatch,
  typed: fc.constantFrom<Typed>('folded', 'changed'),
  matchText: fc.constantFrom<MatchText>('text', 'text', 'text', 'missing', 'empty', 'number'),
  gap: fc.constantFrom(' ', '  ', ' \t '),
  lower: fc.boolean(),
  extra: word,
  number: houseNumber,
  rowCount: fc.integer({ min: 0, max: 3 }),
});

describe('Property 10: one match gives one of three outcomes', () => {
  it('holds one Geocoder string and no more, and answers only for the same line', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const line = s.match.matchedAddress;
        const typed =
          s.typed === 'folded'
            ? ` ${(s.lower ? line.toLowerCase() : line).replace(/,/g, ' ').replace(/ +/g, s.gap)} `
            : `${line} ${s.extra}`;

        const sent: Record<string, unknown> = { addressComponents: s.match.addressComponents };
        if (s.matchText === 'text') sent.matchedAddress = line;
        else if (s.matchText === 'empty') sent.matchedAddress = '';
        else if (s.matchText === 'number') sent.matchedAddress = 7;

        const rows = Array.from({ length: s.rowCount }, (_, i) => ({ address: `${s.number} ROW${i}X` }));

        const route = (url: URL): Scripted | undefined => {
          if (url.href.startsWith(spec.endpoint)) {
            return {
              json: {
                features: rows.map((r, i) => ({
                  attributes: {
                    OBJECTID: i + 1,
                    [spec.addressField]: r.address,
                    [wholeField]: 'x',
                    [utilityField]: 'x',
                    [homeField]: 'x',
                  },
                })),
              },
            };
          }
          return { json: { result: { addressMatches: [sent] } } };
        };

        const net = createFakeFetch(route);
        const result = await matchAddress(spec, typed, { fetch: net.fetch });
        const feedCalls = net.urls.filter((u) => u.startsWith(spec.endpoint));

        if (s.matchText !== 'text') {
          expect(result).toEqual({ state: 'source-unavailable' });
          expect(feedCalls).toEqual([]);
          return;
        }

        const same = sameLine(typed, line);
        expect(same).toBe(s.typed === 'folded');

        if (!same) {
          expect(Object.keys(result).sort()).toEqual(['choices', 'state']);
          expect(result.state).toBe('confirm-address');
          const choices = (result as unknown as { choices: unknown }).choices;
          expect(Array.isArray(choices)).toBe(true);
          expect(choices).toEqual([line]);
          expect(typeof (choices as unknown[])[0]).toBe('string');
          expect(feedCalls).toEqual([]);
          return;
        }

        expect(result.state).not.toBe('confirm-address');
        expect(result.state).not.toBe('more-than-one-address');
        if (result.state === 'matched') {
          expect(result.matchedAddress).toBe(line);
          expect(Object.keys(result).sort()).toEqual(['diagnostics', 'kept', 'matchedAddress', 'state']);
        } else {
          expect(Object.keys(result)).toEqual(['state']);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('Property 10: the Confirm_Result carries nothing but the line', () => {
  it('has no class, record, coordinate or id', async () => {
    await fc.assert(
      fc.asyncProperty(geocoderMatch, word, async (match, extra) => {
        const sent = { ...match, coordinates: { x: 1.5, y: 2.5 }, tigerLine: { tigerLineId: '123' } };
        const net = createFakeFetch(() => ({ json: { result: { addressMatches: [sent] } } }));
        const result = await matchAddress(spec, `${match.matchedAddress} ${extra}`, { fetch: net.fetch });
        expect(result).toEqual({ state: 'confirm-address', choices: [match.matchedAddress] });
        const text = JSON.stringify(result);
        expect(text).not.toContain('coordinates');
        expect(text).not.toContain('tigerLine');
        expect(text).not.toContain('class');
        expect(text).not.toContain('record');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
