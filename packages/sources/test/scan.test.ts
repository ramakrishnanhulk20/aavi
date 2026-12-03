// Static scans of src and scripts. Does not cover runtime behaviour: it reads text,
// so it shows only that a thing is absent or defined once. Comments are removed first.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../scripts/buildings.js';
import { specs } from '../src/specs.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import { buildingFormProblems, buildingForms } from './helpers/registryChecks.js';

interface Scanned {
  rel: string;
  code: string;
  strings: string[];
}

// Splits a TypeScript file into code with comments blanked out and the list of
// string literals. It tracks quote state so that "//" inside a URL is not a comment.
function scan(text: string): { code: string; strings: string[] } {
  let code = '';
  const strings: string[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    const next = text[i + 1];
    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1;
      const literal = text.slice(i, j + 1);
      strings.push(literal);
      code += literal;
      i = j + 1;
    } else {
      code += c;
      i++;
    }
  }
  return { code, strings };
}

function load(dir: string): Scanned[] {
  const root = PACKAGE_FOLDER;
  return readdirSync(join(root, dir))
    .filter((name) => name.endsWith('.ts'))
    .sort()
    .map((name) => {
      const { code, strings } = scan(readFileSync(join(root, dir, name), 'utf8'));
      return { rel: `${dir}/${name}`, code, strings };
    });
}

const SRC = [...load('src'), ...load('src/dialects')];
const SCRIPTS = load('scripts');
const ALL = [...SRC, ...SCRIPTS];

function filesMatching(files: Scanned[], pattern: RegExp): string[] {
  return files.filter((f) => pattern.test(f.code)).map((f) => f.rel);
}

function definitionCount(name: string): number {
  const pattern = new RegExp(`(?:function\\s*\\*?\\s+|(?:const|let|var)\\s+)${name}\\b`, 'g');
  return ALL.reduce((sum, f) => sum + (f.code.match(pattern)?.length ?? 0), 0);
}

describe('static scans', () => {
  it('finds the files it is meant to scan', () => {
    expect(SRC.length).toBeGreaterThan(5);
    expect(SCRIPTS.length).toBeGreaterThan(0);
  });

  it('exactly one definition of classify and of the normalizer', () => {
    for (const name of ['classify', 'overallClass', 'quoteLiteral', 'quoteRowId', 'asciiUpper', 'splitMatched']) {
      expect({ name, count: definitionCount(name) }).toEqual({ name, count: 1 });
    }
  });

  it('no class literal outside types and classify', () => {
    // sources/detroit.json is data and is not scanned here.
    const allowed = new Set(['src/types.ts', 'src/classify.ts']);
    const offenders = ALL.filter((f) => !allowed.has(f.rel))
      .filter((f) => f.strings.some((s) => /non-lead|galvanized-requiring-replacement/.test(s)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it('lookup.ts, confirm.ts and answer.ts contain no Date call', () => {
    for (const rel of ['src/lookup.ts', 'src/confirm.ts', 'src/answer.ts']) {
      const file = SRC.find((f) => f.rel === rel);
      expect(file, rel).toBeDefined();
      expect(file?.code, rel).not.toMatch(/\bDate\b/);
    }
  });

  it('scans asof.ts, parts.ts and specs.ts', () => {
    for (const rel of ['src/asof.ts', 'src/parts.ts', 'src/specs.ts']) {
      expect(SRC.map((f) => f.rel), rel).toContain(rel);
    }
  });

  it('every file in sources/ is registered in src/specs.ts, and every entry has a file', () => {
    const files = readdirSync(join(PACKAGE_FOLDER, 'sources'))
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length))
      .sort();
    expect(files.length).toBeGreaterThan(0);
    expect([...specs.keys()].sort()).toEqual(files);
  });

  it('asof.ts never reads the clock', () => {
    const file = SRC.find((f) => f.rel === 'src/asof.ts');
    expect(file).toBeDefined();
    const code = file?.code ?? '';
    expect(code).not.toMatch(/\bDate\s*\.\s*now\b/);
    expect(code).not.toMatch(/\bnew\s+Date\s*\(\s*\)/);
    expect(code).not.toMatch(/\bdeps\s*\.\s*now\b|\bnow\s*\(\s*\)/);
  });

  it('only asof.ts makes a Date among the new files', () => {
    for (const rel of ['src/parts.ts', 'src/specs.ts']) {
      const file = SRC.find((f) => f.rel === rel);
      expect(file?.code, rel).not.toMatch(/\bDate\b/);
    }
  });

  it('no second upper-casing helper in src or scripts', () => {
    expect(filesMatching(ALL, /\btoUpperCase\b|\btoLocaleUpperCase\b/)).toEqual([]);
  });

  it('sample code contains no file-writing call', () => {
    const sampleFiles = ALL.filter((f) => f.rel === 'src/sample.ts' || f.rel === 'scripts/sample.ts');
    expect(sampleFiles.map((f) => f.rel)).toEqual(['src/sample.ts', 'scripts/sample.ts']);
    const writing = /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|writeSync)\b/;
    for (const f of sampleFiles) expect(f.code, f.rel).not.toMatch(writing);
  });

  it('scripts import from src/index', () => {
    const needsIndex = SCRIPTS.filter((f) => /\b(?:census|lookup)\.ts$/.test(f.rel));
    expect(needsIndex.length).toBe(2);
    for (const f of needsIndex) {
      expect(f.code, f.rel).toMatch(/from\s+'\.\.\/src\/index\.js'/);
    }
    // The generator runs before the build and must not depend on the registry it writes. Its
    // only "from '...'" text outside node: modules is the template of the file it emits.
    const generator = 'scripts/gen-registry.ts';
    // Every script import of package code goes through ../src/ or a sibling script.
    for (const f of SCRIPTS.filter((s) => s.rel !== generator)) {
      for (const m of f.code.matchAll(/from\s+'([^']+)'/g)) {
        const target = m[1] as string;
        expect(/^(node:|\.\.\/src\/|\.\/)/.test(target), `${f.rel} imports ${target}`).toBe(true);
      }
    }
  });

  it('every fetch call is inside net.ts, and every URL base is GEOCODER_URL, spec.endpoint, url or the EPA constant', () => {
    const outside = ALL.filter((f) => f.rel !== 'src/net.ts');
    expect(filesMatching(outside, /(?<![A-Za-z])fetch\s*\(|\bdoFetch\b/)).toEqual([]);
    expect(filesMatching(outside, /\bguardedFetch\b/)).toEqual([]);

    // Every network helper call outside net.ts passes a GEOCODER_URL template, a spec.endpoint template,
    // `url`, or the one EPA constant (bare or in a template).
    for (const f of outside) {
      for (const m of f.code.matchAll(/\bguardedJson\(\s*([^,)]*)/g)) {
        const arg = (m[1] as string).trim();
        const allowed = /^`\$\{GEOCODER_URL\}|^`\$\{spec\.endpoint\}|^url$|^EPA_WATER_BOUNDARY_URL$|^`\$\{EPA_WATER_BOUNDARY_URL\}/;
        expect(allowed.test(arg), `${f.rel}: ${arg}`).toBe(true);
      }
    }
    // Every `url` handed to the helper is built from spec.endpoint, in the dialect files.
    const arcgis = SRC.find((f) => f.rel === 'src/dialects/arcgis.ts');
    expect(arcgis?.code).toMatch(/`\$\{spec\.endpoint\}\/query\?/);

    // The only absolute URLs written in code are the EPA constant and the geocoder constant, in scan order.
    const absolute = ALL.flatMap((f) => f.strings.filter((s) => /https?:\/\//.test(s)).map((s) => `${f.rel}: ${s}`));
    expect(absolute).toEqual([
      expect.stringMatching(/^src\/epa\.ts: '(https:\/\/services\.arcgis\.com\/)/),
      expect.stringMatching(/^src\/geocode\.ts: '(https:\/\/geocoding\.geo\.census\.gov\/)/),
    ]);
  });

  it('no TLS-disable setting exists in source or scripts', () => {
    for (const word of ['rejectUnauthorized', 'NODE_TLS_REJECT_UNAUTHORIZED', 'dispatcher', 'Agent']) {
      const pattern = word === 'Agent' ? /\bAgent\b/ : new RegExp(word);
      expect({ word, files: filesMatching(ALL, pattern) }).toEqual({ word, files: [] });
    }
  });

  it('imports no third-party HTTP client', () => {
    const clients = /^(axios|undici|node-fetch|got|superagent|request|ky|cross-fetch|isomorphic-fetch|needle|http|https|node:https?|node:http2|http2)$/;
    for (const f of ALL) {
      const specifiers = [...f.code.matchAll(/(?:from|import|require\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
      for (const s of specifiers) expect(clients.test(s), `${f.rel} imports ${s}`).toBe(false);
    }
  });

  it('contains no website, database or agent code, and no other-city or EPA boundary words outside src/epa.ts', () => {
    const forbiddenImports =
      /^(next|react|react-dom|express|fastify|koa|hono|pg|postgres|mysql2?|sqlite3|better-sqlite3|mongodb|mongoose|redis|ioredis|@prisma\/client|drizzle-orm|knex|@vercel\/.+|ai|openai|@anthropic-ai\/.+|langchain)$/;
    for (const f of ALL) {
      const specifiers = [...f.code.matchAll(/(?:from|import|require\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
      for (const s of specifiers) expect(forbiddenImports.test(s), `${f.rel} imports ${s}`).toBe(false);
    }
    const words = /\b(?:Pittsburgh|Chicago|Newark|Milwaukee|Cleveland|Crew\s*App|aavi-watch)\b|water\s*system\s*boundar/i;
    const acronyms = /\b(?:EPA|SODA|SDWIS)\b/;
    const found = (text: string): boolean => words.test(text) || acronyms.test(text);
    // Pittsburgh is a registered city: specs.ts imports its data file and the fixture recorder
    // names its public building, and buildings.ts lists one public building per registered city. No other city name is allowed anywhere.
    const pittsburghHomes = new Set(['src/specs.ts', 'scripts/record-fixtures.ts', 'scripts/buildings.ts']);
    const stripPittsburgh = (f: Scanned): string => (pittsburghHomes.has(f.rel) ? f.code.replace(/pittsburgh/gi, '') : f.code);
    // src/registry.generated.ts is git-ignored and built from the spec files, so it names whatever cities those files hold.
    const scanned = ALL.filter((f) => f.rel !== 'src/registry.generated.ts');
    // src/epa.ts is the one file that reads the EPA water system boundary layer, so it names EPA and its words.
    const epaHome = 'src/epa.ts';
    expect(scanned.filter((f) => f.rel !== epaHome && found(stripPittsburgh(f))).map((f) => f.rel)).toEqual([]);
    expect(filesMatching(scanned, /\bPittsburgh\b/i).filter((rel) => !pittsburghHomes.has(rel))).toEqual([]);
  });

  it('the CKAN name appears only where the dialect is named or read', () => {
    // The dialect value is data in the spec files and the one place a spec picks a reader.
    // Any other file naming it would mean dialect behaviour has leaked out of src/dialects.
    const allowed = new Set([
      'src/types.ts',
      'src/spec.ts',
      'src/specs.ts',
      'src/dialects/ckan.ts',
      'src/feed.ts',
      'src/where.ts',
      'src/quote.ts',
      'src/sample.ts',
      'src/index.ts',
      'src/asof.ts',
      'scripts/record-fixtures.ts',
    ]);
    const offenders = ALL.filter((f) => /\bckan\b/i.test(f.code) && !allowed.has(f.rel)).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it('no file in src imports node:fs or node:path', () => {
    // Static imports, re-exports, dynamic import() and require(), with or without the node: prefix
    // and with subpaths such as fs/promises or path/posix. scripts/ and test/ are not scanned.
    const specifierPattern = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*(['"`])([^'"`]+)\1/g;
    const forbidden = /^(?:node:)?(?:fs|path)(?:\/.*)?$/;
    const offenders = SRC.flatMap((f) =>
      [...f.code.matchAll(specifierPattern)]
        .map((m) => m[2] as string)
        .filter((s) => forbidden.test(s))
        .map((s) => `${f.rel} imports ${s}`),
    );
    expect(offenders).toEqual([]);
  });

  it('only classify.ts and census.ts call classify(', () => {
    const outside = SRC.filter((f) => f.rel !== 'src/classify.ts' && f.rel !== 'src/census.ts');
    expect(filesMatching(outside, /\bclassify\s*\(/)).toEqual([]);
  });

  it('no script calls classify(', () => {
    expect(filesMatching(SCRIPTS, /\bclassify\s*\(/)).toEqual([]);
  });

  it('gate.ts and prove.ts exist and never call classify(', () => {
    for (const rel of ['scripts/gate.ts', 'scripts/prove.ts']) {
      const file = SCRIPTS.find((f) => f.rel === rel);
      expect(file, rel).toBeDefined();
      expect(file?.code, rel).not.toMatch(/\bclassify\s*\(/);
    }
    // The rule for src still holds with the new scripts present.
    const outside = ALL.filter((f) => !['src/classify.ts', 'src/census.ts'].includes(f.rel));
    expect(filesMatching(outside, /\bclassify\s*\(/)).toEqual([]);
  });

  it('no file under scripts holds a full building address as one text literal', () => {
    const forms = buildingForms(BUILDINGS);
    expect(forms.length).toBe(3 * Object.keys(BUILDINGS).length);
    expect(buildingFormProblems(BUILDINGS)).toEqual([]);
    const normal = (s: string): string => s.replace(/\s+/g, ' ').toLowerCase();
    const hits = SCRIPTS.flatMap((f) =>
      f.strings.filter((s) => forms.some((a) => normal(s).includes(normal(a)))).map((s) => `${f.rel}: ${s}`),
    );
    expect(hits).toEqual([]);
  });

  it('accuracy.ts calls classify( never and classifyRecord( once, for the drawn row only', () => {
    const file = SCRIPTS.find((f) => f.rel === 'scripts/accuracy.ts');
    expect(file).toBeDefined();
    const code = file?.code ?? '';
    expect(code).not.toMatch(/\bclassify\s*\(/);
    expect(code.match(/\bclassifyRecord\s*\(/g)?.length).toBe(1);
    expect(code).toMatch(/\bclassifyRecord\s*\(\s*row\s*,\s*spec\s*\)/);
    expect(code).toMatch(/\bconst\s+row\s*=\s*drawn\.row\b/);
  });

  it('no file holding lookup, confirm or answer code reads a clock', () => {
    const clock = /\bDate\b|\bperformance\b|\bnow\b|\bhrtime\b|\bsetTimeout\b|\bsetInterval\b/;
    for (const rel of ['src/lookup.ts', 'src/confirm.ts', 'src/answer.ts']) {
      const file = SRC.find((f) => f.rel === rel);
      expect(file, rel).toBeDefined();
      expect(file?.code, rel).not.toMatch(clock);
    }
  });

  it('sameLine is defined once, in address.ts, and holds no table of street types or directions', () => {
    expect(definitionCount('sameLine')).toBe(1);
    const address = SRC.find((f) => f.rel === 'src/address.ts');
    expect(address?.code).toMatch(/export\s+function\s+sameLine\b/);
    const read = (name: string): string => {
      const start = address?.code.search(new RegExp(`function\\s+${name}\\b`)) ?? -1;
      expect(start, name).toBeGreaterThanOrEqual(0);
      const end = address?.code.indexOf('\n}', start) ?? -1;
      return address?.code.slice(start, end + 2) ?? '';
    };
    const body = read('sameLine') + read('foldLine');
    expect(body).not.toMatch(/\b(?:STREET|AVENUE|ROAD|BOULEVARD|DRIVE|LANE|COURT|PLACE|NORTH|SOUTH|EAST|WEST)\b/i);
    expect(body).not.toMatch(/\b(?:ST|AVE|RD|BLVD|DR|LN|CT|PL|NW|NE|SW|SE)\b['"`]/i);
    expect(body).not.toMatch(/\bnew\s+(?:Map|Set)\b|\[\s*['"`]/);
    // Its only rewriting is the four steps: upper-case, commas to spaces, one space per run, trim.
    expect(body.match(/\.replace\(/g)?.length).toBe(2);
  });

  it('rowPasses is the only row-against-address comparison', () => {
    expect(definitionCount('rowPasses')).toBe(1);
    expect(SRC.find((f) => f.rel === 'src/confirm.ts')?.code).toMatch(/export\s+async\s+function\s+rowPasses\b/);
    // Calls: confirm.ts inside confirmCandidates, and the accuracy script for its Choices.
    expect(filesMatching(SRC, /\browPasses\s*\(/)).toEqual(['src/confirm.ts']);
    expect(filesMatching(SCRIPTS, /\browPasses\s*\(/)).toEqual(['scripts/accuracy.ts']);
    // The two field comparisons that rowPasses reads are called nowhere else in src, and not by accuracy.ts.
    const outside = ALL.filter((f) => f.rel !== 'src/confirm.ts' && f.rel !== 'scripts/record-fixtures.ts');
    expect(filesMatching(outside, /\b(?:checkTown|checkZip)\s*\(/)).toEqual([]);
    const accuracy = SCRIPTS.find((f) => f.rel === 'scripts/accuracy.ts');
    expect(accuracy?.code).not.toMatch(/\b(?:checkTown|checkZip|rowQuery)\b/);
    // The only comparison of a Geocoder match against a target text sits in confirm.ts.
    expect(filesMatching(ALL.filter((f) => f.rel !== 'src/confirm.ts'), /\bmatchedAddress\s*[!=]==\s*(?![\s'"`]|undefined|null)/)).toEqual([]);
  });

  it('the wrong-record line reuses rowPasses verdicts and copies no row test', () => {
    // The line reads the verdicts in the Matched_Result. It never calls the row test or its parts.
    const accuracy = SCRIPTS.find((f) => f.rel === 'scripts/accuracy.ts');
    const code = accuracy?.code ?? '';
    const start = code.search(/function\s+buildWrongRecordLine\b/);
    expect(start).toBeGreaterThanOrEqual(0);
    const body = code.slice(start, code.indexOf('\n}', start) + 2);
    expect(body).not.toMatch(/\b(?:rowPasses|confirmCandidates|checkTown|checkZip|rowQuery|geocode|sameLine)\s*\(/);
    expect(body).toMatch(/\.diagnostics\b/);
    expect(code.match(/\browPasses\s*\(/g)?.length).toBe(1);
  });

  it('queryRowById is defined in feed.ts and called only from the wrong-record step of accuracy.ts', () => {
    expect(definitionCount('queryRowById')).toBe(1);
    expect(SRC.find((f) => f.rel === 'src/feed.ts')?.code).toMatch(/export\s+async\s+function\s+queryRowById\b/);
    const callers = filesMatching(
      ALL.filter((f) => f.rel !== 'src/feed.ts'),
      /\bqueryRowById\s*\(/,
    );
    expect(callers).toEqual(['scripts/accuracy.ts']);
    expect(filesMatching(SRC, /\bqueryRowById\s*\(/)).toEqual(['src/feed.ts']);
    const code = SCRIPTS.find((f) => f.rel === 'scripts/accuracy.ts')?.code ?? '';
    expect(code.match(/\bqueryRowById\s*\(/g)?.length).toBe(1);
    const start = code.search(/function\s+buildWrongRecordLine\b/);
    const end = code.indexOf('\n}', start);
    const call = code.search(/\bqueryRowById\s*\(/);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(call > start && call < end).toBe(true);
    // buildWrongRecordLine runs only in the wrong-record branch of runAccuracy.
    expect(code.match(/\bbuildWrongRecordLine\s*\(/g)?.length).toBe(2);
    const branch = code.indexOf("outcome === 'wrong-record'");
    const use = code.search(/await\s+buildWrongRecordLine\s*\(/);
    const nextBranch = code.indexOf("outcome !== 'unresolved'", branch);
    expect(branch).toBeGreaterThanOrEqual(0);
    expect(use > branch && use < nextBranch).toBe(true);
  });

  it('no Row_Verdict word appears in an Answer or a Non_Answer', () => {
    const words = [
      'keep',
      'drop-town-differs',
      'drop-zip-differs',
      'drop-geocodes-elsewhere',
      'unconfirmed-town-unusable',
      'unconfirmed-zip-unusable',
      'unconfirmed-address-unusable',
      'unconfirmed-geocoder-matches-not-one',
    ];
    const holdsWord = (f: Scanned): boolean => f.strings.some((s) => words.includes(s.slice(1, -1)));
    // confirm.ts makes the words. lookup.ts holds one as the default of a candidate's diagnostic.
    expect(SRC.filter(holdsWord).map((f) => f.rel)).toEqual(['src/confirm.ts', 'src/lookup.ts']);
    // The Answer is built in answer.ts and typed in types.ts. Neither reads a verdict or the diagnostics.
    for (const rel of ['src/answer.ts', 'src/types.ts']) {
      expect(SRC.find((f) => f.rel === rel)?.code, rel).not.toMatch(/\b(?:verdicts?|diagnostics|RowVerdict)\b/);
    }
    const lookupCode = SRC.find((f) => f.rel === 'src/lookup.ts')?.code ?? '';
    const read = (name: string): string => {
      const start = lookupCode.search(new RegExp(`function\\s+${name}\\b`));
      expect(start, name).toBeGreaterThanOrEqual(0);
      return lookupCode.slice(start, lookupCode.indexOf('\n}', start) + 2);
    };
    // A Non_Answer has one property, its state. lookup passes the kept rows on and never the diagnostics.
    expect(read('nonAnswer')).toMatch(/Object\.freeze\(\s*\{\s*state\s*\}\s*\)/);
    for (const name of ['nonAnswer', 'choicesResult', 'lookup']) {
      expect(read(name), name).not.toMatch(/\b(?:verdicts?|diagnostics)\b/);
    }
    // The verdict in lookup.ts sits only inside the diagnostics of a Matched_Result.
    const verdictUses = [...lookupCode.matchAll(/\bverdicts?\b/g)].map((m) => m.index ?? 0);
    const diagStart = lookupCode.search(/const\s+candidates\s*=\s*feed\.rows\.map/);
    const diagEnd = lookupCode.indexOf('return { state: \'matched\'', diagStart);
    const declared = lookupCode.search(/interface\s+CandidateDiagnostic\b/);
    expect(verdictUses.length).toBeGreaterThan(0);
    for (const at of verdictUses) {
      const inDiagnostics = at > diagStart && at < diagEnd;
      const inInterface = at > declared && at < lookupCode.indexOf('}', declared);
      expect(inDiagnostics || inInterface, `verdict at ${at}`).toBe(true);
    }
  });

  it('asOfFromValue is defined once in asof.ts and used by answer.ts', () => {
    expect(definitionCount('asOfFromValue')).toBe(1);
    const asof = SRC.find((f) => f.rel === 'src/asof.ts');
    expect(asof?.code).toMatch(/export\s+function\s+asOfFromValue\b/);
    const answer = SRC.find((f) => f.rel === 'src/answer.ts');
    expect(answer?.code).toMatch(/\basOfFromValue\s*\(/);
  });

  it('feed.ts has exactly one guardedJson call', () => {
    const feed = SRC.find((f) => f.rel === 'src/feed.ts');
    expect(feed).toBeDefined();
    expect(feed?.code.match(/\bguardedJson\s*\(/g)?.length).toBe(1);
  });

  it('dialect files hold request text and reply reading only', () => {
    const ten = ['candidateUrl', 'readCandidates', 'groupedUrl', 'readGroups', 'countUrl', 'readCount', 'addressAtUrl', 'readAddressAt', 'recordDateUrl', 'readRecordDate'];
    const dialects = SRC.filter((f) => f.rel.startsWith('src/dialects/'));
    expect(dialects.map((f) => f.rel)).toEqual(['src/dialects/arcgis.ts', 'src/dialects/ckan.ts', 'src/dialects/socrata.ts']);
    for (const f of dialects) {
      expect(f.code, f.rel).not.toMatch(/\bguardedJson\b/);
      expect(f.code, f.rel).toMatch(/export\s+function\s+filterStyle\b/);
      expect(f.code, f.rel).not.toMatch(/\bappToken\b/);
      const specifiers = [...f.code.matchAll(/(?:from|import|require\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
      for (const s of specifiers) expect(/(^|\/)net(\.js)?$/.test(s), `${f.rel} imports ${s}`).toBe(false);
      const exported = [...f.code.matchAll(/export\s+function\s+(\w+)/g)].map((m) => m[1] as string).filter((n) => ten.includes(n));
      expect({ rel: f.rel, names: exported.sort() }).toEqual({ rel: f.rel, names: [...ten].sort() });
    }
  });

  it('ckan.ts imports no other dialect, holds no absolute URL and no fetch', () => {
    const ckan = SRC.find((f) => f.rel === 'src/dialects/ckan.ts');
    expect(ckan).toBeDefined();
    const specifiers = [...(ckan?.code ?? '').matchAll(/(?:from|import|require\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
    for (const s of specifiers) expect(/(^|\/)(arcgis|socrata)(\.js)?$/.test(s), `ckan.ts imports ${s}`).toBe(false);
    expect(ckan?.strings.filter((s) => /https?:\/\//.test(s))).toEqual([]);
    expect(ckan?.code).not.toMatch(/\bfetch\b/);
  });

  it('where.ts calls quoteLiteral once, inside the quote helper', () => {
    const where = SRC.find((f) => f.rel === 'src/where.ts');
    expect(where).toBeDefined();
    const code = where?.code ?? '';
    expect(code.match(/\bquoteLiteral\s*\(/g)?.length).toBe(1);
    const start = code.indexOf('function quote(');
    const end = code.indexOf('\n}', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(code.slice(start, end)).toMatch(/\bquoteLiteral\s*\(/);
  });

  it('no SQL template in a dialect file holds a semicolon, a block comment or a line comment', () => {
    // A quoted value is refused for these in quote.ts and the ckan filter. The templates
    // are the other way text could reach the server, so they must not carry them either.
    // The two-hyphen string in ckan.ts is the refusal test, a plain string and not a template.
    const dialects = SRC.filter((f) => f.rel.startsWith('src/dialects/'));
    const hits = dialects.flatMap((f) =>
      f.strings
        .filter((s) => s.startsWith('`') && /\b(?:SELECT|FROM)\b/.test(s) && /;|\/\*|--/.test(s))
        .map((s) => `${f.rel}: ${s}`),
    );
    expect(hits).toEqual([]);
  });

  it('every package script that runs a built script sets ipv4first right after node', () => {
    // The Census geocoder is unreachable over IPv6 from some hosts, so name lookup must prefer IPv4.
    const pkg = JSON.parse(readFileSync(join(PACKAGE_FOLDER, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    const running = Object.entries(pkg.scripts).filter(([, cmd]) => /dist\/scripts\//.test(cmd) && /\bnode\b/.test(cmd));
    expect(running.length).toBeGreaterThan(0);
    for (const [name, cmd] of running) {
      expect(cmd, name).toMatch(/\bnode\s+--dns-result-order=ipv4first\b/);
    }
  });

  it('groupCap and timeoutFor are defined once, in feed.ts', () => {
    for (const name of ['groupCap', 'timeoutFor']) {
      expect({ name, count: definitionCount(name) }).toEqual({ name, count: 1 });
      const home = ALL.filter((f) => new RegExp('function\\s+' + name + '\\b').test(f.code)).map((f) => f.rel);
      expect(home).toEqual(['src/feed.ts']);
    }
  });

  it('groupTimeoutMs is read only in feed.ts and spec.ts, and MAX_GROUPS not in scripts', () => {
    // types.ts only declares the field.
    const readers = filesMatching(ALL, /\bgroupTimeoutMs\b/).filter((rel) => rel !== 'src/types.ts');
    expect(readers).toEqual(['src/feed.ts', 'src/spec.ts']);
    expect(filesMatching(SCRIPTS, /\bMAX_GROUPS\b/)).toEqual([]);
  });

  it('the app token header name appears only in feed.ts, and net.ts never reads appToken', () => {
    const header = /x-app-token/i;
    const inStrings = ALL.filter((f) => f.strings.some((s) => header.test(s))).map((f) => f.rel);
    expect(inStrings).toEqual(['src/feed.ts']);
    expect(filesMatching(ALL, header)).toEqual(['src/feed.ts']);
    const net = SRC.find((f) => f.rel === 'src/net.ts');
    expect(net).toBeDefined();
    expect(net?.code).not.toMatch(/\bappToken\b/);
  });

  it('no Date in src outside asof.ts, censusRow.ts and the census stamp, and no clock read in asof.ts', () => {
    // census.ts stamps its own run time and types.ts only names the Date type. Neither is a record date.
    // censusRow.ts reads the date of a daily count row.
    // feed.ts reads the clock only as a fallback for the 15 minute field-list cache window, never for a record date.
    // deadline.ts reads the clock only as the default of its now argument, to time a lookup budget, never a record date.
    const allowed = new Set(['src/asof.ts', 'src/census.ts', 'src/censusRow.ts', 'src/deadline.ts', 'src/feed.ts', 'src/types.ts']);
    expect(filesMatching(SRC.filter((f) => !allowed.has(f.rel)), /\bDate\b/)).toEqual([]);
  });

  it('scripts/record-fixtures.ts holds no full building address literal', () => {
    const file = SCRIPTS.find((f) => f.rel === 'scripts/record-fixtures.ts');
    expect(file).toBeDefined();
    const street = /\b\d{1,6}\s+(?:[NSEW]\s+)?[A-Za-z0-9.]+(?:\s+[A-Za-z0-9.]+){0,3}\s+(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Pkwy|Way|Ln|Lane|Ct|Court|Pl|Place)\b/i;
    const hits = (file?.strings ?? []).filter((s) => street.test(s));
    expect(hits).toEqual([]);
  });

  it('every numRuns in a property test is RUNS_HEAVY', () => {
    const offenders: string[] = [];
    for (const name of readdirSync(join(PACKAGE_FOLDER, 'test')).sort()) {
      if (!name.endsWith('.property.test.ts')) continue;
      const { code } = scan(readFileSync(join(PACKAGE_FOLDER, 'test', name), 'utf8'));
      for (const m of code.matchAll(/\bnumRuns\s*:\s*([^,}\n]*)/g)) {
        const value = (m[1] as string).trim();
        const heavyEnough = value === 'RUNS_HEAVY' || (/^\d[\d_]*$/.test(value) && Number(value.replaceAll('_', '')) >= 1000);
        if (!heavyEnough) offenders.push(`test/${name}: numRuns: ${value}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('no em-dash or to-do marker in src, scripts, test or the package.json files', () => {
    // Built from parts so this file does not contain what it forbids.
    const emDash = String.fromCodePoint(0x2014);
    const todo = new RegExp(['TO', 'DO'].join(''));
    const files: string[] = [];
    for (const dir of ['src', 'scripts', 'test']) {
      const walk = (rel: string): void => {
        for (const entry of readdirSync(join(PACKAGE_FOLDER, rel), { withFileTypes: true })) {
          const next = `${rel}/${entry.name}`;
          if (entry.isDirectory()) walk(next);
          else if (entry.name.endsWith('.ts')) files.push(next);
        }
      };
      walk(dir);
    }
    files.push('package.json', '../../package.json');
    const offenders: string[] = [];
    for (const rel of files.sort()) {
      const text = readFileSync(join(PACKAGE_FOLDER, rel), 'utf8');
      if (text.includes(emDash)) offenders.push(`${rel}: em-dash`);
      if (todo.test(text)) offenders.push(`${rel}: to-do marker`);
    }
    expect(offenders).toEqual([]);
  });

  it('uses none of safe, safer, safest, safely, safety or unsafe in user-facing strings', () => {
    const words = /\b(?:un)?safe(?:r|st|ly|ty)?\b/i;
    const hits = ALL.flatMap((f) => f.strings.filter((s) => words.test(s)).map((s) => `${f.rel}: ${s}`));
    expect(hits).toEqual([]);
    const spec = readFileSync(join(PACKAGE_FOLDER, 'sources', 'detroit.json'), 'utf8');
    expect(spec).not.toMatch(words);
  });
});
