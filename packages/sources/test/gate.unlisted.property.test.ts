// Covers the unlisted mark that scanValues puts on a value line, for every registered city and part.
// It does not cover the class on the line, counts, unused keys, blank marks of non-strings or the printed report.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { scanValues, type ValueLine } from '../scripts/gate.js';
import { declaredParts } from '../src/parts.js';
import { specs } from '../src/specs.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const NBSP = '\u00a0';
const ASCII_PAD = fc.constantFrom('', ' ', '\t', '\r\n', '  ');

const cases = [...specs.entries()].flatMap(([city, spec]) => {
  const seen = new Set<string>();
  return declaredParts(spec).flatMap((declared) => {
    if (seen.has(declared.part.field)) return [];
    seen.add(declared.part.field);
    return [{ city, spec, part: declared.part }];
  });
});

function markFor(
  testCase: (typeof cases)[number],
  raw: unknown,
): ValueLine['mark'] | 'missing-line' {
  const out = scanValues([{ values: { [testCase.part.field]: raw }, n: 1 }], testCase.spec);
  if (typeof out === 'string') throw new Error(`scan refused: ${out}`);
  const line = out.values.find((v) => v.field === testCase.part.field);
  return line === undefined ? 'missing-line' : line.mark;
}

// Independent of engineKeyFor: strip the four ASCII trim characters, nothing else.
function expectedMark(testCase: (typeof cases)[number], raw: unknown): ValueLine['mark'] {
  let key: string;
  if (typeof raw === 'string') key = raw.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  else if (typeof raw === 'number' && Number.isSafeInteger(raw) && !Object.is(raw, -0)) key = String(raw);
  else return raw === null ? 'blank' : undefined;
  if (key === '') return 'blank';
  return Object.hasOwn(testCase.part.classMap, key) ? undefined : 'unlisted';
}

const flipCase = (text: string, mask: boolean[]): string =>
  [...text].map((ch, i) => (mask[i % Math.max(mask.length, 1)] ? ch.toUpperCase() : ch.toLowerCase())).join('');

const caseOf = fc.constantFrom(...cases);

// Mixes listed keys, their near misses, and arbitrary text.
function rawFor(testCase: (typeof cases)[number]): fc.Arbitrary<unknown> {
  const listed = Object.keys(testCase.part.classMap);
  const base = listed.length > 0 ? fc.constantFrom(...listed) : fc.string({ maxLength: 8 });
  return fc.oneof(
    { weight: 3, arbitrary: base },
    { weight: 2, arbitrary: fc.tuple(ASCII_PAD, base, ASCII_PAD).map(([a, k, b]) => a + k + b) },
    { weight: 2, arbitrary: fc.tuple(base, fc.array(fc.boolean(), { minLength: 1, maxLength: 6 })).map(([k, m]) => flipCase(k, m)) },
    { weight: 2, arbitrary: fc.tuple(base, fc.nat(40)).map(([k, at]) => k.slice(0, at % (k.length + 1)) + ' ' + k.slice(at % (k.length + 1))) },
    { weight: 2, arbitrary: fc.tuple(base, fc.constantFrom('start', 'end', 'both', 'inner')).map(([k, where]) => {
      if (where === 'start') return NBSP + k;
      if (where === 'end') return k + NBSP;
      if (where === 'both') return NBSP + k + NBSP;
      const at = Math.floor(k.length / 2);
      return k.slice(0, at) + NBSP + k.slice(at);
    }) },
    { weight: 2, arbitrary: fc.string({ unit: 'binary', maxLength: 12 }) },
    { weight: 1, arbitrary: ASCII_PAD },
    { weight: 1, arbitrary: fc.constantFrom('constructor', '__proto__', 'toString', 'hasOwnProperty') },
    { weight: 1, arbitrary: fc.integer({ min: -1000, max: 1000 }) },
    // Group values that are not strings, safe integers or null are refused earlier as bad-json, so they never reach a mark.
    { weight: 1, arbitrary: fc.constant(null) },
  );
}

describe('Property 2: unlisted marks exactly the non-blank, non-own-key values', () => {
  it('marks a value unlisted exactly when its key is non-blank and not an own key of the class map', () => {
    // Validates: Requirements 4.5, 4.7, 15.3
    expect(cases.length).toBeGreaterThan(0);
    fc.assert(
      fc.property(
        caseOf.chain((c) => rawFor(c).map((raw) => ({ c, raw }))),
        ({ c, raw }) => {
          expect(markFor(c, raw)).toBe(expectedMark(c, raw));
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('never marks a listed key unlisted, and treats non-breaking space variants as unlisted', () => {
    // Validates: Requirements 4.5, 15.3
    fc.assert(
      fc.property(caseOf, fc.nat(), ASCII_PAD, ASCII_PAD, (c, pick, before, after) => {
        const listed = Object.keys(c.part.classMap);
        fc.pre(listed.length > 0);
        const key = listed[pick % listed.length] as string;
        expect(markFor(c, before + key + after)).toBeUndefined();
        expect(markFor(c, NBSP + key)).toBe('unlisted');
        expect(markFor(c, key + NBSP)).toBe('unlisted');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
