// Static scans of src and scripts. Does not cover runtime behaviour: it reads text,
// so it shows only that a thing is absent or defined once. Comments are removed first.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../scripts/buildings.js';
import { specs } from '../src/specs.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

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
    // Every script import of package code goes through ../src/ or a sibling script.
    for (const f of SCRIPTS) {
      for (const m of f.code.matchAll(/from\s+'([^']+)'/g)) {
        const target = m[1] as string;
        expect(/^(node:|\.\.\/src\/|\.\/)/.test(target), `${f.rel} imports ${target}`).toBe(true);
      }
    }
  });

  it('every fetch call is inside net.ts, and every URL base is GEOCODER_URL or spec.endpoint', () => {
    const outside = ALL.filter((f) => f.rel !== 'src/net.ts');
    expect(filesMatching(outside, /(?<![A-Za-z])fetch\s*\(|\bdoFetch\b/)).toEqual([]);
    expect(filesMatching(outside, /\bguardedFetch\b/)).toEqual([]);

    // Every network helper call outside net.ts passes either a GEOCODER_URL template or `url`.
    for (const f of outside) {
      for (const m of f.code.matchAll(/\bguardedJson\(\s*([^,)]*)/g)) {
        const arg = (m[1] as string).trim();
        expect(/^`\$\{GEOCODER_URL\}|^`\$\{spec\.endpoint\}|^url$/.test(arg), `${f.rel}: ${arg}`).toBe(true);
      }
    }
    // Every `url` handed to the helper is built from spec.endpoint, in the dialect files.
    const arcgis = SRC.find((f) => f.rel === 'src/dialects/arcgis.ts');
    expect(arcgis?.code).toMatch(/`\$\{spec\.endpoint\}\/query\?/);

    // The only absolute URL written in code is the geocoder constant.
    const absolute = ALL.flatMap((f) => f.strings.filter((s) => /https?:\/\//.test(s)).map((s) => `${f.rel}: ${s}`));
    expect(absolute).toEqual([expect.stringMatching(/^src\/geocode\.ts: '(https:\/\/geocoding\.geo\.census\.gov\/)/)]);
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

  it('contains no website, database, other-city, EPA boundary or agent code', () => {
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
    expect(ALL.filter((f) => found(stripPittsburgh(f))).map((f) => f.rel)).toEqual([]);
    expect(filesMatching(ALL, /\bPittsburgh\b/i).filter((rel) => !pittsburghHomes.has(rel))).toEqual([]);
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
    const forms = Object.values(BUILDINGS).flatMap((b) => [
      `${b.number} ${b.typedStreet}`,
      `${b.number} ${b.typedStreet}, ${b.tail}`,
      `${b.number} ${b.typedStreet} ${b.tail}`,
    ]);
    expect(forms.length).toBe(27);
    const normal = (s: string): string => s.replace(/\s+/g, ' ').toLowerCase();
    const hits = SCRIPTS.flatMap((f) =>
      f.strings.filter((s) => forms.some((a) => normal(s).includes(normal(a)))).map((s) => `${f.rel}: ${s}`),
    );
    expect(hits).toEqual([]);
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

  it('no Date in src outside asof.ts and the census stamp, and no clock read in asof.ts', () => {
    // census.ts stamps its own run time and types.ts only names the Date type. Neither is a record date.
    const allowed = new Set(['src/asof.ts', 'src/census.ts', 'src/types.ts']);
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
