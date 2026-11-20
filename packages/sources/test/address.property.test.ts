// Does not cover the Where_Clause or any live Geocoder reply.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { splitMatched } from '../src/address.js';
import type { GeocoderMatch } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const word = fc.stringMatching(/^[A-Za-z0-9]{1,12}$/);
const component = fc.oneof(fc.constant(undefined), fc.constant(''), word);
const houseToken = fc.stringMatching(/^[0-9]{1,6}$/);
const zip = fc.stringMatching(/^[0-9]{5}$/);

function build(
  token: string,
  parts: Record<string, string | undefined>,
  zipValue: string,
): GeocoderMatch {
  const addressComponents: Record<string, unknown> = { zip: zipValue };
  for (const [k, v] of Object.entries(parts)) {
    if (v !== undefined) addressComponents[k] = v;
  }
  return {
    matchedAddress: `${token} ${parts.streetName ?? ''}, CITY, ST, ${zipValue}`,
    addressComponents,
  } as unknown as GeocoderMatch;
}

describe('street-part join', () => {
  // Feature: core-slice, Property 21: The street part joins the non-empty directional, type and street components
  // Validates: Requirements 6.5, 6.7, 15.10
  it('Property 21: the street part is the non-empty directional, type and street components joined by single spaces', () => {
    fc.assert(
      fc.property(
        houseToken,
        component,
        component,
        component,
        word,
        zip,
        (token, preQualifier, preDirection, preType, streetName, zipValue) => {
          const match = build(token, { preQualifier, preDirection, preType, streetName }, zipValue);
          const key = splitMatched(match);
          expect(key).not.toBeNull();

          const expected = [preQualifier, preDirection, preType, streetName]
            .filter((p): p is string => typeof p === 'string' && p.length > 0)
            .join(' ');
          expect(key!.streetPart).toBe(expected);
          expect(key!.streetPart.endsWith(streetName)).toBe(true);
          expect(key!.streetPart).not.toMatch(/^ | $|  /);
          expect(key!.houseNumber).toBe(token);
          expect(key!.zip).toBe(zipValue);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 21: a missing or empty streetName gives null', () => {
    fc.assert(
      fc.property(
        houseToken,
        component,
        component,
        component,
        fc.oneof(fc.constant(undefined), fc.constant('')),
        zip,
        (token, preQualifier, preDirection, preType, streetName, zipValue) => {
          const match = build(token, { preQualifier, preDirection, preType, streetName }, zipValue);
          expect(splitMatched(match)).toBeNull();
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('town from the Geocoder', () => {
  it('trims tabs and spaces at the edges before upper-casing, like the row side', () => {
    const match = {
      matchedAddress: '10 W 14TH AVE, DENVER, CO, 80204',
      addressComponents: { zip: '80204', streetName: '14TH', city: ' Denver\t' },
    } as unknown as GeocoderMatch;
    expect(splitMatched(match)?.town).toBe('DENVER');
  });
});
