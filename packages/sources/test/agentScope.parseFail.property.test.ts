// Does not cover git listing, path scoping, the class change list, or spec text that parses. It checks
// only that when parseSpec throws, the output names the SpecError path and never prints the spec text.
// Property 21. Validates: Requirements 14.2.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { main, type ScopeDeps } from '../scripts/agent-scope.js';
import { SpecError } from '../src/spec.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const TOKEN = 'ZQXLEAKTOKEN';

const fieldPath = fc
  .array(fc.stringMatching(/^[a-z][a-zA-Z0-9]{0,8}$/), { minLength: 1, maxLength: 4 })
  .map((parts) => parts.join('.'));

// Spec text with the planted token placed anywhere in a mix of junk.
const specText = fc
  .tuple(fc.string({ maxLength: 40 }), fc.string({ maxLength: 40 }))
  .map(([a, b]) => `${a}${TOKEN}${b}`);

describe('Property 21: parseSpec failure never leaks the spec text', () => {
  it('prints the SpecError path and none of the spec text', async () => {
    await fc.assert(
      fc.asyncProperty(fieldPath, specText, async (field, text) => {
        const deps: ScopeDeps = {
          run: async () => ({ outcome: 'ok', stdout: 'A\0packages/sources/sources/testcity.json\0' }),
          readText: () => text,
          isRegularFile: () => true,
          parseSpec: () => {
            throw new SpecError(field, 'bad value');
          },
        };
        const lines: string[] = [];
        const code = await main(['bot', 'bot', '/base', '/merge'], { out: (l) => lines.push(l) }, deps);
        const output = lines.join('\n');
        expect(code).toBe(1);
        expect(output).toContain(JSON.stringify(field));
        expect(output).not.toContain(TOKEN);
        expect(output).not.toContain(text);
        expect(lines[lines.length - 1]).toBe('agent-scope: fail spec-invalid');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('prints no spec text when the thrown error is not a SpecError', async () => {
    const deps: ScopeDeps = {
      run: async () => ({ outcome: 'ok', stdout: 'A\0packages/sources/sources/testcity.json\0' }),
      readText: () => `{"x":"${TOKEN}"`,
      isRegularFile: () => true,
      parseSpec: () => {
        throw new SyntaxError(`Unexpected end ${TOKEN}`);
      },
    };
    const lines: string[] = [];
    await main(['bot', 'bot', '/base', '/merge'], { out: (l) => lines.push(l) }, deps);
    expect(lines.join('\n')).not.toContain(TOKEN);
  });
});
