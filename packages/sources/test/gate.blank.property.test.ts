// Does not cover the unlisted mark on its own, the class of a line, counts, or the report text. It checks
// only which raw values get the blank mark, and that a blank line is never also marked unlisted.
// Requirement 4.6.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { scanValues } from '../scripts/gate.js';
import { declaredParts } from '../src/parts.js';
import { detroitSpec } from '../src/specs.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const FIELD = declaredParts(detroitSpec)[0].part.field;

const trimmable = fc.constantFrom(' ', '\t', '\r', '\n');
// Other kinds of space that the engine does not trim, so they must not read as blank.
const otherSpace = fc.constantFrom('\u00a0', '\ufeff', '\f', '\v', '\u2003');

const blankValue = fc.oneof(
  fc.constant(null),
  fc.array(trimmable, { maxLength: 12 }).map((chars) => chars.join('')),
);

const filledValue = fc.oneof(
  fc.integer(),
  fc
    .tuple(
      fc.array(trimmable, { maxLength: 4 }).map((c) => c.join('')),
      fc.oneof(fc.string({ minLength: 1, maxLength: 12 }).filter((s) => !/^[ \t\r\n]*$/.test(s)), otherSpace),
      fc.array(trimmable, { maxLength: 4 }).map((c) => c.join('')),
    )
    .map(([a, b, c]) => a + b + c),
);

function marksFor(raw: unknown) {
  const out = scanValues([{ values: { [FIELD]: raw }, n: 1 }], detroitSpec);
  if (typeof out === 'string') throw new Error(`scan failed: ${out}`);
  return out.values.filter((line) => line.field === FIELD);
}

describe('gate blank mark', () => {
  it('marks null and all-whitespace text blank, and never unlisted', () => {
    // Feature: city-gate, Property 3: Blank marks exactly null and all-whitespace text, and never doubles as unlisted
    // **Validates: Requirements 4.6**
    fc.assert(
      fc.property(blankValue, (raw) => {
        const lines = marksFor(raw);
        expect(lines).toHaveLength(1);
        expect(lines[0].mark).toBe('blank');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('leaves every other value without the blank mark', () => {
    // Feature: city-gate, Property 3: Blank marks exactly null and all-whitespace text, and never doubles as unlisted
    // **Validates: Requirements 4.6**
    fc.assert(
      fc.property(filledValue, (raw) => {
        const lines = marksFor(raw);
        expect(lines).toHaveLength(1);
        expect(lines[0].mark).not.toBe('blank');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('treats a missing field as blank', () => {
    // **Validates: Requirements 4.6**
    const out = scanValues([{ values: {}, n: 2 }], detroitSpec);
    if (typeof out === 'string') throw new Error(out);
    const line = out.values.find((l) => l.field === FIELD);
    expect(line?.mark).toBe('blank');
  });
});
