import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classify, classifyRecord, SEVERITY_ORDER, specs } from '@aavi/sources';
import type { Class, Part } from '@aavi/sources';
import { BUILDINGS, DEMO, buildingAddress } from '@aavi/sources/buildings';
import type { Building } from '@aavi/sources/buildings';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export interface ProveDeps {
  fetch?: typeof fetch;
}

type Json = Record<string, unknown>;

interface StepResult {
  pass: boolean;
  detail: string;
}

const USAGE = 'usage: npm run prove:live -- --base https://<domain>';

// One client's per-minute limits, from the Client_Limiter. The script stays under them and never retries.
const ROUTE_BUDGET: Readonly<Record<string, number>> = { lookup: 10, check: 5, count: 60, cities: 60 };
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const GET_TIMEOUT_MS = 20_000;
// The site's own lookup budget is 30 seconds, so a shorter wait would fail a slow but correct answer.
const POST_TIMEOUT_MS = 35_000;
const MIN_TOTAL = 200_000;
const CLASS_NAMES: readonly string[] = SEVERITY_ORDER;

// Upstream text can hold terminal escapes and bidirectional marks. Everything outside printable ASCII is
// written as a \u escape, so a reader sees the characters and the terminal never acts on them (C49).
export function printable(raw: unknown, max = 120): string {
  const text = typeof raw === 'string' ? raw : (JSON.stringify(raw) ?? 'undefined');
  const cut = Array.from(text).slice(0, max).join('');
  return cut.replace(/[^\u0020-\u007e]/gu, (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code > 0xffff
      ? `\\u{${code.toString(16)}}`
      : `\\u${code.toString(16).padStart(4, '0')}`;
  });
}

export type BaseResult = { ok: true; origin: string } | { ok: false };

// Only an https origin with no login, path, query or fragment is accepted (C49).
export function parseBase(value: unknown): BaseResult {
  if (typeof value !== 'string') return { ok: false };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false };
  }
  if (url.protocol !== 'https:') return { ok: false };
  if (url.username !== '' || url.password !== '') return { ok: false };
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') return { ok: false };
  return { ok: true, origin: url.origin };
}

function baseArg(argv: readonly string[]): unknown {
  if (argv.length === 2 && argv[0] === '--base') return argv[1];
  if (argv.length === 1 && argv[0]?.startsWith('--base=')) return argv[0].slice('--base='.length);
  return undefined;
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Json, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((k) => Object.hasOwn(value, k));
}

function isClassName(value: unknown): value is Class {
  return typeof value === 'string' && CLASS_NAMES.includes(value);
}

// Reads at most MAX_BODY_BYTES, so a huge or endless reply ends as a failed step.
async function readCapped(response: Response): Promise<string | null> {
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

type CallResult = { kind: 'json'; status: number; body: unknown } | { kind: 'failed'; why: string };

interface Caller {
  get: (path: string, route: string) => Promise<CallResult>;
  post: (path: string, route: string, body: Json) => Promise<CallResult>;
}

// The only place that touches the network. It sends no cookie, no key and no custom header,
// refuses redirects, and counts calls per route so one client's limits are never passed.
function makeCaller(origin: string, doFetch: typeof fetch): Caller {
  const used = new Map<string, number>();

  async function call(route: string, url: string, init: RequestInit, timeoutMs: number): Promise<CallResult> {
    const count = (used.get(route) ?? 0) + 1;
    used.set(route, count);
    if (count > (ROUTE_BUDGET[route] ?? 0)) return { kind: 'failed', why: 'over-client-limit' };
    try {
      const response = await doFetch(url, {
        ...init,
        redirect: 'manual',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const type = response.headers.get('content-type') ?? '';
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type.trim())) {
        await response.body?.cancel().catch(() => undefined);
        return { kind: 'failed', why: `status ${response.status}, not json` };
      }
      const text = await readCapped(response);
      if (text === null) return { kind: 'failed', why: 'body too large or not utf-8' };
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return { kind: 'failed', why: `status ${response.status}, bad json` };
      }
      return { kind: 'json', status: response.status, body };
    } catch {
      return { kind: 'failed', why: 'request failed or timed out' };
    }
  }

  return {
    get: (path, route) => call(route, `${origin}${path}`, { method: 'GET', headers: { accept: 'application/json' } }, GET_TIMEOUT_MS),
    post: (path, route, body) =>
      call(
        route,
        `${origin}${path}`,
        {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
        POST_TIMEOUT_MS,
      ),
  };
}

function ok200(result: CallResult): { body: unknown } | string {
  if (result.kind === 'failed') return result.why;
  if (result.status !== 200) return `status ${result.status}`;
  return { body: result.body };
}

function validAsOf(value: unknown): boolean {
  if (value === 'date not published' || value === 'date unavailable') return true;
  return isObject(value) && typeof value.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date) && typeof value.basis === 'string';
}

async function stepCount(caller: Caller): Promise<StepResult> {
  const got = ok200(await caller.get('/api/count', 'count'));
  if (typeof got === 'string') return { pass: false, detail: got };
  const body = got.body;
  if (!isObject(body)) return { pass: false, detail: 'body is not an object' };
  const keys = ['source', 'name', 'askedAt', 'asOf', 'total', 'counts', 'basis', 'version'];
  if (!hasExactKeys(body, keys)) return { pass: false, detail: 'keys differ from the documented keys' };
  if (body.source !== 'detroit') return { pass: false, detail: `source ${printable(body.source)}` };
  for (const name of ['name', 'askedAt', 'basis', 'version']) {
    if (typeof body[name] !== 'string') return { pass: false, detail: `${name} is not a string` };
  }
  const total = body.total;
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total <= MIN_TOTAL) {
    return { pass: false, detail: `total ${printable(total)} is not above ${MIN_TOTAL}` };
  }
  const counts = body.counts;
  if (!isObject(counts) || !hasExactKeys(counts, CLASS_NAMES)) {
    return { pass: false, detail: 'counts do not hold the four classes' };
  }
  let sum = 0;
  for (const name of CLASS_NAMES) {
    const n = counts[name];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return { pass: false, detail: `count for ${name} is not a whole number` };
    sum += n;
  }
  if (sum !== total) return { pass: false, detail: `counts sum to ${sum}, total is ${total}` };
  if (!validAsOf(body.asOf)) return { pass: false, detail: 'asOf is missing or malformed' };
  return { pass: true, detail: `total ${total}` };
}

interface LookupCase {
  label: string;
  building: Building;
  // A source key for an answer, or null for not-covered.
  expectSource: string | null;
  // The class each city's record said for this public building when read live. Changing a pin is a
  // decision for the Owner, never a quiet edit.
  expectClass?: Class;
}

// Read live once from each city's own server through the engine's lookup, public buildings only:
// St. Louis 1200 Market St, Buffalo 65 Niagara Sq, Norfolk 810 Union St. Detroit is the demo address.
// A source with no entry here is unpinned, and the run fails for it until the Owner pins it.
const PINNED_CLASS: Readonly<Record<string, Class>> = {
  detroit: 'lead',
  stlouis: 'lead',
  nys: 'unknown',
  norfolk: 'non-lead',
};

// San Francisco City Hall has no city spec, so it is not in BUILDINGS. It is a public building (C40).
const SAN_FRANCISCO_CITY_HALL: Building = {
  number: '1',
  typedStreet: 'Dr Carlton B Goodlett Pl',
  word: 'GOODLETT',
  tail: 'San Francisco, CA 94102',
};

function lookupCases(): LookupCase[] {
  const demo = DEMO.find((d) => d.expectedClass === 'lead');
  const cases: LookupCase[] = [];
  const pinned = (source: string): { expectClass?: Class } => {
    const pin = Object.hasOwn(PINNED_CLASS, source) ? PINNED_CLASS[source] : undefined;
    return pin === undefined ? {} : { expectClass: pin };
  };
  if (demo !== undefined) cases.push({ label: 'detroit demo', building: demo, expectSource: 'detroit', ...pinned('detroit') });
  const stlouis = Object.hasOwn(BUILDINGS, 'stlouis') ? BUILDINGS.stlouis : undefined;
  const nys = Object.hasOwn(BUILDINGS, 'nys') ? BUILDINGS.nys : undefined;
  const norfolk = Object.hasOwn(BUILDINGS, 'norfolk') ? BUILDINGS.norfolk : undefined;
  if (stlouis !== undefined) cases.push({ label: 'st louis city hall', building: stlouis, expectSource: 'stlouis', ...pinned('stlouis') });
  if (nys !== undefined) cases.push({ label: 'buffalo city hall', building: nys, expectSource: 'nys', ...pinned('nys') });
  if (norfolk !== undefined) {
    cases.push({ label: 'norfolk city hall', building: norfolk, expectSource: 'norfolk', ...pinned('norfolk') });
  }
  cases.push({ label: 'san francisco city hall', building: SAN_FRANCISCO_CITY_HALL, expectSource: null });
  return cases;
}

function asciiUpper(text: string): string {
  return text.replace(/[a-z]/g, (c) => c.toUpperCase());
}

// Same rule as scripts/prove.ts: the corrected line is typed back only when it holds the building's check word.
function choiceWithWord(choices: unknown, word: string): string | null {
  if (!Array.isArray(choices)) return null;
  const wanted = asciiUpper(word);
  for (const choice of choices) {
    if (typeof choice === 'string' && asciiUpper(choice).includes(wanted)) return choice;
  }
  return null;
}

// The line Census matches for a building: <number> <typedStreet>, <city>, <ST>, <ZIP> in upper case.
function censusLine(b: Building): string {
  return asciiUpper(`${b.number} ${b.typedStreet}, ${b.tail.replace(/ (\d{5})$/, ', $1')}`);
}

async function lookupOnce(caller: Caller, address: string, confirm?: string): Promise<{ body: Json } | string> {
  const payload: Json = confirm === undefined ? { address } : { address, confirm };
  const got = ok200(await caller.post('/api/lookup', 'lookup', payload));
  if (typeof got === 'string') return got;
  return isObject(got.body) ? { body: got.body } : 'body is not an object';
}

async function runLookupCase(caller: Caller, c: LookupCase): Promise<string | null> {
  const address = buildingAddress(c.building);
  let first = await lookupOnce(caller, address);
  if (typeof first === 'string') return first;
  let body = first.body;
  let confirmed: string | null = null;
  if (body.state === 'confirm-address') {
    if (!Array.isArray(body.choices) || body.choices.length !== 1) return 'expected exactly one choice';
    const choice = choiceWithWord(body.choices, c.building.word);
    if (choice === null) return 'no choice holds the check word';
    first = await lookupOnce(caller, address, choice);
    if (typeof first === 'string') return first;
    body = first.body;
    confirmed = choice;
  }
  if (c.expectSource === null) {
    if (body.state !== 'not-covered') return `state ${printable(body.state)}, expected not-covered`;
    const extra = Object.keys(body).filter((k) => k !== 'state' && k !== 'waterSystems');
    if (extra.length > 0) return `not-covered carries ${printable(extra.join(','))}`;
    return null;
  }
  if (body.state !== 'answer') return `state ${printable(body.state)}, expected answer`;
  const keyBad = answerKeyProblem(body);
  if (keyBad !== null) return keyBad;
  if (!isHttps(body.sourceUrl)) return `sourceUrl ${printable(body.sourceUrl)} is not an https URL`;
  if (!validAsOf(body.asOf)) return 'asOf is missing or malformed';
  if (body.source !== c.expectSource) return `source ${printable(body.source)}, expected ${c.expectSource}`;
  if (!isClassName(body.class)) return `class ${printable(body.class)} is not a class`;
  if (body.matchedAddress !== (confirmed ?? censusLine(c.building))) {
    return `matchedAddress ${printable(body.matchedAddress)} differs from the line Census matched`;
  }
  if (c.expectClass === undefined) {
    return `no class is pinned for ${c.expectSource}; the Owner must read it live and pin it in PINNED_CLASS`;
  }
  if (body.class !== c.expectClass) return `class ${printable(body.class)}, expected ${c.expectClass}`;
  return null;
}

const ANSWER_KEYS: readonly string[] = [
  'state', 'matchedAddress', 'class', 'wholeLine', 'utilitySide', 'homeSide', 'recordCount',
  'sourceName', 'sourceUrl', 'source', 'asOf',
];

// The site's answer carries exactly the keys above. One missing or one extra key fails the run.
function answerKeyProblem(body: Json): string | null {
  if (hasExactKeys(body, ANSWER_KEYS)) return null;
  const missing = ANSWER_KEYS.find((k) => !Object.hasOwn(body, k));
  if (missing !== undefined) return `answer is missing the key ${missing}`;
  const extra = Object.keys(body).find((k) => !ANSWER_KEYS.includes(k));
  return `answer carries an undocumented key ${printable(extra)}`;
}

async function stepLookup(caller: Caller): Promise<StepResult> {
  const cases = lookupCases();
  if (cases.length !== 5) return { pass: false, detail: 'a demo building is missing from the package' };
  const failures: string[] = [];
  for (const c of cases) {
    const why = await runLookupCase(caller, c);
    if (why !== null) failures.push(`${c.label}: ${why}`);
  }
  return failures.length === 0
    ? { pass: true, detail: `${cases.length} lookups` }
    : { pass: false, detail: failures.join('; ') };
}

function isHttps(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

const CITY_ENTRY_KEYS: readonly string[] = [
  'key', 'name', 'publisherPage', 'city', 'state', 'status', 'takenAt', 'stale', 'days', 'fieldsChangedOn', 'countDrops',
];

async function stepCities(caller: Caller): Promise<StepResult> {
  const got = ok200(await caller.get('/api/cities', 'cities'));
  if (typeof got === 'string') return { pass: false, detail: got };
  const body = got.body;
  if (!isObject(body) || !Array.isArray(body.cities)) return { pass: false, detail: 'no cities list' };
  const wanted = [...specs.keys()];
  const seen = new Map<string, Json>();
  for (const entry of body.cities as unknown[]) {
    if (!isObject(entry) || typeof entry.key !== 'string' || seen.has(entry.key)) {
      return { pass: false, detail: 'a city entry is malformed or repeated' };
    }
    seen.set(entry.key, entry);
  }
  if (wanted.length !== 10) return { pass: false, detail: `the package lists ${wanted.length} cities, expected 10` };
  if (seen.size !== wanted.length) return { pass: false, detail: `${seen.size} cities returned, expected ${wanted.length}` };
  for (const key of wanted) {
    const entry = seen.get(key);
    if (entry === undefined) return { pass: false, detail: `missing ${key}` };
    if (!hasExactKeys(entry, CITY_ENTRY_KEYS)) return { pass: false, detail: `${key} keys differ from the documented keys` };
    if (typeof entry.name !== 'string' || entry.name === '') return { pass: false, detail: `${key} has no name` };
    if (!isHttps(entry.publisherPage)) return { pass: false, detail: `${key} has no https publisherPage` };
  }
  const days = seen.get('detroit')?.days;
  const anyOk = Array.isArray(days) && days.some((d) => isObject(d) && d.status === 'ok');
  if (!anyOk) return { pass: false, detail: 'detroit has no ok day' };
  return { pass: true, detail: `${wanted.length} cities` };
}

// A house number followed by words and a street type. Row values are class words, never this shape (C27).
const ADDRESS_LIKE =
  /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){0,4}(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|ct|court|pl|place|way|pkwy|hwy|ter|terrace|cir|circle)\b/i;

function lookupsLikeAddress(value: unknown): boolean {
  return typeof value === 'string' && ADDRESS_LIKE.test(value);
}

function checkPart(part: unknown): string | null {
  if (!isObject(part) || !hasExactKeys(part, ['raw', 'class'])) return 'part keys';
  if (typeof part.raw !== 'string' || lookupsLikeAddress(part.raw)) return 'part raw value';
  if (part.class !== null && !isClassName(part.class)) return 'part class';
  return null;
}

function checkRow(row: unknown): string | null {
  if (!isObject(row) || !hasExactKeys(row, ['rowId', 'parts', 'class'])) return 'row keys';
  if (typeof row.rowId !== 'string' || row.rowId === '' || lookupsLikeAddress(row.rowId)) return 'row id';
  if (!isClassName(row.class)) return 'row class';
  const parts = row.parts;
  if (!isObject(parts)) return 'row parts';
  const names = Object.keys(parts);
  if (names.length === 0) return 'row has no parts';
  for (const name of names) {
    if (name !== 'wholeLine' && name !== 'utilitySide' && name !== 'homeSide') return 'part name';
    const bad = checkPart(parts[name]);
    if (bad !== null) return bad;
  }
  return null;
}

async function stepCheck(caller: Caller): Promise<StepResult> {
  const got = ok200(await caller.get('/api/check?source=detroit', 'check'));
  if (typeof got === 'string') return { pass: false, detail: got };
  const body = got.body;
  if (!isObject(body) || !hasExactKeys(body, ['source', 'asOf', 'rows'])) {
    return { pass: false, detail: 'keys differ from the documented keys' };
  }
  if (body.source !== 'detroit') return { pass: false, detail: `source ${printable(body.source)}` };
  if (!validAsOf(body.asOf)) return { pass: false, detail: 'asOf is missing or malformed' };
  if (!Array.isArray(body.rows) || body.rows.length !== 5) return { pass: false, detail: 'rows are not exactly 5' };
  for (const [index, row] of (body.rows as unknown[]).entries()) {
    const bad = checkRow(row);
    if (bad !== null) return { pass: false, detail: `row ${index + 1}: ${bad}` };
  }
  return { pass: true, detail: '5 rows' };
}

// A small fixed-seed generator, so a failing run can be repeated exactly.
function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const MAPPED: Readonly<Record<string, Class>> = {
  Lead: 'lead',
  Galvanized: 'galvanized-requiring-replacement',
  Unknown: 'unknown',
  'Non-Lead': 'non-lead',
};

const MALFORMED_FIXED: readonly unknown[] = [
  null,
  undefined,
  '',
  ' ',
  'Err:508',
  '#REF!',
  'non-lead',
  'Non-Lead.',
  'Non-Lead or Lead',
  'NON-LEAD',
  'Not Lead',
  '\u00a0Non-Lead',
  'constructor',
  '__proto__',
  0,
  1.5,
  Number.NaN,
  true,
  [],
  {},
  ['Non-Lead'],
];

export const CLASSIFIER_CASES = 1000;

// Runs the one classifier from @aavi/sources on generated values. Returns the first broken rule, or null.
export function checkClassifier(cases: number = CLASSIFIER_CASES, seed = 20260101): string | null {
  const random = makeRandom(seed);
  function pick<T>(list: readonly T[]): T {
    return list[Math.floor(random() * list.length)] as T;
  }
  const names = Object.keys(MAPPED);
  const alphabet = 'abcXYZ -_.:#!0123456789\u00e9\u202e';
  const junk = (): string => {
    const length = 1 + Math.floor(random() * 12);
    let text = '';
    for (let i = 0; i < length; i += 1) text += pick(Array.from(alphabet));
    return text;
  };
  const isListed = (raw: unknown): boolean => typeof raw === 'string' && Object.hasOwn(MAPPED, raw.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, ''));
  const malformed = (): unknown => {
    const raw = random() < 0.5 ? pick(MALFORMED_FIXED) : junk();
    return isListed(raw) ? '' : raw;
  };
  const sideValue = (): { raw: unknown; listed: boolean } =>
    random() < 0.5 ? { raw: pick(names), listed: true } : { raw: malformed(), listed: false };

  const part = (field: string): Part => ({ field, classMap: MAPPED });
  const spec = { utilitySide: { official: part('u') }, homeSide: { official: part('h') } };

  for (let i = 0; i < cases; i += 1) {
    const bad = malformed();
    if (classify(bad, MAPPED) !== 'unknown') return 'a malformed value did not read unknown';

    const u = sideValue();
    const h = sideValue();
    const result = classifyRecord({ u: u.raw, h: h.raw }, spec).overall;
    const uClass = u.listed ? MAPPED[u.raw as string] : 'unknown';
    const hClass = h.listed ? MAPPED[h.raw as string] : 'unknown';
    if ((uClass === 'lead' || hClass === 'lead') && result !== 'lead') return 'lead on one side did not show lead';
    if (result === 'non-lead' && (uClass !== 'non-lead' || hClass !== 'non-lead')) {
      return 'a record with an unknown or worse side showed non-lead';
    }
    if (!u.listed || !h.listed) {
      if (result === 'non-lead') return 'an unknown side showed non-lead';
    }
  }
  return null;
}

async function stepClassifier(): Promise<StepResult> {
  try {
    const broken = checkClassifier();
    return broken === null
      ? { pass: true, detail: `${CLASSIFIER_CASES} cases` }
      : { pass: false, detail: broken };
  } catch {
    return { pass: false, detail: 'the classifier threw' };
  }
}

// Never throws. Each step prints one plain line. The last line is m7: pass or m7: fail.
export async function main(argv: readonly string[], io: Io, deps: ProveDeps = {}): Promise<number> {
  const base = parseBase(baseArg(argv));
  if (!base.ok) {
    io.err(USAGE);
    io.err('the base must be an https origin with no path, login, query or fragment');
    return 2;
  }

  const caller = makeCaller(base.origin, deps.fetch ?? fetch);
  const steps: { label: string; run: () => Promise<StepResult> }[] = [
    { label: 'step 1 count', run: () => stepCount(caller) },
    { label: 'step 2 lookup', run: () => stepLookup(caller) },
    { label: 'step 3 cities', run: () => stepCities(caller) },
    { label: 'step 4 check', run: () => stepCheck(caller) },
    { label: 'step 5 classifier', run: stepClassifier },
  ];

  let allPass = true;
  for (const step of steps) {
    let result: StepResult;
    try {
      result = await step.run();
    } catch {
      result = { pass: false, detail: 'unexpected error' };
    }
    if (!result.pass) allPass = false;
    io.out(`${step.label}: ${result.pass ? 'pass' : 'fail'} (${printable(result.detail, 600)})`);
  }
  io.out(allPass ? 'm7: pass' : 'm7: fail');
  return allPass ? 0 : 1;
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  process.exitCode = await main(process.argv.slice(2), {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  });
}
