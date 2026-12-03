// Does not cover the counts themselves, the verdict rules, the near-miss forms or the real city servers.
// It scans every printed line, the draw failure lines and the wrong-record line included, and the two files.
// The Feed draw, the matcher and the Geocoder are scripted. The command, its report formatters and its file
// writing are the real code, and the files go to a temporary folder, never the repo's docs folder.
// The planted address is built from parts, so no address literal is written in this file.
// The property test gives each run its own new empty folder under one parent, deleted once at the end.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runFolders } from './helpers/runFolders.js';

const script = vi.hoisted(() => ({
  matchAddress: vi.fn(),
  geocode: vi.fn(),
  querySampleSpace: vi.fn(),
  queryRowAt: vi.fn(),
  queryRowById: vi.fn(),
}));

vi.mock('../src/lookup.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lookup.js')>()),
  matchAddress: script.matchAddress,
}));
vi.mock('../src/geocode.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/geocode.js')>()),
  geocode: script.geocode,
}));
vi.mock('../src/feed.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/feed.js')>()),
  querySampleSpace: script.querySampleSpace,
  queryRowAt: script.queryRowAt,
  queryRowById: script.queryRowById,
}));

import { main, NON_ANSWER_STATES } from '../scripts/accuracy.js';
import { ROW_ID_PROPERTY, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import { sampleInput } from '../src/sample.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

type Kind = 'same' | 'wrong' | 'non-answer' | 'choices' | 'throws';
type Mode = 'normal' | 'draw-failed' | 'some-failed';

const VERDICT_WORDS = [
  'keep',
  'drop-town-differs',
  'drop-zip-differs',
  'drop-geocodes-elsewhere',
  'drop-fraction-differs',
  'unconfirmed-town-unusable',
  'unconfirmed-zip-unusable',
  'unconfirmed-address-unusable',
  'unconfirmed-geocoder-matches-not-one',
] as const;

const WRONG_RECORD_LINE =
  /^wrong-record: route=(?:direct|confirmed|picked) candidates=\d+ kept=\d+ unconfirmed=\d+ drawn-in-candidates=(?:yes|no) drawn-verdict=(?:keep|(?:drop|unconfirmed)-[a-z-]+|not-a-candidate) kept-with-drawn-address-text=\d+ drawn-city-field=(?:present|blank|none) drawn-row-still-readable=(?:yes|no) class=(?:same|answer-more-severe|answer-less-severe)$/;
const DRAWS_FAILED_LINE = /^(?:\w+ )?draws failed(?: (?:timeout|transport-limit|feed-error|bad-shape))? \d+$/;

interface Planted {
  address: string;
  typed: string;
  rowId: string;
  secrets: string[];
  row: FeedRow;
}

function plant(num: number, name: string, tag: string): Planted {
  const address = [String(num), name, 'AVE'].join(' ');
  const rowId = `rid${tag}`;
  const rawNote = `note${tag}`;
  const rawMaterial = `mat${tag}`;
  const coordinate = `41.${tag.replace(/\D/g, '').padEnd(6, '7')}`;
  const row: FeedRow = {
    OBJECTID: 1,
    PROPERTYADDRESS: address,
    FEDERALCLASSIFICATION: 'Lead Status Unknown',
    PUBLICMATERIAL: rawMaterial,
    PRIVATEMATERIAL: null,
    NOTE: rawNote,
    LATITUDE: coordinate,
    [ROW_ID_PROPERTY]: rowId,
  };
  const typed = sampleInput(detroitSpec, { address, zip: null }) as string;
  return { address, typed, rowId, secrets: [address, typed, rowId, rawNote, rawMaterial, coordinate], row };
}

function script_(planted: Planted, kinds: Kind[], mode: Mode) {
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: 10, first: 0 });
  let draws = 0;
  script.queryRowAt.mockImplementation(async () => {
    draws += 1;
    if (mode === 'draw-failed') return { kind: 'failed', reason: 'timeout' };
    if (mode === 'some-failed' && draws <= 3) {
      return draws === 1 ? { kind: 'failed', reason: 'timeout' } : draws === 2 ? { kind: 'error' } : { kind: 'failed', reason: 'bad-shape' };
    }
    return { kind: 'row', row: planted.row };
  });
  let reads = 0;
  script.queryRowById.mockImplementation(async () => {
    reads += 1;
    if (reads % 2 === 0) throw new Error(`read failed for ${planted.typed} ${planted.rowId}`);
    return reads % 3 === 0 ? { kind: 'none' } : { kind: 'row', row: planted.row };
  });
  script.geocode.mockResolvedValue({ ok: true, matches: [] });
  const other: FeedRow = { ...planted.row, [ROW_ID_PROPERTY]: `other${planted.rowId}` };
  let call = 0;
  script.matchAddress.mockImplementation(async () => {
    const kind = kinds[call % kinds.length] as Kind;
    call += 1;
    const diagnostics = (kept: number) => ({
      candidateCount: 2,
      keptCount: kept,
      unconfirmedCount: 0,
      candidates: [
        { rowId: planted.rowId, verdict: VERDICT_WORDS[call % VERDICT_WORDS.length], addressText: planted.address },
        { rowId: `other${planted.rowId}`, verdict: 'keep', addressText: planted.typed },
      ],
    });
    if (kind === 'same') {
      return { state: 'matched', matchedAddress: planted.address, kept: [planted.row], diagnostics: diagnostics(1) };
    }
    if (kind === 'wrong') {
      return { state: 'matched', matchedAddress: planted.address, kept: [other], diagnostics: diagnostics(1) };
    }
    if (kind === 'choices') {
      return { state: 'more-than-one-address', choices: [`${planted.address}, 11111`, `${planted.address}, 22222`] };
    }
    if (kind === 'throws') throw new Error(`failed for ${planted.typed} ${planted.rowId}`);
    const states = NON_ANSWER_STATES.filter((s) => s !== 'more-than-one-address');
    return { state: states[call % states.length] };
  });
}

let docs: string;

beforeEach(() => {
  for (const fn of Object.values(script)) fn.mockReset();
  docs = mkdtempSync(join(tmpdir(), 'aavi-privacy-'));
});
afterEach(() => rmSync(docs, { recursive: true, force: true }));

async function runBoth(): Promise<{ lines: string[]; files: string[] }> {
  const lines: string[] = [];
  const io = { out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l) };
  const deps = { randomInt: () => 0 };
  await main(['detroit', '10'], io, deps, docs);
  await main(['--all', '10', '--write'], io, deps, docs);
  const files = readdirSync(docs).map((name) => readFileSync(join(docs, name), 'utf8'));
  return { lines, files };
}

function expectClean(planted: Planted, output: { lines: string[]; files: string[] }) {
  for (const text of [...output.lines, ...output.files]) {
    for (const secret of planted.secrets) expect(text.includes(secret)).toBe(false);
  }
  for (const line of output.lines) {
    // A planted Row_Verdict word may reach only the drawn-verdict field of the wrong-record line.
    const words = line.split(/[\s=:]+/);
    if (!line.startsWith('wrong-record:')) {
      for (const word of VERDICT_WORDS) expect(words.includes(word), `${word} in ${line}`).toBe(false);
    }
    if (line.startsWith('wrong-record:')) expect(line).toMatch(WRONG_RECORD_LINE);
    if (line.includes('draws failed')) expect(line).toMatch(DRAWS_FAILED_LINE);
  }
}

describe('nothing identifying in any output', () => {
  it('keeps the planted values out of the lines and the files when every city finishes', async () => {
    const planted = plant(4210, 'ZQWRITTEN', 'a1b2c3');
    script_(planted, ['same', 'wrong', 'choices', 'non-answer'], 'normal');
    const output = await runBoth();
    expect(output.lines.some((l) => l.startsWith('detroit drawn'))).toBe(true);
    expect(readdirSync(docs).sort()).toEqual(['accuracy.json', 'accuracy.md']);
    expectClean(planted, output);
  });

  it('prints the wrong-record line with fixed words and counts only', async () => {
    const planted = plant(3141, 'ZQWRONG', 'b2c3d4');
    script_(planted, ['wrong', 'non-answer'], 'normal');
    const output = await runBoth();
    const wrongLines = output.lines.filter((l) => l.startsWith('wrong-record:'));
    expect(wrongLines.length).toBeGreaterThan(0);
    for (const line of wrongLines) expect(line).toMatch(WRONG_RECORD_LINE);
    expect(wrongLines.some((l) => l.includes('drawn-row-still-readable=yes'))).toBe(true);
    expect(wrongLines.some((l) => l.includes('drawn-row-still-readable=no'))).toBe(true);
    expectClean(planted, output);
  });

  it('prints the draw failure lines with counts only when some draws fail', async () => {
    const planted = plant(515, 'ZQSKIPPED', 'c4d5e6');
    script_(planted, ['same'], 'some-failed');
    const output = await runBoth();
    expect(output.lines).toContain('detroit draws failed timeout 1');
    expect(output.lines).toContain('detroit draws failed feed-error 1');
    expect(output.lines).toContain('detroit draws failed bad-shape 1');
    expect(output.lines).toContain('detroit draws failed 3');
    expectClean(planted, output);
  });

  it('prints only the fixed error name when too many draws fail', async () => {
    const planted = plant(98, 'ZQSLOW', 'a7b8c9');
    script_(planted, ['same'], 'draw-failed');
    const output = await runBoth();
    expect(output.lines).toContain('error: too-many-failed-draws');
    expectClean(planted, output);
  });

  it('prints a fixed error kind when a step throws with the typed text in its message', async () => {
    const planted = plant(77, 'ZQTHROWN', 'f9e8d7');
    script_(planted, ['throws'], 'normal');
    const output = await runBoth();
    expect(output.lines).toContain('error: unexpected');
    expect(existsSync(join(docs, 'accuracy.md'))).toBe(false);
    expectClean(planted, output);
  });

  it('holds for any address, row id, raw value and scripted result', async () => {
    const kinds = fc.array(fc.constantFrom<Kind>('same', 'wrong', 'non-answer', 'choices', 'throws'), {
      minLength: 1,
      maxLength: 6,
    });
    const folders = runFolders('aavi-privacy-');
    await folders.open();
    const testDocs = docs;
    try {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 99999 }),
          fc.stringMatching(/^[A-Z]{6,10}$/),
          fc.stringMatching(/^[0-9a-f]{6,12}$/),
          kinds,
          fc.constantFrom<Mode>('normal', 'normal', 'draw-failed', 'some-failed'),
          async (num, name, tag, scripted, mode) => {
            for (const fn of Object.values(script)) fn.mockReset();
            docs = folders.next();
            const planted = plant(num, `ZQ${name}`, tag);
            script_(planted, scripted, mode);
            expectClean(planted, await runBoth());
          },
        ),
        { numRuns: RUNS_HEAVY },
      );
    } finally {
      docs = testDocs;
      await folders.close();
    }
  }, 120_000);
});
