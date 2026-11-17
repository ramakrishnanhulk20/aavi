// Does not cover whitespace outside space, tab, CR and LF (such as U+00A0) or any lookup or census behaviour.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classify, SEVERITY_ORDER } from '../src/classify.js';
import { detroitSpec } from '../src/spec.js';
import { RUNS } from './helpers/propertyConfig.js';

const keys = Object.keys(detroitSpec.classMap);
const TRIM = new Set([' ', '\t', '\r', '\n']);

function trimmedLikeClassifier(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && TRIM.has(s[a] as string)) a++;
  while (b > a && TRIM.has(s[b - 1] as string)) b--;
  return s.slice(a, b);
}

function isListedKey(value: unknown): boolean {
  return typeof value === 'string' && keys.includes(trimmedLikeClassifier(value));
}

function alterCase(key: string, mask: boolean[]): string {
  return [...key]
    .map((ch, i) => (mask[i % mask.length] ? ch.toUpperCase() : ch.toLowerCase()))
    .join('');
}

const namedMalformed = ['Err:508', '#REF!', 'un?known', 'COPPER/LEAD'];

const unlistedInput: fc.Arbitrary<unknown> = fc.oneof(
  fc.string(),
  fc.string({ unit: 'binary' }),
  fc.stringMatching(/^[ \t\r\n]*$/),
  fc.array(fc.string(), { minLength: 1, maxLength: 3 }).map((parts) => parts.join('\n')),
  fc
    .tuple(fc.constantFrom(...keys), fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }))
    .map(([k, mask]) => alterCase(k, mask)),
  fc.constantFrom(...keys).map((k) => `${k} LEAD`),
  fc.constantFrom(...namedMalformed),
  fc.constantFrom('constructor', '__proto__', 'toString', 'hasOwnProperty'),
  fc.constantFrom(null, undefined),
  fc.anything(),
).filter((v) => !isListedKey(v));

describe('Property 1: classifier returns unknown for anything that is not a listed key', () => {
  it('returns unknown for every unlisted input', () => {
    // Feature: core-slice, Property 1: Classifier returns unknown for anything that is not a listed key
    // **Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.8, 3.9, 3.11**
    fc.assert(
      fc.property(unlistedInput, (value) => {
        expect(classify(value, detroitSpec)).toBe('unknown');
      }),
      { numRuns: RUNS },
    );
  });

  it('always returns one of the four classes, for any input', () => {
    // **Validates: Requirements 3.10**
    fc.assert(
      fc.property(fc.oneof(unlistedInput, fc.constantFrom(...keys), fc.anything()), (value) => {
        expect(SEVERITY_ORDER).toContain(classify(value, detroitSpec));
      }),
      { numRuns: RUNS },
    );
  });

  it('returns unknown for every input when the classMap is empty', () => {
    // **Validates: Requirements 3.7**
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.constantFrom(...keys)), (value) => {
        expect(classify(value, { classMap: {} })).toBe('unknown');
      }),
      { numRuns: RUNS },
    );
  });
});

describe('Property 2: whitespace around a listed key does not change its class', () => {
  it('classifies a padded key as the key itself', () => {
    // Feature: core-slice, Property 2: Whitespace around a listed key does not change its class
    // **Validates: Requirements 3.1, 3.2, 3.12, 15.8**
    const pad = fc.stringMatching(/^[ \t\r\n]*$/);
    fc.assert(
      fc.property(fc.constantFrom(...keys), pad, pad, (key, prefix, suffix) => {
        expect(classify(prefix + key + suffix, detroitSpec)).toBe(classify(key, detroitSpec));
        expect(classify(prefix + key + suffix, detroitSpec)).toBe(detroitSpec.classMap[key]);
      }),
      { numRuns: RUNS },
    );
  });
});
