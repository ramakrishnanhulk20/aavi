// Does not cover record-level classes, lookup or census behaviour.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classify, SEVERITY_ORDER } from '../src/classify.js';
import type { Class } from '../src/types.js';
import { detroitSpec } from '../src/spec.js';
import { RUNS, RUNS_HEAVY } from './helpers/propertyConfig.js';

const bareMap = detroitSpec.wholeLine.classMap;
const keys = Object.keys(bareMap);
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
        expect(classify(value, bareMap)).toBe('unknown');
      }),
      { numRuns: RUNS },
    );
  });

  it('always returns one of the four classes, for any input', () => {
    // **Validates: Requirements 3.10**
    fc.assert(
      fc.property(fc.oneof(unlistedInput, fc.constantFrom(...keys), fc.anything()), (value) => {
        expect(SEVERITY_ORDER).toContain(classify(value, bareMap));
      }),
      { numRuns: RUNS },
    );
  });

  it('returns unknown for every input when the classMap is empty', () => {
    // **Validates: Requirements 3.7**
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.constantFrom(...keys)), (value) => {
        expect(classify(value, {})).toBe('unknown');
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
        expect(classify(prefix + key + suffix, bareMap)).toBe(classify(key, bareMap));
        expect(classify(prefix + key + suffix, bareMap)).toBe(bareMap[key]);
      }),
      { numRuns: RUNS },
    );
  });
});

function sideMap(name: 'utilitySide' | 'homeSide'): Readonly<Record<string, Class>> {
  const part = detroitSpec[name];
  if (!part) throw new Error(`Detroit spec has no ${name}`);
  return part.classMap;
}

const maps: ReadonlyArray<readonly [string, Readonly<Record<string, Class>>]> = [
  ['whole line', bareMap],
  ['utility side', sideMap('utilitySide')],
  ['home side', sideMap('homeSide')],
];

const protoNames = ['constructor', '__proto__', 'toString', 'hasOwnProperty'];
const whitespace = fc.stringMatching(/^[ \t\r\n]{0,200}$/);

function outsideMap(map: Readonly<Record<string, Class>>): fc.Arbitrary<string> {
  const mapKeys = Object.keys(map);
  const everyKey = [...new Set(maps.flatMap(([, m]) => Object.keys(m)))];
  const pad = fc.stringMatching(/^[ \t\r\n]{0,5}$/);
  return fc
    .oneof(
      fc.string({ minLength: 0, maxLength: 200 }),
      fc.string({ unit: 'binary', minLength: 0, maxLength: 200 }),
      whitespace,
      fc.constantFrom(...protoNames),
      fc.tuple(pad, fc.constantFrom(...protoNames), pad).map(([a, k, b]) => a + k + b),
      fc.tuple(pad, fc.constantFrom(...everyKey), pad).map(([a, k, b]) => a + k + b),
      fc.constantFrom(...mapKeys).map((k) => `${k}x`),
    )
    .filter((s) => s.length <= 200 && !Object.hasOwn(map, trimmedLikeClassifier(s)));
}

describe('Property 4: text outside the map classifies as unknown', () => {
  for (const [label, map] of maps) {
    it(`returns unknown for text that is not an own key of the ${label} map`, () => {
      // Feature: classifier, Property 4: Text outside the map classifies as unknown
      // **Validates: Requirements 2.5, 2.6, 3.5, 3.7, 11.3**
      fc.assert(
        fc.property(outsideMap(map), (value) => {
          expect(classify(value, map)).toBe('unknown');
        }),
        { numRuns: RUNS_HEAVY },
      );
    });
  }

  it('returns unknown for prototype-only names, bare and padded, on every map', () => {
    // **Validates: Requirements 3.5, 3.7**
    fc.assert(
      fc.property(fc.constantFrom(...protoNames), fc.stringMatching(/^[ \t\r\n]{0,5}$/), (name, pad) => {
        for (const [, map] of maps) {
          expect(classify(pad + name + pad, map)).toBe('unknown');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('Property 5: a poisoned non-lead value is unknown', () => {
  for (const [label, map] of maps) {
    const mapKeys = Object.keys(map);
    const nonLeadKeys = mapKeys.filter((k) => map[k] === 'non-lead');
    if (nonLeadKeys.length === 0) continue;

    it(`returns unknown when LEAD or another key is joined to a non-lead key of the ${label} map`, () => {
      // Feature: classifier, Property 5: A poisoned non-lead value is unknown
      // **Validates: Requirements 3.6, 11.4**
      const separator = fc.constantFrom('', ' ');
      fc.assert(
        fc.property(
          fc.constantFrom(...nonLeadKeys),
          fc.constantFrom(...mapKeys),
          fc.constantFrom('/', ','),
          separator,
          separator,
          (key, other, joiner, gapBefore, gapAfter) => {
            expect(classify(`LEAD${gapBefore}${key}`, map)).toBe('unknown');
            expect(classify(`${key}${gapAfter}LEAD`, map)).toBe('unknown');
            expect(classify(`${key}${gapBefore}${joiner}${gapAfter}${other}`, map)).toBe('unknown');
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    });
  }
});

describe('Property 6: malformed inputs are unknown and never throw', () => {
  const nonStrings: fc.Arbitrary<unknown> = fc.oneof(
    fc.double(),
    fc.integer(),
    fc.bigInt(),
    fc.boolean(),
    fc.constantFrom(null, undefined),
    fc.array(fc.anything(), { maxLength: 4 }),
    fc.object(),
    fc.string().map((s) => Symbol(s)),
    fc.string().map((s) => new String(s)),
    fc.constant(() => 'lead'),
  );
  const malformedText = fc.oneof(
    whitespace,
    fc.constantFrom('', 'Err:508', '#REF!', 'un?known', 'NA'),
  );
  const malformed: fc.Arbitrary<unknown> = fc.oneof(nonStrings, malformedText);

  it('returns unknown for every malformed value against each Detroit map', () => {
    // **Validates: Requirements 3.3, 3.4, 3.8, 3.9**
    fc.assert(
      fc.property(malformed, (value) => {
        for (const [, map] of maps) {
          expect(() => classify(value, map)).not.toThrow();
          expect(classify(value, map)).toBe('unknown');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns unknown for a bad map argument, for any value', () => {
    // **Validates: Requirements 3.3, 3.8, 11.5**
    const badMap: fc.Arbitrary<unknown> = fc.oneof(
      fc.constantFrom(null, undefined),
      fc.string(),
      fc.double(),
      fc.boolean(),
      fc.array(fc.string(), { maxLength: 4 }),
      fc.constantFrom(...keys).map((k) => [k]),
    );
    const value: fc.Arbitrary<unknown> = fc.oneof(fc.constantFrom(...keys), malformed, fc.anything());
    fc.assert(
      fc.property(value, badMap, (v, m) => {
        expect(() => classify(v, m)).not.toThrow();
        expect(classify(v, m)).toBe('unknown');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns unknown when the map entry holds a value that is not a Class', () => {
    // **Validates: Requirements 3.9, 11.5**
    const badEntry: fc.Arbitrary<unknown> = fc.oneof(
      fc.constantFrom(null, undefined, '', 'safe', 'Lead', 'non-lead ', 'constructor'),
      fc.double(),
      fc.boolean(),
      fc.array(fc.anything(), { maxLength: 3 }),
      fc.object(),
      fc.string().filter((s) => !SEVERITY_ORDER.includes(s as Class)),
    );
    fc.assert(
      fc.property(fc.constantFrom(...keys), badEntry, (key, entry) => {
        const poisoned = { ...bareMap, [key]: entry };
        expect(() => classify(key, poisoned)).not.toThrow();
        expect(classify(key, poisoned)).toBe('unknown');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('Property 7: trimming removes only the four listed characters', () => {
  const trimChar = fc.constantFrom(' ', '\t', '\r', '\n');
  const trimPad = fc.array(trimChar, { maxLength: 20 }).map((chars) => chars.join(''));
  const otherSpace = fc.constantFrom(
    '\u00a0',
    '\u2003',
    '\u000b',
    '\u000c',
    '\ufeff',
    '\u2028',
    '\u3000',
    '\u1680',
    '\u2009',
  );
  const mixedPad = fc
    .array(fc.oneof(trimChar, otherSpace), { maxLength: 20 })
    .map((chars) => chars.join(''));

  for (const [label, map] of maps) {
    const mapKeys = Object.keys(map);

    it(`ignores padding of space, tab, CR and LF around any key of the ${label} map`, () => {
      // Feature: classifier, Property 7: Trimming removes only the four listed characters
      // **Validates: Requirements 3.2, 3.6**
      fc.assert(
        fc.property(fc.constantFrom(...mapKeys), trimPad, trimPad, (key, before, after) => {
          expect(classify(before + key + after, map)).toBe(classify(key, map));
        }),
        { numRuns: RUNS_HEAVY },
      );
    });

    it(`returns unknown when padding of the ${label} map includes any other whitespace character`, () => {
      // **Validates: Requirements 3.2, 3.6**
      fc.assert(
        fc.property(
          fc.constantFrom(...mapKeys),
          mixedPad,
          otherSpace,
          mixedPad,
          mixedPad,
          fc.boolean(),
          (key, a, odd, b, other, onLeft) => {
            const padded = a + odd + b;
            const value = onLeft ? padded + key + other : other + key + padded;
            expect(classify(value, map)).toBe('unknown');
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    });
  }
});
