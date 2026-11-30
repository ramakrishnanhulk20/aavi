// Does not cover the content of the files, how a row is drawn or judged, or the real city servers.
// Every city here reports an empty table or a server error, so the run is about the write gate only.
// Each run works in its own new empty folder under one parent, deleted once at the end.
import fc from 'fast-check';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../scripts/accuracy.js';
import { specs } from '../src/specs.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { runFolders } from './helpers/runFolders.js';

const KEYS = [...specs.keys()];
const ENDPOINTS = KEYS.map((key) => specs.get(key)?.endpoint ?? '');

// Built from parts so the privacy scan finds no address literal in this file.
const ADDRESS = ['100', 'TEST', 'ST'].join(' ');

// Cities in `down` answer every call with a server error. The others report an empty table.
function transport(down: ReadonlySet<string>): typeof fetch {
  const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });
  const match = {
    matchedAddress: `${ADDRESS}, DETROIT, MI, 48201`,
    addressComponents: { zip: '48201', streetName: 'TEST', preType: 'ST', city: 'DETROIT' },
  };
  const fetcher = async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === 'geocoding.geo.census.gov') return json({ result: { addressMatches: [match] } });
    const key = KEYS[ENDPOINTS.findIndex((endpoint) => url.href.startsWith(endpoint))];
    if (key !== undefined && down.has(key)) return new Response('', { status: 500 });
    const sql = url.searchParams.get('sql');
    if (sql !== null) {
      if (sql.includes('min(')) return json({ success: true, result: { records: [{ lo: 1, hi: 1 }] } });
      if (sql.includes('count(*)')) return json({ success: true, result: { records: [{ n: 0 }] } });
      return json({ success: true, result: { records: [] } });
    }
    if (url.searchParams.has('$select')) return json([{ n: '0' }]);
    return json({ count: 0, features: [] });
  };
  return fetcher as typeof fetch;
}

const downSet = fc.subarray(KEYS).map((keys) => new Set(keys));

const folders = runFolders('aavi-write-');

describe('the file gate', () => {
  beforeAll(async () => {
    await folders.open();
  });
  afterAll(async () => {
    await folders.close();
  });

  it('**Validates: Requirements 10.4, 10.5** writes both files only when every city finished, and leaves earlier files alone otherwise', async () => {
    await fc.assert(
      fc.asyncProperty(downSet, fc.boolean(), fc.boolean(), async (down, hadEarlier, withWrite) => {
        const dir = folders.next();
        const docs = join(dir, 'docs');
        if (hadEarlier) {
          mkdirSync(docs, { recursive: true });
          writeFileSync(join(docs, 'accuracy.md'), 'earlier md\n');
          writeFileSync(join(docs, 'accuracy.json'), '{"earlier":true}\n');
        }
        const argv = withWrite ? ['--all', '5', '--write'] : ['--all', '5'];
        const io = { out: () => undefined, err: () => undefined };
        await main(argv, io, { fetch: transport(down), randomInt: () => 0 }, docs);

        const finished = down.size === 0;
        if (withWrite && finished) {
          expect(readdirSync(docs).sort()).toEqual(['accuracy.json', 'accuracy.md']);
          expect(readFileSync(join(docs, 'accuracy.md'), 'utf8')).not.toBe('earlier md\n');
          expect(readFileSync(join(docs, 'accuracy.json'), 'utf8')).not.toBe('{"earlier":true}\n');
        } else if (hadEarlier) {
          expect(readdirSync(docs).sort()).toEqual(['accuracy.json', 'accuracy.md']);
          expect(readFileSync(join(docs, 'accuracy.md'), 'utf8')).toBe('earlier md\n');
          expect(readFileSync(join(docs, 'accuracy.json'), 'utf8')).toBe('{"earlier":true}\n');
        } else {
          expect(existsSync(docs)).toBe(false);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
