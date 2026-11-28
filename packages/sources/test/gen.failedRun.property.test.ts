// Does not cover: which error message is printed, or the order of checks across several bad files.
// It only checks that a failing run leaves the earlier output file byte for byte as it was.
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../scripts/gen-registry.js';

type Fault = 'badJson' | 'notObject' | 'noKey' | 'noOrder' | 'keyMismatch' | 'badName' | 'tie';

const keyArb = fc.stringMatching(/^[a-z][a-z0-9]{0,11}$/);

describe('gen-registry failed run', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'aavi-gen-'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  /**
   * Property 5: A failed generator run leaves any earlier output unchanged
   * **Validates: Requirements 2.8**
   */
  it('keeps the earlier output byte for byte when a later run fails', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(keyArb, { minLength: 1, maxLength: 4 }),
        keyArb,
        fc.constantFrom<Fault>('badJson', 'notObject', 'noKey', 'noOrder', 'keyMismatch', 'badName', 'tie'),
        async (goodKeys, badKey, fault) => {
          const dir = await mkdtemp(join(root, 'run-'));
          const goodDir = join(dir, 'good');
          const badDir = join(dir, 'bad');
          await mkdir(goodDir);
          await mkdir(badDir);
          const outPath = join(dir, 'registry.generated.ts');

          for (const [i, key] of goodKeys.entries()) {
            await writeFile(join(goodDir, `${key}.json`), JSON.stringify({ key, order: i }));
            await writeFile(join(badDir, `${key}.json`), JSON.stringify({ key, order: i }));
          }
          // A key that is not among the good ones, so each fault is the only problem.
          const extra = `${badKey}zz`;
          if (goodKeys.includes(extra)) return;
          const extraFile = join(badDir, `${extra}.json`);
          const order = goodKeys.length + 1;
          if (fault === 'badJson') await writeFile(extraFile, '{ not json');
          else if (fault === 'notObject') await writeFile(extraFile, '[1,2]');
          else if (fault === 'noKey') await writeFile(extraFile, JSON.stringify({ order }));
          else if (fault === 'noOrder') await writeFile(extraFile, JSON.stringify({ key: extra }));
          else if (fault === 'keyMismatch') await writeFile(extraFile, JSON.stringify({ key: `${extra}x`, order }));
          else if (fault === 'badName') await writeFile(join(badDir, 'Bad-Name.json'), JSON.stringify({ key: 'x', order }));
          else await writeFile(extraFile, JSON.stringify({ key: extra, order: 0 }));

          expect(await main(goodDir, outPath)).toBe(0);
          const before = await readFile(outPath);

          expect(await main(badDir, outPath)).toBe(1);
          const after = await readFile(outPath);
          expect(Buffer.compare(before, after)).toBe(0);
          expect((await readdir(dir)).filter((name) => name.includes('.tmp-'))).toEqual([]);

          await rm(dir, { recursive: true, force: true });
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
