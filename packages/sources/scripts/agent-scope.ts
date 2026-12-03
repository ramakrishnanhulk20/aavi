// Scope check for an agent pull request. It runs from a build of main, so
// nothing in this file may import code from the pull request's checkout.
// Not covered here: the command entry point.

import { spawn } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEVERITY_ORDER } from '../src/classify.js';
import { declaredParts } from '../src/parts.js';
import { parseSpec as mainParseSpec } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';

// ---------------------------------------------------------------------------
// Printing
// ---------------------------------------------------------------------------

const MAX_PRINTED = 200;

// Every value that came from outside (a path, a city's raw key) is printed
// through this, so it reads as data and one line can never forge another.
export function printableLine(value: string): string {
  const quoted = JSON.stringify(value);
  let out = '';
  for (let i = 0; i < quoted.length; i++) {
    const code = quoted.charCodeAt(i);
    out += code < 0x20 || code > 0x7e ? `\\u${code.toString(16).padStart(4, '0')}` : quoted[i];
  }
  return out.slice(0, MAX_PRINTED);
}

// ---------------------------------------------------------------------------
// Git
// ---------------------------------------------------------------------------

export const GIT_TIMEOUT_MS = 60_000;
export const GIT_OUTPUT_CAP_BYTES = 1024 * 1024;

export type ChangedFileStatus = 'added' | 'modified' | 'deleted' | 'type-changed';
export interface ChangedFile {
  path: string;
  status: ChangedFileStatus;
}

export type ScopeFaultKind = 'git-timeout' | 'git-output-cap' | 'git-failed';

// Carries only a fixed kind. Git's own stdout and stderr never go into it,
// so a log line built from a fault cannot leak repository content.
export class ScopeFault extends Error {
  readonly kind: ScopeFaultKind;
  constructor(kind: ScopeFaultKind) {
    super(kind);
    this.name = 'ScopeFault';
    this.kind = kind;
  }
}

export interface GitRunOptions {
  cwd: string;
  timeoutMs: number;
  maxBytes: number;
}

// The runner must stop the process when it hits either bound and say so.
// stdout is only read when the outcome is 'ok'.
export type GitRunResult =
  | { outcome: 'ok'; stdout: string }
  | { outcome: 'timeout' }
  | { outcome: 'output-cap' }
  | { outcome: 'failed' };

export type GitRunner = (args: readonly string[], options: GitRunOptions) => Promise<GitRunResult>;

const STATUS_BY_LETTER: Readonly<Record<string, ChangedFileStatus>> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  T: 'type-changed',
};

// -z keeps git from quoting odd file names, so a path is never parsed twice.
export async function listChangedFiles(mergeCheckout: string, run: GitRunner): Promise<ChangedFile[]> {
  let result: GitRunResult;
  try {
    result = await run(['diff', '--name-status', '--no-renames', '-z', 'main...HEAD'], {
      cwd: mergeCheckout,
      timeoutMs: GIT_TIMEOUT_MS,
      maxBytes: GIT_OUTPUT_CAP_BYTES,
    });
  } catch {
    throw new ScopeFault('git-failed');
  }
  if (result.outcome === 'timeout') throw new ScopeFault('git-timeout');
  if (result.outcome === 'output-cap') throw new ScopeFault('git-output-cap');
  if (result.outcome !== 'ok') throw new ScopeFault('git-failed');
  // A runner that ignored the cap must not get a partial or oversized answer through.
  if (Buffer.byteLength(result.stdout, 'utf8') > GIT_OUTPUT_CAP_BYTES) throw new ScopeFault('git-output-cap');

  const fields = result.stdout.split('\0');
  if (fields[fields.length - 1] === '') fields.pop();
  if (fields.length % 2 !== 0) throw new ScopeFault('git-failed');
  const files: ChangedFile[] = [];
  for (let i = 0; i < fields.length; i += 2) {
    const status = Object.hasOwn(STATUS_BY_LETTER, fields[i]!) ? STATUS_BY_LETTER[fields[i]!] : undefined;
    const path = fields[i + 1]!;
    if (status === undefined || path === '') throw new ScopeFault('git-failed');
    files.push({ path, status });
  }
  return files;
}

// ---------------------------------------------------------------------------
// Scope
// ---------------------------------------------------------------------------

export type PathVerdict =
  | { ok: true; key: string }
  | {
      ok: false;
      reason: 'no-files' | 'outside-allowed' | 'multiple-keys' | 'spec-deleted' | 'not-regular-file' | 'bad-key';
      offending: readonly string[];
    };

const KEY_PATTERN = /^[a-z][a-z0-9]{0,31}$/;
const SPEC_PATH = /^packages\/sources\/sources\/([^/]+)\.json$/;
const FIXTURE_PATH = /^packages\/sources\/test\/fixtures\/([^/]+)\/.+$/;

// The key a path claims, or undefined when the path is under no city at all.
function claimedKey(path: string): string | undefined {
  return SPEC_PATH.exec(path)?.[1] ?? FIXTURE_PATH.exec(path)?.[1];
}

export function checkScope(
  files: readonly ChangedFile[],
  isRegularFile: (path: string) => boolean,
): PathVerdict {
  if (files.length === 0) return { ok: false, reason: 'no-files', offending: [] };

  const keys = [...new Set(files.map((f) => claimedKey(f.path)).filter((k): k is string => k !== undefined))].sort();
  const key = keys[0];
  if (key === undefined) {
    return { ok: false, reason: 'outside-allowed', offending: files.map((f) => f.path) };
  }
  if (!KEY_PATTERN.test(key)) {
    return { ok: false, reason: 'bad-key', offending: files.filter((f) => claimedKey(f.path) === key).map((f) => f.path) };
  }

  const offending = files.filter((f) => claimedKey(f.path) !== key).map((f) => f.path);
  if (offending.length > 0) {
    return { ok: false, reason: keys.length > 1 ? 'multiple-keys' : 'outside-allowed', offending };
  }

  const specPath = `packages/sources/sources/${key}.json`;
  if (files.some((f) => f.path === specPath && f.status === 'deleted')) {
    return { ok: false, reason: 'spec-deleted', offending: [specPath] };
  }

  // A deleted file is gone from the merge commit, so only the rest can be checked.
  const irregular = files.filter((f) => f.status !== 'deleted' && !isRegularFile(f.path)).map((f) => f.path);
  if (irregular.length > 0) return { ok: false, reason: 'not-regular-file', offending: irregular };

  return { ok: true, key };
}

// ---------------------------------------------------------------------------
// Class map diff
// ---------------------------------------------------------------------------

export interface ClassMapDiffLine {
  partPath: string;
  rawKey: string;
  oldClass: string | 'none';
  newClass: string;
  towardNonLead: boolean;
}

// Taken from the classifier's own order so no class name is written again here.
// The order runs from most to least severe, and the last class is non-lead.
const LEAST_SEVERE_CLASS: string = SEVERITY_ORDER[SEVERITY_ORDER.length - 1]!;
const UNKNOWN_CLASS: string = SEVERITY_ORDER.find((c) => c === 'unknown')!;
export const REMOVED_KEY_CLASS = `${UNKNOWN_CLASS} (removed)`;

function severityRank(value: string): number {
  return (SEVERITY_ORDER as readonly string[]).indexOf(value);
}

// Class maps by part path, in declaredParts order. A spec or part that cannot be
// read counts as absent: the diff must never throw on a pull request's input.
function readMaps(spec: SourceSpec | 'none'): Map<string, Map<string, string>> {
  const maps = new Map<string, Map<string, string>>();
  if (spec === 'none') return maps;
  try {
    for (const declared of declaredParts(spec)) {
      const entries = new Map<string, string>();
      try {
        const classMap: unknown = declared.part.classMap;
        if (typeof classMap === 'object' && classMap !== null) {
          for (const key of Object.keys(classMap)) {
            const value: unknown = (classMap as Record<string, unknown>)[key];
            if (typeof value === 'string' && (SEVERITY_ORDER as readonly string[]).includes(value)) {
              entries.set(key, value);
            }
          }
        }
      } catch {
        entries.clear();
      }
      maps.set(declared.path, entries);
    }
  } catch {
    return new Map();
  }
  return maps;
}

function compareCodePoints(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

// Lower rank is more severe, so a higher rank in the new map moves toward non-lead.
export function diffClassMaps(oldSpec: SourceSpec | 'none', newSpec: SourceSpec): ClassMapDiffLine[] {
  const before = readMaps(oldSpec);
  const after = readMaps(newSpec);

  // Paths follow declaredParts order. A path only in the old spec goes after the
  // new ones, in the old spec's own order.
  const paths = [...after.keys(), ...[...before.keys()].filter((p) => !after.has(p))];

  const lines: ClassMapDiffLine[] = [];
  for (const partPath of paths) {
    const oldMap = before.get(partPath) ?? new Map<string, string>();
    const newMap = after.get(partPath) ?? new Map<string, string>();
    const keys = [...new Set([...oldMap.keys(), ...newMap.keys()])].sort(compareCodePoints);
    for (const rawKey of keys) {
      const oldClass = oldMap.get(rawKey);
      const newClass = newMap.get(rawKey);
      if (oldClass === newClass) continue;
      // A removed key reads unknown (C1), so it is compared as unknown.
      const effectiveNew = newClass ?? UNKNOWN_CLASS;
      let towardNonLead: boolean;
      if (oldClass === undefined) {
        towardNonLead = newClass === LEAST_SEVERE_CLASS;
      } else {
        towardNonLead = severityRank(effectiveNew) > severityRank(oldClass);
      }
      lines.push({
        partPath,
        rawKey,
        oldClass: oldClass ?? 'none',
        newClass: newClass ?? REMOVED_KEY_CLASS,
        towardNonLead,
      });
    }
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Match field diff
// ---------------------------------------------------------------------------

export interface MatchFieldDiffLine {
  field: string;
  before: string;
  after: string;
}

export const MATCH_FIELD_MARK = 'changes which record answers';

// A value that cannot be read counts as absent: the diff must never throw on a pull request's input.
function stable(value: unknown): string | undefined {
  try {
    return value === undefined ? undefined : JSON.stringify(value);
  } catch {
    return undefined;
  }
}

const MAX_WALK_DEPTH = 32;

function isContainer(value: unknown): value is Record<string, unknown> | unknown[] {
  return typeof value === 'object' && value !== null;
}

// Every value outside a class map, by its full key path. The walk keeps no list of key
// names, so a key nobody has seen yet is still compared. It goes into arrays by index.
// A class map object is left out on purpose: diffClassMaps reports those. An empty object
// or array counts as a value, so removing one is still seen.
function walkMatchValues(spec: SourceSpec | 'none'): Map<string, string> {
  const values = new Map<string, string>();
  if (spec === 'none') return values;
  const visit = (value: unknown, path: readonly string[], depth: number): void => {
    if (isContainer(value) && depth < MAX_WALK_DEPTH) {
      let keys: string[];
      try {
        keys = Object.keys(value);
      } catch {
        return;
      }
      if (keys.length > 0) {
        for (const key of keys) {
          let child: unknown;
          try {
            child = (value as Record<string, unknown>)[key];
          } catch {
            continue;
          }
          if (!Array.isArray(value) && key === 'classMap' && isContainer(child) && !Array.isArray(child)) continue;
          visit(child, [...path, key], depth + 1);
        }
        return;
      }
    }
    const text = stable(value);
    if (text !== undefined) values.set(path.join('.'), text);
  };
  visit(spec, [], 0);
  return values;
}
export function diffMatchFields(oldSpec: SourceSpec | 'none', newSpec: SourceSpec): MatchFieldDiffLine[] {
  const before = walkMatchValues(oldSpec);
  const after = walkMatchValues(newSpec);
  const names = [...after.keys(), ...[...before.keys()].filter((n) => !after.has(n))];
  const lines: MatchFieldDiffLine[] = [];
  for (const field of names) {
    const oldValue = before.get(field);
    const newValue = after.get(field);
    if (oldValue === newValue) continue;
    lines.push({
      field,
      before: oldValue === undefined ? 'none' : printableLine(oldValue),
      after: newValue === undefined ? 'none' : printableLine(newValue),
    });
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

export interface Io {
  out: (line: string) => void;
  err?: (line: string) => void;
}

export interface ScopeDeps {
  run: GitRunner;
  // Throws SpecError (anything with a text `field`) on a bad spec.
  parseSpec: (text: string) => SourceSpec;
  // Text of a file, or undefined when the file does not exist. Throws on any other failure.
  readText: (path: string) => string | undefined;
  isRegularFile: (mergeCheckout: string, path: string) => boolean;
}

const USAGE = 'usage: agent-scope <author> <bot-login> <base-checkout> <merge-checkout>';
const MAX_SPEC_BYTES = 1024 * 1024;

export const TOWARD_NON_LEAD_SUFFIX = "TOWARD NON-LEAD: the owner must confirm this from the city's own documentation";

function spawnGit(args: readonly string[], options: GitRunOptions): Promise<GitRunResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: GitRunResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const child = spawn('git', [...args], { cwd: options.cwd, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const chunks: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish({ outcome: 'timeout' });
    }, options.timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > options.maxBytes) {
        child.kill('SIGKILL');
        finish({ outcome: 'output-cap' });
        return;
      }
      chunks.push(chunk);
    });
    child.on('error', () => finish({ outcome: 'failed' }));
    child.on('close', (code) => {
      finish(code === 0 ? { outcome: 'ok', stdout: Buffer.concat(chunks).toString('utf8') } : { outcome: 'failed' });
    });
  });
}

function readTextFile(path: string): string | undefined {
  let stat;
  try {
    stat = lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  if (!stat.isFile() || stat.size > MAX_SPEC_BYTES) throw new Error('unreadable');
  return readFileSync(path, 'utf8');
}

export const realScopeDeps: ScopeDeps = {
  run: spawnGit,
  parseSpec: mainParseSpec,
  readText: readTextFile,
  isRegularFile: (mergeCheckout, path) => {
    try {
      return lstatSync(join(mergeCheckout, path)).isFile();
    } catch {
      return false;
    }
  },
};

function specErrorPath(error: unknown): string {
  const field = typeof error === 'object' && error !== null ? (error as { field?: unknown }).field : undefined;
  return typeof field === 'string' ? field : 'unknown';
}

export async function main(argv: readonly string[], io: Io, deps: ScopeDeps = realScopeDeps): Promise<number> {
  // Every printed line is cut at 200 characters (17.5).
  const say = (text: string): void => io.out(text.slice(0, MAX_PRINTED));
  const fail = (kind: string): number => {
    say(`agent-scope: fail ${kind}`);
    return 1;
  };

  if (argv.length !== 4 || argv.some((a) => a === '')) {
    say(USAGE);
    return 2;
  }
  const [author, botLogin, baseCheckout, mergeCheckout] = argv as [string, string, string, string];
  if (author !== botLogin) {
    say('agent-scope: not an agent pull request');
    return 0;
  }

  try {
    const files = await listChangedFiles(mergeCheckout, deps.run);
    const verdict = checkScope(files, (path) => deps.isRegularFile(mergeCheckout, path));
    if (!verdict.ok) {
      if (verdict.reason === 'no-files') say('agent-scope: no changed files');
      for (const path of verdict.offending) say(printableLine(path));
      return fail(verdict.reason);
    }
    const key = verdict.key;
    const specPath = `packages/sources/sources/${key}.json`;

    // Read only as text. Nothing from the merge checkout is imported or run.
    let mergeText: string | undefined;
    try {
      mergeText = deps.readText(join(mergeCheckout, specPath));
    } catch {
      return fail('spec-unreadable');
    }
    if (mergeText === undefined) return fail('spec-missing');

    let newSpec: SourceSpec;
    try {
      newSpec = deps.parseSpec(mergeText);
    } catch (error) {
      say(`spec error at: ${printableLine(specErrorPath(error))}`);
      return fail('spec-invalid');
    }
    if (newSpec.key !== key) {
      say(`spec error at: ${printableLine('key')}`);
      return fail('spec-invalid');
    }

    let oldSpec: SourceSpec | 'none' = 'none';
    try {
      const baseText = deps.readText(join(baseCheckout, specPath));
      if (baseText !== undefined) oldSpec = deps.parseSpec(baseText);
    } catch {
      return fail('base-spec-unreadable');
    }

    const lines = diffClassMaps(oldSpec, newSpec);
    if (lines.length === 0) {
      say('class changes: none');
    } else {
      for (const line of lines) {
        const text = [printableLine(line.partPath), printableLine(line.rawKey), line.oldClass, line.newClass].join(' ');
        // Cut the data first so the suffix is never cut off.
        say(line.towardNonLead ? `${text.slice(0, MAX_PRINTED - TOWARD_NON_LEAD_SUFFIX.length - 1)} ${TOWARD_NON_LEAD_SUFFIX}` : text);
      }
    }

    for (const line of diffMatchFields(oldSpec, newSpec)) {
      const text = `match: ${printableLine(line.field)} ${line.before} -> ${line.after}`;
      // Cut the data first so the mark is never cut off.
      say(`${text.slice(0, MAX_PRINTED - MATCH_FIELD_MARK.length - 4)} -- ${MATCH_FIELD_MARK}`);
    }

    const b = newSpec.testBuilding;
    say(`${b.number} ${b.typedStreet}, ${b.tail} the owner must confirm this is a public or commercial building, not a home`);
    say(`${newSpec.publisherPage} the owner must confirm this page is the utility's own (C13)`);

    say('agent-scope: pass');
    return 0;
  } catch (error) {
    // Fail closed: a fault prints its fixed kind and nothing else.
    return fail(error instanceof ScopeFault ? error.kind : 'unexpected');
  }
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
