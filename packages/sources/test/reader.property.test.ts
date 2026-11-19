// Does not cover the raise rule, record-level classes or spec validation.
// It reads values through the public classify wrapper, which calls readValue.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classify } from '../src/classify.js';
import type { Class } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const CLASSES: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];
const KEY_POOL = ['1', '2', '3', 'PB', 'Lead', 'Copper', 'constructor', 'toString', 'Non Lead', '-1', '0'];
const PAD = [' ', '\t', '\r', '\n'];
const NOT_PAD = ['\u00a0', '\ufeff', '\u2003', '\v', '\f'];

const classMapArb = fc
  .uniqueArray(fc.constantFrom(...KEY_POOL), { maxLength: KEY_POOL.length })
  .chain((keys) =>
    fc
      .array(fc.constantFrom(...CLASSES), { minLength: keys.length, maxLength: keys.length })
      .map((values) => Object.fromEntries(keys.map((k, i) => [k, values[i] as Class]))),
  );

const padArb = fc.array(fc.constantFrom(...PAD), { maxLength: 3 }).map((a) => a.join(''));
const oddPadArb = fc.constantFrom(...NOT_PAD);

const rawArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(...KEY_POOL),
  fc.tuple(padArb, fc.constantFrom(...KEY_POOL), padArb).map(([a, k, b]) => a + k + b),
  fc.tuple(oddPadArb, fc.constantFrom(...KEY_POOL)).map(([a, k]) => a + k),
  fc.constantFrom(...KEY_POOL).map((k) => k.toLowerCase()),
  fc.constantFrom(...KEY_POOL).map((k) => k.toUpperCase()),
  fc.string({ maxLength: 8 }),
  padArb,
  fc.integer({ min: -5, max: 5 }),
  fc.maxSafeInteger(),
  fc.double({ noDefaultInfinity: false }),
  fc.constantFrom(true, false, null, undefined, 10n, Symbol('x'), () => 1, {}, [], ['2'], { a: 1 }),
);

const PAD_SET = new Set(PAD);

// Independent of the production code: written from the requirement text.
function expected(raw: unknown, map: Record<string, Class>): Class {
  let key: string;
  if (typeof raw === 'string') {
    const chars = [...raw];
    while (chars.length > 0 && PAD_SET.has(chars[0] as string)) chars.shift();
    while (chars.length > 0 && PAD_SET.has(chars[chars.length - 1] as string)) chars.pop();
    key = chars.join('');
  } else if (typeof raw === 'number' && Number.isSafeInteger(raw) && !Object.is(raw, -0)) {
    key = String(raw);
  } else {
    return 'unknown';
  }
  if (key === '') return 'unknown';
  return Object.prototype.hasOwnProperty.call(map, key) ? (map[key] as Class) : 'unknown';
}

describe('reading a value as a whole value', () => {
  it('Feature: source-shapes, Property 7: A value reads a class only as a whole value', () => {
    fc.assert(
      fc.property(classMapArb, rawArb, (map, raw) => {
        expect(classify(raw, map)).toBe(expected(raw, map));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives unknown for values that are not whole numbers or strings', () => {
    const map = { '2': 'lead' };
    for (const raw of [2.5, NaN, Infinity, -Infinity, -0, true, false, null, undefined, '2.0', 2n, [2], { a: 2 }]) {
      expect(classify(raw, map)).toBe('unknown');
    }
  });

  it('reads whole numbers by decimal text and trims only space, tab, CR and LF', () => {
    const map = { '2': 'lead', '0': 'non-lead' };
    expect(classify(2, map)).toBe('lead');
    expect(classify(0, map)).toBe('non-lead');
    expect(classify(' \t2\r\n', map)).toBe('lead');
    expect(classify('\u00a02', map)).toBe('unknown');
    expect(classify('   ', map)).toBe('unknown');
  });

  it('matches case-sensitively and never by part of a value', () => {
    const map = { Lead: 'lead' };
    expect(classify('Lead', map)).toBe('lead');
    expect(classify('lead', map)).toBe('unknown');
    expect(classify('Lead pipe', map)).toBe('unknown');
    expect(classify('Not Lead', map)).toBe('unknown');
  });

  it('resolves constructor and __proto__ only as own keys', () => {
    const plain = { '2': 'lead' };
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(classify(name, plain)).toBe('unknown');
    }
    const own = JSON.parse('{"constructor":"lead","__proto__":"non-lead"}') as Record<string, Class>;
    expect(classify('constructor', own)).toBe('lead');
    expect(classify('__proto__', own)).toBe('non-lead');
  });
});

const NON_LEAD_KEYS = ['Copper', 'Non Lead', 'Plastic', 'PVC', 'Brass', '0'];
const MALFORMED = ['Err:508', '#REF!', 'un?known', 'unknown\n', 'Copper\n', '', ' '];

const nonLeadMapArb = fc
  .tuple(
    fc.uniqueArray(fc.constantFrom(...NON_LEAD_KEYS), { minLength: 1, maxLength: NON_LEAD_KEYS.length }),
    fc.uniqueArray(fc.constantFrom('1', '2', 'Lead', 'PB', 'Unknown'), { maxLength: 5 }),
  )
  .map(([nonLead, others]) => {
    const map: Record<string, Class> = {};
    for (const k of nonLead) map[k] = 'non-lead';
    for (const k of others) map[k] = 'lead';
    return map;
  });

describe('non-lead only from a listed value', () => {
  it('Feature: source-shapes, Property 8: Non-lead only from a listed value', () => {
    fc.assert(
      fc.property(
        nonLeadMapArb,
        fc.string({ maxLength: 12 }),
        fc.constantFrom(...MALFORMED),
        fc.nat(),
        (map, text, malformed, cut) => {
          const trimmed = (s: string) => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
          const listedNonLead = (s: string) => {
            const key = trimmed(s);
            return Object.prototype.hasOwnProperty.call(map, key) && map[key] === 'non-lead';
          };
          const nonLeadKeys = Object.keys(map).filter((k) => map[k] === 'non-lead');

          for (const s of [text, malformed]) {
            expect(classify(s, map) === 'non-lead').toBe(listedNonLead(s));
          }
          for (const k of nonLeadKeys) {
            expect(classify(k, map)).toBe('non-lead');
            const at = k.length > 1 ? 1 + (cut % (k.length - 1)) : 0;
            const mutated = ['LEAD' + k, k + 'LEAD', k.slice(0, at) + 'LEAD' + k.slice(at)];
            for (const m of mutated) {
              expect(classify(m, map) === 'non-lead').toBe(listedNonLead(m));
              expect(classify(m, map)).not.toBe('non-lead');
            }
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives unknown for the live malformed values and a value ending in a newline', () => {
    const map = { Copper: 'non-lead', Unknown: 'unknown' };
    for (const raw of ['Err:508', '#REF!', 'un?known', 'Unknownx', 'Coppers']) {
      expect(classify(raw, map)).toBe('unknown');
    }
    expect(classify('Copper\n', map)).toBe('non-lead');
    expect(classify('Copper\u00a0', map)).toBe('unknown');
  });
});

const BAD_VALUES: readonly unknown[] = ['Lead', 'LEAD', '', 'ok', 1, 0, null, undefined, true, {}, [], ['lead']];
const NOT_PLAIN_MAPS: readonly unknown[] = [null, undefined, 'lead', 7, true, [], ['lead'], () => 1, Symbol('m')];

const anyRawArb: fc.Arbitrary<unknown> = fc.oneof(
  rawArb,
  fc.constantFrom('2', 'PB', 'Copper', '  2 ', 'lead'),
  fc.anything(),
);

describe('reading fails closed', () => {
  // Validates: Requirements 2.7, 2.8, 2.10
  it('Feature: source-shapes, Property 9: Reading fails closed', () => {
    fc.assert(
      fc.property(
        classMapArb,
        anyRawArb,
        fc.constantFrom(...BAD_VALUES),
        fc.constantFrom(...NOT_PLAIN_MAPS),
        (map, raw, badValue, notPlain) => {
          // A good map gives one of the four classes.
          expect(CLASSES).toContain(classify(raw, map));

          // One bad value poisons the map, even for a key that maps to a valid class.
          const poisoned: Record<string, unknown> = { ...map, '__bad__': badValue };
          expect(classify(raw, poisoned)).toBe('unknown');
          for (const key of Object.keys(map)) {
            expect(classify(key, poisoned)).toBe('unknown');
          }

          // A map that is not a plain object reads unknown for every input.
          expect(classify(raw, notPlain)).toBe('unknown');

          // A throwing getter on the map reads unknown and does not throw.
          const throwing: Record<string, unknown> = { ...map };
          Object.defineProperty(throwing, 'boom', {
            enumerable: true,
            get() {
              throw new Error('getter');
            },
          });
          expect(classify(raw, throwing)).toBe('unknown');
          for (const key of Object.keys(map)) {
            expect(classify(key, throwing)).toBe('unknown');
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('leaves the raw value and the class map unchanged', () => {
    fc.assert(
      fc.property(classMapArb, fc.constantFrom(...KEY_POOL), (map, key) => {
        const frozenMap = Object.freeze({ ...map });
        const before = JSON.stringify(frozenMap);
        const raw = [' ' + key + ' '];
        const rawBefore = JSON.stringify(raw);
        classify(raw, frozenMap);
        classify(raw[0], frozenMap);
        expect(JSON.stringify(frozenMap)).toBe(before);
        expect(JSON.stringify(raw)).toBe(rawBefore);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives unknown for a throwing raw value and a throwing proxy map', () => {
    const map = { '2': 'lead' };
    const hostile = { toString: () => { throw new Error('x'); } };
    expect(classify(hostile, map)).toBe('unknown');
    const proxy = new Proxy(map, {
      ownKeys() {
        throw new Error('trap');
      },
    });
    expect(classify('2', proxy)).toBe('unknown');
  });

  it('gives unknown for a map with one bad value even when the key is listed', () => {
    expect(classify('2', { '2': 'lead', '3': 'Lead' })).toBe('unknown');
    expect(classify('3', { '2': 'lead', '3': 'Lead' })).toBe('unknown');
  });
});
