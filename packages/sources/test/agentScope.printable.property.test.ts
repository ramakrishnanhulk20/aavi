// This file does not cover how main uses printableLine, the suffix added to a
// toward-non-lead line, or the git and spec checks. It tests the printing
// function alone.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { printableLine } from '../scripts/agent-scope.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const MAX = 200;

// Mixes plain text, quotes, backslashes, line breaks, control characters,
// non-ASCII text and lone surrogates, and sometimes runs past the cut.
const anyText = fc.oneof(
  fc.string({ maxLength: 300 }),
  fc.string({ unit: 'binary', maxLength: 300 }),
  fc.array(fc.constantFrom('"', '\\', '\n', '\r', '\t', '\u0000', '\u007f', '\u2028', 'é', '\ud83d', '\ude00', 'a', '/', ' '), { maxLength: 300 }).map((cs) => cs.join('')),
  fc.string({ minLength: 200, maxLength: 400 }),
);

// Read back a fully printed string the way a person reading the output would.
function isPrintableAscii(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

describe('Property 20: printed paths and raw keys are always quoted, escaped and bounded', () => {
  /**
   * **Validates: Requirements 13.9, 15.8, 17.5**
   */
  it('is only printable ASCII, on one line, and at most 200 characters', () => {
    fc.assert(
      fc.property(anyText, (value) => {
        const out = printableLine(value);
        expect(out.length).toBeLessThanOrEqual(MAX);
        expect(isPrintableAscii(out)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 13.9, 15.8, 17.5**
   */
  it('always opens with a quote', () => {
    fc.assert(
      fc.property(anyText, (value) => {
        expect(printableLine(value).startsWith('"')).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 13.9, 15.8, 17.5**
   */
  it('reads back as exactly the original string when nothing was cut', () => {
    fc.assert(
      fc.property(anyText, (value) => {
        const out = printableLine(value);
        const cut = JSON.stringify(value).length > MAX;
        if (cut) return;
        expect(JSON.parse(out)).toBe(value);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 13.9, 15.8, 17.5**
   */
  it('is a prefix of the quoted form and is cut at 200 only when it must be', () => {
    fc.assert(
      fc.property(anyText, (value) => {
        const out = printableLine(value);
        const quoted = JSON.stringify(value);
        if (quoted.length <= MAX && isPrintableAscii(quoted)) {
          expect(out).toBe(quoted);
        }
        if (out.length < MAX) {
          expect(out.endsWith('"')).toBe(true);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 13.9, 15.8, 17.5**
   */
  it('shows a forged line break as an escape, never as a real break', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.string({ maxLength: 40 }), (a, b) => {
        const out = printableLine(`${a}\n${b}`);
        expect(out).not.toMatch(/[\r\n\u2028\u2029]/);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('escapes a known non-ASCII example', () => {
    expect(printableLine('a\u00e9"\n')).toBe('"a\\u00e9\\"\\n"');
  });

  it('cuts a long value at exactly 200 characters', () => {
    expect(printableLine('x'.repeat(500))).toHaveLength(MAX);
  });
});
