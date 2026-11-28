// Does not cover the report's wording or numbers. It checks only that the report holds no local path.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPORT = fileURLToPath(new URL('../../../.kiro/specs/city-as-data/delivery-report.md', import.meta.url));

const REPOSITORY_FOLDERS = new Set(['apps', 'packages', 'docs', '.kiro', '.github', '.city-gate', 'node_modules']);

const DRIVE_LETTER = /[A-Za-z]:\\/;
const USER_SEGMENT = /\/home\/|\/Users\/|[A-Za-z]:\\Users\\/;
const BACKSLASH = /\\/;
// A slash that starts a token. A slash after a colon (a URL) or inside a word (and/or) does not start one.
const LEADING_SLASH_PATH = /(?<![^\s"'`(\[<=])\/([^\s"'`)\]>,;]*)/g;

export function localPathProblems(text: string): string[] {
  const problems: string[] = [];
  if (DRIVE_LETTER.test(text)) problems.push('drive letter');
  if (USER_SEGMENT.test(text)) problems.push('user folder segment');
  if (BACKSLASH.test(text)) problems.push('backslash path');
  for (const match of text.matchAll(LEADING_SLASH_PATH)) {
    const first = (match[1] ?? '').split('/')[0] ?? '';
    if (!REPOSITORY_FOLDERS.has(first)) problems.push(`absolute path /${first}`);
  }
  return problems;
}

describe('delivery report holds no local path', () => {
  it('has no drive letter, user folder, backslash or absolute path', () => {
    expect(localPathProblems(readFileSync(REPORT, 'utf8'))).toEqual([]);
  });

  it('accepts repository-relative paths and URLs', () => {
    const text = [
      'See packages/sources/test/a.test.ts and `/packages/sources/src/specs.ts`.',
      'Link: https://example.org/a/b and either/or.',
    ].join('\n');
    expect(localPathProblems(text)).toEqual([]);
  });

  it('rejects a quoted git check-ignore line in absolute form', () => {
    const drive = ['C', ':'].join('') + '\\';
    const line = `".gitignore:3:.city-gate/\t${drive}work\\aavi\\.city-gate\\report.txt"`;
    expect(localPathProblems(line)).not.toEqual([]);
    const posix = '.gitignore:3:.city-gate/\t/work/aavi/.city-gate/report.txt';
    expect(localPathProblems(posix)).not.toEqual([]);
  });

  it('rejects a scope check working directory in absolute form', () => {
    const windows = ['D', ':'].join('') + '\\Projects\\aavi';
    const user = `cwd: /${['Users'].join('')}/someone/aavi`;
    const linux = `cwd: /${['home'].join('')}/runner/aavi`;
    for (const text of [`cwd: ${windows}`, user, linux, 'cwd: /srv/aavi']) {
      expect(localPathProblems(text), text).not.toEqual([]);
    }
  });
});
