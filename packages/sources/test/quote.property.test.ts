// This file does not cover where-clause building or the refusal of disallowed text.
// Those are tested in where.property.test.ts and in the refusal property below.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { quoteLiteral, quoteRowId } from '../src/quote.js';
import { asciiUpper } from '../src/address.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .-/'";

// Biased towards apostrophes and hyphens so doubled quotes and `--` come up often.
const allowedChar = fc.oneof(
  { weight: 4, arbitrary: fc.constant("'") },
  { weight: 4, arbitrary: fc.constant('-') },
  { weight: 6, arbitrary: fc.constantFrom(...ALPHABET.split('')) },
);
const allowedText = fc.array(allowedChar, { maxLength: 60 }).map((cs) => cs.join(''));

// Reads a literal back with the rule that '' means one quote. Returns null when a
// lone quote appears inside the wrapping pair.
function readBack(literal: string): string | null {
  if (literal.length < 2 || !literal.startsWith("'") || !literal.endsWith("'")) return null;
  const inner = literal.slice(1, -1);
  let out = '';
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === "'") {
      if (inner[i + 1] !== "'") return null;
      out += "'";
      i++;
    } else {
      out += inner[i];
    }
  }
  return out;
}

describe('quoteLiteral', () => {
  // Feature: core-slice, Property 5: Quoting accepted text produces a balanced, faithful literal
  // **Validates: Requirements 5.2, 5.5, 5.7, 15.4**
  it('Property 5: accepted text gives a balanced literal that reads back to the input', () => {
    fc.assert(
      fc.property(allowedText, (text) => {
        const literal = quoteLiteral(text);
        expect(literal).not.toBeNull();
        expect(readBack(literal as string)).toBe(text);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

const ALLOWED_CHAR = /^[A-Za-z0-9 '.\-/]$/;
const SPECIAL = ['%', '_', '[', ']', '^', '\\', '\n', '\r', '\t', '\0', '\u007f', '\u2018', '\u2019', '\u201c', '\u201d', '\u0131', '\u017f', '"', ';', '(', ')'];

const forbiddenChar = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...SPECIAL) },
  {
    weight: 3,
    arbitrary: fc
      .string({ unit: 'binary', minLength: 1, maxLength: 1 })
      .filter((c) => !ALLOWED_CHAR.test(c)),
  },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme', minLength: 1, maxLength: 1 }).filter((c) => !ALLOWED_CHAR.test(c)) },
);

// A text with at least one forbidden character at a random position, plus the
// named hostile forms: a trailing newline and an injection attempt.
const refusedText = fc.oneof(
  fc.tuple(allowedText, forbiddenChar, allowedText).map(([a, c, b]) => a + c + b),
  allowedText.map((a) => a + '\n'),
  allowedText.map((a) => a + "' OR 1=1"),
  fc.array(fc.oneof(allowedChar, forbiddenChar), { minLength: 1, maxLength: 60 })
    .map((cs) => cs.join(''))
    .filter((s) => [...s].some((c) => !ALLOWED_CHAR.test(c))),
);

describe('quoteLiteral refusal', () => {
  // Feature: core-slice, Property 7: Quoting refuses any text with a character outside the allowed set
  // **Validates: Requirements 5.3, 15.5, 15.9**
  it('Property 7: any text with a forbidden character is refused, also after asciiUpper', () => {
    fc.assert(
      fc.property(refusedText, (text) => {
        expect(quoteLiteral(text)).toBeNull();
        expect(quoteLiteral(asciiUpper(text))).toBeNull();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('quoteRowId properties', () => {
  const PATTERN = /^row-[a-z0-9]{4}(?:[-._~][a-z0-9]{4}){2}$/;
  const group = fc.stringMatching(/^[a-z0-9]{4}$/);
  const separator = fc.constantFrom('.', '_', '-', '~');
  const shaped = fc.tuple(group, separator, group, separator, group).map(([a, s, b, t, c]) => `row-${a}${s}${b}${t}${c}`);
  const anyText = fc.oneof(
    fc.string({ maxLength: 30 }),
    fc.string({ unit: fc.constantFrom(...'row-ab12.cd_%\' AB\n'.split('')), maxLength: 24 }),
    shaped,
    shaped.chain((id) => fc.nat({ max: id.length - 1 }).map((i) => id.slice(0, i) + id.slice(i + 1))),
    shaped.map((id) => id + 'x'),
  );

  // Feature: socrata-nys, Property 13e: a row id is quoted only when it has the live shape
  // **Validates: Requirements 5.1, 7.4**
  it('accepts exactly the pattern, and the result is the id in single quotes and nothing else', () => {
    fc.assert(
      fc.property(anyText, (text) => {
        const out = quoteRowId(text);
        if (PATTERN.test(text)) {
          expect(out).toBe(`'${text}'`);
          expect((out as string).slice(1, -1)).toBe(text);
          expect((out as string).slice(1, -1)).not.toContain(`'`);
        } else {
          expect(out).toBeNull();
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
