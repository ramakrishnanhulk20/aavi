// This file does not cover how the street part is derived from the Geocoder, or the feed's refusal to send a request.
// The street part is tested in address.property.test.ts.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildCandidateWhere } from '../src/where.js';
import { asciiUpper } from '../src/address.js';
import { sourceSpec, allowedText, houseNumber, forbiddenText } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;

describe('buildCandidateWhere', () => {
  // Feature: source-shapes, Property 11: Address patterns have the stated shape
  // **Validates: Requirements 5.1, 5.2, 5.3, 5.5, 5.6**
  it('Property 11: the pattern, the only percent signs and the exclusion clause have the stated shape', () => {
    fc.assert(
      fc.property(
        sourceSpec,
        houseNumber,
        allowedText({ minLength: 1, maxLength: 30 }),
        (spec, number, street) => {
          const clause = buildCandidateWhere(spec, { houseNumber: number, streetPart: street, zip: '00000' });
          expect(clause).not.toBeNull();
          const text = clause as string;

          const n = asciiUpper(number);
          const s = asciiUpper(street);
          const literal =
            spec.addressPattern === 'spaced' ? quoted(`${n} %${s}%`) : quoted(`${n} ${s}%`);
          const base = `UPPER(${spec.addressField}) LIKE ${literal}`;

          const expected =
            spec.exclude === undefined
              ? base
              : `${base} AND (${spec.exclude.field} IS NULL OR ${spec.exclude.field} <> ${quoted(spec.exclude.value)})`;
          expect(text).toBe(expected);

          const percents = spec.addressPattern === 'spaced' ? 2 : 1;
          expect(text.split('%').length - 1).toBe(percents);
          const suffix =
            spec.exclude === undefined
              ? undefined
              : ` AND (${spec.exclude.field} IS NULL OR ${spec.exclude.field} <> ${quoted(spec.exclude.value)})`;
          expect(suffix === undefined ? text === base : text.endsWith(suffix)).toBe(true);
          expect(text.length).toBe(base.length + (suffix?.length ?? 0));
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: source-shapes, Property 12: Refused text builds no query
  // **Validates: Requirements 5.4, 12.8**
  it('Property 12: a refused house number, street part or exclusion value gives no clause', () => {
    fc.assert(
      fc.property(
        sourceSpec,
        fc.constantFrom<'prefix' | 'spaced'>('prefix', 'spaced'),
        fc.constantFrom<'number' | 'street' | 'exclude'>('number', 'street', 'exclude'),
        forbiddenText,
        houseNumber,
        allowedText({ minLength: 1, maxLength: 30 }),
        allowedText({ minLength: 1, maxLength: 10 }),
        fc.boolean(),
        (base, pattern, refused, bad, number, street, excludeValue, withExclude) => {
          const spec = {
            ...base,
            addressPattern: pattern,
            ...(withExclude || refused === 'exclude'
              ? { exclude: { field: 'EXCLUDEFIELD', value: refused === 'exclude' ? bad : excludeValue } }
              : {}),
          };
          if (!withExclude && refused !== 'exclude') delete (spec as { exclude?: unknown }).exclude;
          const key = {
            houseNumber: refused === 'number' ? bad : number,
            streetPart: refused === 'street' ? bad : street,
            zip: '00000',
          };
          expect(buildCandidateWhere(spec, key)).toBeNull();
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
