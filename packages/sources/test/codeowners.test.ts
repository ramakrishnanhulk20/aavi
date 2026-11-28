// Does not cover: whether GitHub accepts the file or enforces review. Only the file text is checked.
// Requirement 11.2.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.github', 'CODEOWNERS');

describe('code owners file', () => {
  it('holds exactly the two required lines and no other line', () => {
    const text = readFileSync(FILE, 'utf8');
    const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
    expect(lines).toEqual(['* @ramakrishnanhulk20', '/.github/ @ramakrishnanhulk20']);
  });
});
