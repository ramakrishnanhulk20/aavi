// Does not cover the wording of any steering file other than structure.md, or the city gate hint (see hooks/cityGate.hint.test.ts).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const path = fileURLToPath(new URL('../../../.kiro/steering/structure.md', import.meta.url));
const text = readFileSync(path, 'utf8');

describe('structure.md instructions', () => {
  it('does not name an import line (Requirement 12.1, 12.4)', () => {
    expect(text.toLowerCase()).not.toContain('import line');
  });

  it('says the registry is generated from sources/*.json (Requirement 12.1)', () => {
    expect(text).toContain('generated from');
    expect(text).toContain('sources/*.json');
  });

  it('names the fingerprint step for fieldsHash (Requirement 12.3)', () => {
    expect(text).toContain('npm run fingerprint -- <key>');
    expect(text).toContain('fieldsHash');
  });

  it('keeps every other rule (Requirement 12.5)', () => {
    for (const line of [
      '# Structure',
      'apps/web                the site, with the docs at /docs',
      'sources/<city>.json   one data file per city, no code',
      'The Crew App lives in its own repo, `aavi-watch`.',
      'City specs are data that reviewed code reads.',
      'Test files open with a short comment saying what the file does not cover.',
      'Test fixtures are recorded from live responses, never typed by hand.',
      "No family home's address is ever written to a file in this repo.",
      'Name a thing for what it does. No `Helper`, `Manager`, `Utils`, `Enhanced`, `Advanced`, `New`, `Final` or `V2`.',
    ]) {
      expect(text).toContain(line);
    }
  });
});
