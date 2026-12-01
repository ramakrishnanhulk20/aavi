// Does not cover live Census calls: every reply is built in memory from a recorded fixture.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, recordFixtures, recordGeocodeOnly } from '../scripts/record-fixtures.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { FakeFetch } from './helpers/fakeFetch.js';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const WRITTEN = /^geocode(?:-candidate-\d+)?\.json$/;

function hashDir(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    out[name] = createHash('sha256').update(readFileSync(join(dir, name))).digest('hex');
  }
  return out;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// First Census call gets the building reply, later ones the candidate replies in order.
// Any other host gets the recorded candidate feed.
function stubFrom(geocodes: unknown[], feed: unknown): FakeFetch {
  let census = 0;
  return createFakeFetch((url) => {
    if (url.hostname !== 'geocoding.geo.census.gov') return { json: feed };
    const reply = geocodes[census];
    census += 1;
    return reply === undefined ? undefined : { json: reply };
  });
}

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'geocode-only-test-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('recordGeocodeOnly', () => {
  it.each(['denver', 'pittsburgh'])('changes only geocode files for %s', async (key) => {
    const dir = join(tmp, key);
    cpSync(join(FIXTURES, key), dir, { recursive: true });
    const names = readdirSync(dir);
    const geocodeNames = names.filter((name) => WRITTEN.test(name)).sort();
    const geocodes = ['geocode.json', ...geocodeNames.filter((n) => n !== 'geocode.json')].map((n) =>
      readJson(join(dir, n)),
    );
    const fake = stubFrom(geocodes, readJson(join(dir, 'feed-candidates.json')));
    const before = hashDir(dir);

    const result = await recordGeocodeOnly(key, fake.fetch, tmp);

    expect(result.ok).toBe(true);
    if (result.ok) expect([...result.files].sort()).toEqual(geocodeNames);
    const after = hashDir(dir);
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    for (const name of names.filter((n) => !WRITTEN.test(n))) expect(after[name]).toBe(before[name]);
  });

  it('writes detroit only to its four flat fixture files and creates no folder', async () => {
    const flat = readdirSync(FIXTURES).filter((n) => n.endsWith('.json') && !n.startsWith('feed-'));
    for (const name of readdirSync(FIXTURES).filter((n) => n.endsWith('.json'))) {
      cpSync(join(FIXTURES, name), join(tmp, name));
    }
    const before = hashDir(tmp);
    const expected = [
      'geocode-2-woodward.json',
      'geocode-candidate-1-2-woodward.json',
      'geocode-candidate-2-2-woodward.json',
      'geocode-candidate-3-2-woodward.json',
    ];
    expect(flat).toEqual(expect.arrayContaining(expected));
    const read = (name: string): unknown => readJson(join(FIXTURES, name));
    const fake = stubFrom(
      [
        read('geocode-2-woodward.json'),
        read('geocode-candidate-1-2-woodward.json'),
        read('geocode-candidate-2-2-woodward.json'),
        read('geocode-candidate-3-2-woodward.json'),
      ],
      read('feed-candidates-2-woodward.json'),
    );

    const result = await recordGeocodeOnly('detroit', fake.fetch, tmp);

    expect(result.ok).toBe(true);
    if (result.ok) expect([...result.files].sort()).toEqual(expected);
    expect(existsSync(join(tmp, 'detroit'))).toBe(false);
    const after = hashDir(tmp);
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    for (const name of Object.keys(before)) {
      if (!expected.includes(name)) expect(after[name]).toBe(before[name]);
    }
  });

  it('refuses a detroit candidate with no existing flat file and writes nothing', async () => {
    for (const name of ['geocode-2-woodward.json', 'geocode-candidate-1-2-woodward.json']) {
      cpSync(join(FIXTURES, name), join(tmp, name));
    }
    const before = hashDir(tmp);
    const read = (name: string): unknown => readJson(join(FIXTURES, name));
    const fake = stubFrom(
      [
        read('geocode-2-woodward.json'),
        read('geocode-candidate-1-2-woodward.json'),
        read('geocode-candidate-2-2-woodward.json'),
        read('geocode-candidate-3-2-woodward.json'),
      ],
      read('feed-candidates-2-woodward.json'),
    );
    const result = await recordGeocodeOnly('detroit', fake.fetch, tmp);
    expect(result).toEqual({ ok: false, kind: 'detroit-fixture-missing' });
    expect(hashDir(tmp)).toEqual(before);
  });

  it('refuses an unregistered key before any request and writes no file', async () => {
    const fake = stubFrom([], {});
    const result = await recordGeocodeOnly('nowhere', fake.fetch, tmp);
    expect(result).toEqual({ ok: false, kind: 'unknown-source' });
    expect(fake.calls()).toBe(0);
    expect(readdirSync(tmp)).toEqual([]);
  });
});

describe('recordFixtures', () => {
  it('still refuses detroit and writes no file', async () => {
    const fake = stubFrom([], {});
    const outDir = join(tmp, 'detroit');
    const result = await recordFixtures('detroit', fake.fetch, outDir);
    expect(result).toEqual({ ok: false, kind: 'unknown-source' });
    expect(fake.calls()).toBe(0);
    expect(existsSync(outDir)).toBe(false);
  });

  it('refuses an unregistered key and writes no file', async () => {
    const fake = stubFrom([], {});
    const outDir = join(tmp, 'nowhere');
    const result = await recordFixtures('nowhere', fake.fetch, outDir);
    expect(result).toEqual({ ok: false, kind: 'unknown-source' });
    expect(fake.calls()).toBe(0);
    expect(existsSync(outDir)).toBe(false);
  });
});

describe('main', () => {
  it('refuses an unknown option before any request', async () => {
    const fake = stubFrom([], {});
    const errs: string[] = [];
    mkdirSync(join(tmp, 'root'));
    const code = await main(['denver', '--geocode-onyl'], { out: () => undefined, err: (l) => errs.push(l) }, { fetch: fake.fetch }, join(tmp, 'root'));
    expect(code).toBe(2);
    expect(errs).toEqual(['error: unknown-option']);
    expect(fake.calls()).toBe(0);
    expect(readdirSync(join(tmp, 'root'))).toEqual([]);
  });

  it('refuses an unregistered key in both modes with no file written', async () => {
    for (const argv of [['nowhere'], ['nowhere', '--geocode-only']]) {
      const fake = stubFrom([], {});
      const errs: string[] = [];
      const code = await main(argv, { out: () => undefined, err: (l) => errs.push(l) }, { fetch: fake.fetch }, tmp);
      expect(code).toBe(1);
      expect(errs).toEqual(['error: unknown-source']);
      expect(fake.calls()).toBe(0);
      expect(readdirSync(tmp)).toEqual([]);
    }
  });
});
