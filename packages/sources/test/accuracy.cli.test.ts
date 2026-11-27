// Does not cover the per-row outcomes, the counts, the report text or the files' contents. The other
// accuracy tests do. This file checks only how main reads its arguments and what it prints on failure.
// Every reply is scripted: a live server cannot be made to fail on cue.
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { main } from '../scripts/accuracy.js';
import { specs } from '../src/specs.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDocs(): string {
  const root = mkdtempSync(join(tmpdir(), 'accuracy-cli-'));
  temps.push(root);
  return join(root, 'docs');
}

function failingFeed() {
  return createFakeFetch(() => ({ status: 500, body: 'down' }));
}

async function run(argv: string[], docsDir?: string) {
  const fake = failingFeed();
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fake.fetch }, docsDir);
  return { code, out, err, fake };
}

describe('usage errors', () => {
  const cases: Array<[string, string[]]> = [
    ['no arguments', []],
    ['--write without --all', ['detroit', '5', '--write']],
    ['--write alone', ['--write']],
    ['--all with no count', ['--all']],
    ['a count with a plus sign', ['detroit', '+5']],
    ['a count with a decimal point', ['detroit', '5.0']],
    ['a count with a leading zero', ['detroit', '05']],
    ['a count that is not a number', ['detroit', 'five']],
    ['a count of zero', ['detroit', '0']],
    ['a count above 100', ['detroit', '101']],
    ['--all with a count above 100', ['--all', '101']],
    ['--all with a bad count and --write', ['--all', '5.5', '--write']],
    ['an extra argument after the count', ['detroit', '5', 'extra']],
    ['an extra argument after --all and the count', ['--all', '5', 'extra']],
    ['an extra argument after --write', ['--all', '5', '--write', 'extra']],
    ['a flag in place of the source', ['--write', '5']],
  ];

  it.each(cases)('%s gives exit 2, a usage line and zero fetch calls', async (_name, argv) => {
    const { code, out, err, fake } = await run(argv);
    expect(code).toBe(2);
    expect(out).toEqual([]);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^usage: /);
    expect(fake.calls()).toBe(0);
  });
});

describe('unknown source', () => {
  it.each([['nowhere'], ['Detroit'], ['constructor']])('%s gives error: unknown-source, exit 1, zero fetch calls', async (key) => {
    const { code, out, err, fake } = await run([key, '5']);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['error: unknown-source']);
    expect(fake.calls()).toBe(0);
  });
});

describe('accepted forms', () => {
  it('<source> <count> runs that one city only', async () => {
    const { code, out, err, fake } = await run(['detroit', '5']);
    expect(code).toBe(1);
    expect(err).toEqual(['error: http-status']);
    expect(out).toEqual([
      'detroit draws failed timeout 0',
      'detroit draws failed transport-limit 0',
      'detroit draws failed feed-error 0',
      'detroit draws failed bad-shape 0',
      'detroit draws failed 0',
    ]);
    expect(fake.calls()).toBeGreaterThan(0);
    const hosts = new Set(fake.urls.map((u) => new URL(u).host));
    expect(hosts.size).toBe(1);
  });

  it('--all <count> runs every city and --all <count> --write is accepted too', async () => {
    const docs = tempDocs();
    const plain = await run(['--all', '5']);
    const writing = await run(['--all', '5', '--write'], docs);
    for (const result of [plain, writing]) {
      expect(result.err.some((l) => l.startsWith('usage:'))).toBe(false);
      expect(result.fake.calls()).toBeGreaterThanOrEqual(specs.size);
    }
    // No city finished, so nothing is written.
    expect(existsSync(docs) ? readdirSync(docs) : []).toEqual([]);
  });

  it('accepts the largest count, 100', async () => {
    const { err } = await run(['detroit', '100']);
    expect(err).toEqual(['error: http-status']);
  });
});

describe('a draw failure', () => {
  it('prints error: <reason> for each failing city and --all still runs the rest', async () => {
    const { code, out, err, fake } = await run(['--all', '5']);
    expect(code).toBe(1);
    expect(err.filter((l) => l.endsWith(' error: http-status'))).toEqual([...specs.keys()].map((key) => `${key} error: http-status`));
    expect(err.every((l) => /^[a-z]+ error: [a-z-]+$/.test(l))).toBe(true);
    const hosts = new Set(fake.urls.map((u) => new URL(u).host));
    expect(hosts.size).toBeGreaterThan(1);
    expect(out[out.length - 1]).toBe('total accuracy: fail');
  });
});
