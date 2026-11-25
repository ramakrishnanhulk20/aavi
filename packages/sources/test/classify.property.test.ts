// Does not cover which class a record gets (overall.property.test.ts), lookup or census behaviour.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classify, classifyRecord, engineKeyFor, SEVERITY_ORDER } from '../src/classify.js';
import type { Class } from '../src/types.js';
import { detroitSpec } from '../src/specs.js';
import { feedRow, sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const bareMap: Readonly<Record<string, Class>> = detroitSpec.wholeLine?.classMap ?? {};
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
      { numRuns: RUNS_HEAVY },
    );
  });

  it('always returns one of the four classes, for any input', () => {
    // **Validates: Requirements 3.10**
    fc.assert(
      fc.property(fc.oneof(unlistedInput, fc.constantFrom(...keys), fc.anything()), (value) => {
        expect(SEVERITY_ORDER).toContain(classify(value, bareMap));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('returns unknown for every input when the classMap is empty', () => {
    // **Validates: Requirements 3.7**
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.constantFrom(...keys)), (value) => {
        expect(classify(value, {})).toBe('unknown');
      }),
      { numRuns: RUNS_HEAVY },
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
      { numRuns: RUNS_HEAVY },
    );
  });
});

function sideMap(name: 'utilitySide' | 'homeSide'): Readonly<Record<string, Class>> {
  const part = detroitSpec[name]?.raiseOnly?.[0];
  if (!part) throw new Error(`Detroit spec has no ${name} part`);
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

describe('Property 10: the classified record has one shape and keeps the city words', () => {
  const specAndRow = sourceSpec.chain((spec) =>
    feedRow(spec).map((row) => ({ spec, row })),
  );

  it('returns five fields, raw values untouched, parts in spec order, and leaves inputs alone', () => {
    // Feature: source-shapes, Property 10: The classified record has one shape and keeps the city's words
    // **Validates: Requirements 3.9, 3.10, 4.1, 4.2, 4.3, 4.4, 4.5, 4.9, 4.10, 4.11, 12.13**
    fc.assert(
      fc.property(specAndRow, ({ spec, row }) => {
        const rowBefore = structuredClone(row);
        const specBefore = structuredClone(spec);
        const result = classifyRecord(row, spec);

        expect(Object.keys(result).sort()).toEqual(['base', 'homeSide', 'overall', 'utilitySide', 'wholeLine']);

        const rawOf = (field: string): unknown => (Object.hasOwn(row, field) ? row[field] : null);

        if (spec.wholeLine) {
          expect(result.wholeLine).toEqual({
            field: spec.wholeLine.field,
            role: 'official',
            raw: rawOf(spec.wholeLine.field),
            class: classify(rawOf(spec.wholeLine.field), spec.wholeLine.classMap),
          });
        } else {
          expect(result.wholeLine).toBe('not-published');
        }

        for (const name of ['utilitySide', 'homeSide'] as const) {
          const side = spec[name];
          const got = result[name];
          const declared = [
            ...(side?.official ? [{ part: side.official, role: 'official' as const }] : []),
            ...(side?.raiseOnly ?? []).map((part) => ({ part, role: 'raise-only' as const })),
          ];
          if (declared.length === 0) {
            expect(got).toBe('not-published');
            continue;
          }
          if (got === 'not-published') throw new Error('a declared side was reported as not published');
          expect(got.parts).toEqual(
            declared.map(({ part, role }) => ({
              field: part.field,
              role,
              raw: rawOf(part.field),
              class: classify(rawOf(part.field), part.classMap),
            })),
          );
          if (side?.official) expect(got.parts[0]?.role).toBe('official');
        }

        expect(classifyRecord(row, spec)).toEqual(result);
        expect(row).toEqual(rowBefore);
        expect(spec).toEqual(specBefore);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('throws the same error text for any row that is not a plain object', () => {
    // **Validates: Requirements 4.10, 4.11**
    const notRow: fc.Arbitrary<unknown> = fc.oneof(
      fc.string(),
      fc.double(),
      fc.boolean(),
      fc.constantFrom(null, undefined),
      fc.array(fc.anything(), { maxLength: 4 }),
    );
    fc.assert(
      fc.property(sourceSpec, notRow, (spec, row) => {
        let message = '';
        try {
          classifyRecord(row, spec);
        } catch (error) {
          message = (error as Error).message;
        }
        expect(message).not.toBe('');
        expect(message).toBe('classifyRecord needs a row object');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('Property 11: engineKeyFor agrees with the reader', () => {
  function mapWith(key: string): Record<string, Class> {
    const map: Record<string, Class> = {};
    // defineProperty makes "__proto__" an own key instead of setting the prototype.
    Object.defineProperty(map, key, { value: 'lead', enumerable: true, configurable: true, writable: true });
    return map;
  }

  const names = ['constructor', '__proto__', 'toString', 'hasOwnProperty', ...keys];
  const trimPad = fc.stringMatching(/^[ \t\r\n]{0,5}$/);
  const oddSpace = fc.constantFrom('\u00a0', '\u2003', '\ufeff', '\u000b', '\u3000');
  const inputs: fc.Arbitrary<unknown> = fc.oneof(
    fc.string(),
    fc.string({ unit: 'binary' }),
    trimPad,
    fc.constantFrom('', ' ', '\u00a0', '-0', '0', 'constructor', '__proto__', 'Err:508', '#REF!'),
    fc.tuple(trimPad, fc.constantFrom(...names), trimPad).map(([a, k, b]) => a + k + b),
    fc
      .tuple(fc.constantFrom(...keys), fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }))
      .map(([k, mask]) => alterCase(k, mask)),
    fc.tuple(fc.constantFrom(...keys), fc.constantFrom(...keys)).map(([a, b]) => `${a} ${b}`),
    fc.tuple(oddSpace, fc.constantFrom(...names), oddSpace).map(([a, k, b]) => a + k + b),
    fc.tuple(fc.constantFrom(...names), oddSpace, fc.constantFrom(...names)).map(([a, s, b]) => a + s + b),
    fc.constantFrom(-0, 0, 1, -1, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 2 ** 53, 1.5, NaN, Infinity),
    fc.integer(),
    fc.maxSafeInteger(),
    fc.double(),
    fc.constantFrom(null, undefined, true, 10n),
    fc.anything(),
  );

  it('returns null exactly when the reader reads unknown without a lookup', () => {
    // Feature: city-gate, Property 11: engineKeyFor agrees with the reader
    // **Validates: Requirements 4.4, 15.15**
    fc.assert(
      fc.property(inputs, (raw) => {
        const key = engineKeyFor(raw);
        const candidate = typeof raw === 'string' ? trimmedLikeClassifier(raw) : typeof raw === 'number'
            ? String(raw)
            : '';
        // The map lists the candidate, so only engineKeyFor can make the reader answer unknown.
        const readsListed = classify(raw, mapWith(candidate)) === 'lead';
        expect(key !== null).toBe(readsListed);
        expect(classify(raw, {})).toBe('unknown');
        if (key === null) return;
        if (typeof raw === 'string') {
          expect(key).toBe(trimmedLikeClassifier(raw));
          expect(key).not.toBe('');
        } else {
          expect(typeof raw).toBe('number');
          expect(Number.isSafeInteger(raw)).toBe(true);
          expect(Object.is(raw, -0)).toBe(false);
          expect(key).toBe(String(raw));
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives the expected key for the named edge values', () => {
    // **Validates: Requirements 4.4, 15.15**
    expect(engineKeyFor(-0)).toBeNull();
    expect(engineKeyFor(0)).toBe('0');
    expect(engineKeyFor('-0')).toBe('-0');
    expect(engineKeyFor('constructor')).toBe('constructor');
    expect(engineKeyFor(' __proto__\n')).toBe('__proto__');
    expect(engineKeyFor('\u00a0')).toBe('\u00a0');
    expect(engineKeyFor('a b')).toBe('a b');
    expect(engineKeyFor(' \t\r\n')).toBeNull();
    expect(engineKeyFor(2 ** 53)).toBeNull();
    expect(classify('__proto__', mapWith('__proto__'))).toBe('lead');
    expect(classify('constructor', mapWith('constructor'))).toBe('lead');
  });
});
