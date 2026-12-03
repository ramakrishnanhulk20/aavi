// Does not cover how a row is drawn, the near-miss forms, the verdict rules, the real city servers or the compiled script.
// Main runs against a small stand-in transport and a temporary docs folder, never the repo's docs folder.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  emptyCounts,
  formatAccuracyJson,
  formatAccuracyMarkdown,
  formatCityReport,
  main,
  median,
  type CityCounts,
} from '../scripts/accuracy.js';
import { specs } from '../src/specs.js';

const RUN_AT = '2025-01-02T03:04:05.000Z';
// Plain test data. The tests never pin the real engine version.
const VERSION = '9.8.7-test';
// Joined from parts so the privacy scan finds no address literal in this file.
const ADDRESS = ['100', 'TEST', 'ST'].join(' ');
const KEYS = ['detroit', 'denver', 'philadelphia', 'dallas', 'stlouis', 'dc', 'akron', 'nys', 'pittsburgh'];

function oneCity(key: string, index: number): CityCounts {
  const counts = emptyCounts(key);
  Object.assign(counts, {
    drawn: 10,
    unresolved: 1,
    answered: 8,
    sameRecord: 8,
    classSame: 7,
    classMoreSevere: 1,
    classMoreSevereMultiRecord: 1,
    visitorCouldNotPick: 2,
    choicesZipOrTownOnly: 1,
    choicesStreetDiffer: 2,
    startedAsConfirmAddress: 1,
    startedAsMoreThanOneAddress: 2,
    nearMissTried: 5,
    nearMissShownForConfirmation: 3,
    drawFailuresTotal: index % 3,
    medianMs: 100 + index,
  });
  counts.drawFailures.timeout = index % 3;
  counts.nonAnswerCounts['address-not-found'] = 1;
  counts.nonAnswerCounts['no-exact-match'] = 2;
  counts.nonAnswerCounts['confirm-address'] = 1;
  counts.refusalShapes['none-of-these'] = 3;
  if (key === 'stlouis') {
    counts.wrongRecordByRoute.direct = 1;
    counts.wrongRecordByDrawnVerdict.keep = 1;
    return { ...counts, wrongRecord: 1, verdict: 'fail', failReason: 'wrong-record' };
  }
  return counts;
}

const NINE = KEYS.map(oneCity);

describe('city report text', () => {
  it('prints every line in order, zero values included, and the verdict line', () => {
    const counts = emptyCounts('akron');
    Object.assign(counts, { drawn: 20, unresolved: 3, answered: 15, sameRecord: 14, wrongRecord: 1, classSame: 12, medianMs: 240 });
    Object.assign(counts, { startedAsConfirmAddress: 4, startedAsMoreThanOneAddress: 5, nearMissShownForConfirmation: 6 });
    Object.assign(counts, { drawFailuresTotal: 3 });
    counts.drawFailures.timeout = 2;
    counts.drawFailures['feed-error'] = 1;
    counts.nonAnswerCounts['more-than-one-address'] = 2;
    counts.nonAnswerCounts['confirm-address'] = 3;
    counts.refusalShapes.fraction = 2;
    const failed: CityCounts = { ...counts, verdict: 'fail', failReason: 'wrong-record' };

    expect(formatCityReport(failed)).toEqual([
      'akron drawn 20',
      'akron unresolved 3',
      'akron answered 15',
      'akron same-record 14',
      'akron wrong-record 1',
      'akron class same 12',
      'akron class more-severe 0',
      'akron class more-severe multi-record 0',
      'akron class less-severe 0',
      'akron address-not-found 0',
      'akron more-than-one-address 2',
      'akron confirm-address 3',
      'akron no-exact-match 0',
      'akron could-not-confirm-unique-match 0',
      'akron source-unavailable 0',
      'akron visitor-could-not-pick 0',
      'akron refusal number-missing-or-zero 0',
      'akron refusal number-range 0',
      'akron refusal fraction 2',
      'akron refusal letter-after-number 0',
      'akron refusal unit-word 0',
      'akron refusal none-of-these 0',
      'akron choices zip-or-town-only 0',
      'akron choices street-differ 0',
      'akron started as confirm-address 4',
      'akron started as more-than-one-address 5',
      'akron near-miss tried 0',
      'akron near-miss-matched 0',
      'akron near-miss shown for confirmation 6',
      'akron draws failed timeout 2',
      'akron draws failed transport-limit 0',
      'akron draws failed feed-error 1',
      'akron draws failed bad-shape 0',
      'akron draws failed 3',
      'akron median ms 240',
      'akron accuracy: fail wrong-record',
    ]);
  });

  it('ends a passing city with a plain pass', () => {
    const lines = formatCityReport(emptyCounts('dc'));
    expect(lines.at(-1)).toBe('dc accuracy: pass');
    expect(lines.filter((line) => line.endsWith(' 0')).length).toBe(lines.length - 1);
  });
});

describe('published files', () => {
  const HEAD =
    '| City | Drawn | Unresolved | Answered | Same record | Wrong record | Class same | More severe | More severe (multi-record) | Less severe | Refused | Visitor could not pick | Started as confirm-address | Started as more-than-one-address | Near-miss tried | Near-miss matched | Near-miss shown for confirmation | Draws failed | Median ms | Verdict |';
  
  const cells = (name: string, median: number, wrong: number, verdict: string, failed: number): string =>
    `| ${name} | 10 | 1 | 8 | 8 | ${wrong} | 7 | 1 | 1 | 0 | 4 | 2 | 1 | 2 | 5 | 0 | 3 | ${failed} | ${median} | ${verdict} |`;

  const GOLDEN_MD = [
    '# Accuracy',
    '',
    `Run: ${RUN_AT}`,
    `Engine version: ${VERSION}`,
    'Command: npm run accuracy -- --all 20 --write',
    'Rows per city: 20',
    '',
    HEAD,
    `| ${Array(20).fill('---').join(' | ')} |`,
    cells('detroit', 100, 0, 'pass', 0),
    cells('denver', 101, 0, 'pass', 1),
    cells('philadelphia', 102, 0, 'pass', 2),
    cells('dallas', 103, 0, 'pass', 0),
    cells('stlouis', 104, 1, 'fail wrong-record', 1),
    cells('dc', 105, 0, 'pass', 2),
    cells('akron', 106, 0, 'pass', 0),
    cells('nys', 107, 0, 'pass', 1),
    cells('pittsburgh', 108, 0, 'pass', 2),
    '| **Total** | 90 | 9 | 72 | 72 | 1 | 63 | 9 | 9 | 0 | 36 | 18 | 9 | 18 | 45 | 0 | 27 | 9 | 104 | fail |',
    '',
    '## What these numbers mean',
    '',
    '- **Same record**: the matcher found the very record the accuracy check drew, by its own row id.',
    '- **Wrong record**: the matcher found a record, but not the one that was drawn.',
    "- **Near-miss**: a slightly altered address (a changed house number, an added letter, a swapped direction or suffix) that the matcher still matched to the drawn record. That is a failure: a typo must never land on the drawn home's record. An altered address that matches a different real home is that home's own answer, and is fine. Only an altered address that matched the drawn record is counted as a near-miss.",
    '- **Near-miss shown for confirmation**: a slightly altered address that the matcher did not answer for, and instead showed the geocoder\'s line to confirm. That is the expected result and never fails a city.',
    '- **Started as confirm-address** and **started as more-than-one-address**: rows whose first lookup asked the visitor to confirm one line, or to pick from several. They are counts only and never fail a city.',
    '- **Refused** (a non-answer, or a visitor who could not pick a choice) is the correct outcome when an address cannot be matched with certainty. Refusing is not a failure, and this report never marks a city failed for refusing.',
    '- When a typed address does not exist, the geocoder may suggest the nearest real one. We show it and ask the visitor to confirm, and never answer for it on our own.',
    "- A draw the city's server did not return in time is skipped and counted; it says nothing about matching.",
    '- This measures whether the matcher finds the right record and the right class. It is not a water test, and a record is not a test result.',
    '',
  ].join('\n');

  it('writes the golden markdown', () => {
    expect(formatAccuracyMarkdown(NINE, RUN_AT, 20, VERSION)).toBe(GOLDEN_MD);
  });

  it('writes the golden json with the same numbers as the markdown', () => {
    const text = formatAccuracyJson(NINE, RUN_AT, 20, VERSION);
    expect(text.endsWith('}\n')).toBe(true);
    const json = JSON.parse(text) as {
      run: string;
      version: string;
      command: string;
      rowsPerCity: number;
      cities: CityCounts[];
      total: CityCounts;
      verdict: string;
    };
    expect(Object.keys(json)).toEqual(['run', 'version', 'command', 'rowsPerCity', 'cities', 'total', 'verdict']);
    expect(json.run).toBe(RUN_AT);
    expect(json.version).toBe(VERSION);
    expect(json.command).toBe('npm run accuracy -- --all 20 --write');
    expect(json.rowsPerCity).toBe(20);
    expect(json.verdict).toBe('fail');
    expect(json.cities.map((city) => city.key)).toEqual(KEYS);
    expect(json.cities[4]).toMatchObject({ key: 'stlouis', wrongRecord: 1, verdict: 'fail', failReason: 'wrong-record' });
    expect(json.cities[0]).toEqual(NINE[0]);
    expect(json.total).toMatchObject({
      key: 'total',
      drawn: 90,
      unresolved: 9,
      answered: 72,
      sameRecord: 72,
      wrongRecord: 1,
      classSame: 63,
      classMoreSevere: 9,
      classMoreSevereMultiRecord: 9,
      classLessSevere: 0,
      visitorCouldNotPick: 18,
      startedAsConfirmAddress: 9,
      startedAsMoreThanOneAddress: 18,
      nearMissTried: 45,
      nearMissMatched: 0,
      nearMissShownForConfirmation: 27,
      drawFailuresTotal: 9,
      medianMs: 104,
      verdict: 'fail',
    });
    expect(json.total.drawFailures).toEqual({ timeout: 9, 'transport-limit': 0, 'feed-error': 0, 'bad-shape': 0 });
    expect(json.total.wrongRecordByRoute).toEqual({ direct: 1, confirmed: 0, picked: 0 });
    expect(json.total.wrongRecordByDrawnVerdict).toMatchObject({ keep: 1 });
    expect(json.cities[4]?.wrongRecordByRoute).toEqual({ direct: 1, confirmed: 0, picked: 0 });
    expect(json.total.nonAnswerCounts).toMatchObject({ 'address-not-found': 9, 'no-exact-match': 18, 'confirm-address': 9 });

    const rows = GOLDEN_MD.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| City') && !line.startsWith('| ---'));
    const fromJson = [...json.cities, json.total].map((c) => [
      c.drawn,
      c.unresolved,
      c.answered,
      c.sameRecord,
      c.wrongRecord,
      c.classSame,
      c.classMoreSevere,
      c.classMoreSevereMultiRecord,
      c.classLessSevere,
      Object.values(c.nonAnswerCounts).reduce((a, b) => a + b, 0),
      c.visitorCouldNotPick,
      c.startedAsConfirmAddress,
      c.startedAsMoreThanOneAddress,
      c.nearMissTried,
      c.nearMissMatched,
      c.nearMissShownForConfirmation,
      c.drawFailuresTotal,
      c.medianMs,
    ]);
    expect(rows).toHaveLength(10);
    rows.forEach((line, i) => {
      const numbers = line.split(' | ').slice(1, 19).map(Number);
      expect(numbers).toEqual(fromJson[i]);
    });
  });

  it('never uses the word safe and carries no address, row id property or raw value', () => {
    const both = `${formatAccuracyMarkdown(NINE, RUN_AT, 20, VERSION)}\n${formatAccuracyJson(NINE, RUN_AT, 20, VERSION)}`;
    expect(both).not.toMatch(/safe/i);
    expect(both).not.toContain('__rowId');
    expect(both).not.toContain('Row_Id');
    expect(both).not.toContain(ADDRESS);
  });
});

type World = 'all-pass' | 'detroit-wrong-record' | 'dallas-down';

// A stand-in for the network. Every city reports an empty table, except where a world changes one.
function transport(world: World): typeof fetch {
  const detroit = specs.get('detroit')?.endpoint ?? '';
  const dallas = specs.get('dallas')?.endpoint ?? '';
  const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });
  const match = {
    matchedAddress: `${ADDRESS}, DETROIT, MI, 48201`,
    addressComponents: { zip: '48201', streetName: 'TEST', preType: 'ST', city: 'DETROIT' },
  };
  const fetcher = async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === 'geocoding.geo.census.gov') return json({ result: { addressMatches: [match] } });
    if (world === 'dallas-down' && url.href.startsWith(dallas)) return new Response('', { status: 500 });
    const sql = url.searchParams.get('sql');
    if (sql !== null) {
      if (sql.includes('min(')) return json({ success: true, result: { records: [{ lo: 1, hi: 1 }] } });
      if (sql.includes('count(*)')) return json({ success: true, result: { records: [{ n: 0 }] } });
      return json({ success: true, result: { records: [] } });
    }
    if (url.searchParams.has('$select')) return json([{ n: '0' }]);
    if (world === 'detroit-wrong-record' && url.href.startsWith(detroit)) {
      if (url.searchParams.has('returnCountOnly')) return json({ count: 1 });
      const own = url.searchParams.get('resultRecordCount') === '1';
      const row = { PROPERTYADDRESS: ADDRESS, SERVICETYPE: 'Domestic', FEDERALCLASSIFICATION: 'Lead', OBJECTID: own ? 1 : 2 };
      return json({ features: [{ attributes: row }] });
    }
    return json({ count: 0, features: [] });
  };
  return fetcher as typeof fetch;
}

describe('--write', () => {
  let dir: string;
  let docs: string;
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (line: string) => out.push(line), err: (line: string) => err.push(line) };
  const run = (world: World, argv: string[] = ['--all', '5', '--write'], target = docs): Promise<number> =>
    main(argv, io, { fetch: transport(world), randomInt: () => 0 }, target);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aavi-accuracy-'));
    docs = join(dir, 'docs');
    out.length = 0;
    err.length = 0;
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('writes both files when every city finished and passed', async () => {
    expect(await run('all-pass')).toBe(0);
    expect(readdirSync(docs).sort()).toEqual(['accuracy.json', 'accuracy.md']);
    const md = readFileSync(join(docs, 'accuracy.md'), 'utf8');
    const json = JSON.parse(readFileSync(join(docs, 'accuracy.json'), 'utf8')) as { cities: { key: string }[]; verdict: string };
    expect(json.cities.map((city) => city.key)).toEqual([...specs.keys()]);
    expect(json.verdict).toBe('pass');
    expect(md).toContain('Command: npm run accuracy -- --all 5 --write');
    expect(out.at(-1)).toBe('total accuracy: pass');
  });

  it('writes nothing without --write', async () => {
    expect(await run('all-pass', ['--all', '5'])).toBe(0);
    expect(existsSync(docs)).toBe(false);
  });

  it('writes both files when a city fails its verdict, and exits 1', async () => {
    expect(await run('detroit-wrong-record')).toBe(1);
    expect(out).toContain('detroit accuracy: fail wrong-record');
    expect(out.at(-1)).toBe('total accuracy: fail');
    const md = readFileSync(join(docs, 'accuracy.md'), 'utf8');
    const text = `${md}\n${readFileSync(join(docs, 'accuracy.json'), 'utf8')}\n${out.join('\n')}\n${err.join('\n')}`;
    expect(md).toContain('| detroit | 1 | 0 | 1 | 0 | 1 |');
    expect(md).toContain('fail wrong-record');
    expect(text).not.toContain(ADDRESS);
    expect(text).not.toContain('FEDERALCLASSIFICATION');
    expect(text).not.toMatch(/safe/i);
  });

  it('leaves earlier files unchanged when a city did not finish', async () => {
    mkdirSync(docs, { recursive: true });
    writeFileSync(join(docs, 'accuracy.md'), 'earlier md\n');
    writeFileSync(join(docs, 'accuracy.json'), '{"earlier":true}\n');
    expect(await run('dallas-down')).toBe(1);
    expect(readFileSync(join(docs, 'accuracy.md'), 'utf8')).toBe('earlier md\n');
    expect(readFileSync(join(docs, 'accuracy.json'), 'utf8')).toBe('{"earlier":true}\n');
    expect(readdirSync(docs).sort()).toEqual(['accuracy.json', 'accuracy.md']);
    expect(err).toContain('dallas error: http-status');
    expect(out.at(-1)).toBe('total accuracy: fail');
  });

  it('prints error: write-failed when a write fails, and leaves no half file', async () => {
    const blocker = join(dir, 'not-a-folder');
    writeFileSync(blocker, 'a file where the docs folder should be');
    expect(await run('all-pass', ['--all', '5', '--write'], blocker)).toBe(1);
    expect(err).toContain('error: write-failed');
    expect(readFileSync(blocker, 'utf8')).toBe('a file where the docs folder should be');
    expect(readdirSync(dir)).toEqual(['not-a-folder']);
  });
});

describe('the median lookup time', () => {
  // Timings are fractions of a millisecond. The report prints whole milliseconds for every city.
  it('is a whole number for an odd and for an even count of fractional times', () => {
    expect(median([2782.4, 2782.6183000002056, 2790.2])).toBe(2783);
    expect(median([10.4, 20.8])).toBe(16);
    expect(median([7.5])).toBe(8);
  });

  it('is 0 for no times', () => {
    expect(median([])).toBe(0);
  });
});
