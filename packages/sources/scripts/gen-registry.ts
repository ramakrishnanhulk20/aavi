import { existsSync, realpathSync } from 'node:fs';
import { readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRepeatedKey } from '../src/repeatedKey.ts';

export interface GeneratedEntry {
  key: string;
  order: number;
  relativePath: string;
}

export class GenError extends Error {
  readonly file: string;
  constructor(file: string, message: string) {
    super(message);
    this.name = 'GenError';
    this.file = file;
  }
}

const KEY_PATTERN = /^[a-z][a-z0-9]{0,31}$/;
const KEY_PATTERN_TEXT = '^[a-z][a-z0-9]{0,31}$';

export function checkFileName(fileName: string): string {
  const key = fileName.endsWith('.json') ? fileName.slice(0, -'.json'.length) : fileName;
  if (!KEY_PATTERN.test(key)) {
    throw new GenError(fileName, `${fileName}: the file name must match ${KEY_PATTERN_TEXT}`);
  }
  return key;
}

export function checkKeyMatches(fileName: string, specKey: string): void {
  const expected = fileName.endsWith('.json') ? fileName.slice(0, -'.json'.length) : fileName;
  if (specKey !== expected) {
    throw new GenError(
      fileName,
      `${fileName}: expected key ${JSON.stringify(expected)}, found ${JSON.stringify(specKey)}`,
    );
  }
}

// Ties are an error, not a tie-break, so the list never depends on file system order.
export function sortEntries(entries: readonly GeneratedEntry[]): GeneratedEntry[] {
  const sorted = [...entries].sort((a, b) =>
    a.order !== b.order ? a.order - b.order : a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
  );
  for (let i = 1; i < sorted.length; i += 1) {
    const before = sorted[i - 1] as GeneratedEntry;
    const here = sorted[i] as GeneratedEntry;
    if (before.order === here.order) {
      const first = basename(before.relativePath);
      const second = basename(here.relativePath);
      throw new GenError(first, `${first} and ${second} both have order ${here.order}`);
    }
  }
  return sorted;
}

// Keys and paths are checked against the key pattern before this runs, so they are safe inside quotes.
export function renderRegistry(entries: readonly GeneratedEntry[]): string {
  const lines: string[] = [
    '// Written by scripts/gen-registry.ts. Do not edit. Not checked in.',
  ];
  entries.forEach((entry, i) => {
    lines.push(`import spec${i} from '${entry.relativePath}' with { type: 'json' };`);
  });
  lines.push('');
  lines.push('export const REGISTERED: ReadonlyArray<readonly [string, unknown]> = [');
  entries.forEach((entry, i) => {
    lines.push(`  ['${entry.key}', spec${i}],`);
  });
  lines.push('];');
  lines.push('');
  return lines.join('\n');
}

async function readEntry(sourcesDir: string, fileName: string): Promise<GeneratedEntry> {
  const key = checkFileName(fileName);
  let parsed: unknown;
  let text: string;
  try {
    text = await readFile(join(sourcesDir, fileName), 'utf8');
    parsed = JSON.parse(text);
  } catch {
    throw new GenError(fileName, `${fileName}: the file is not valid JSON`);
  }
  // The registry imports this file as JSON, which keeps the last of two equal keys and
  // hides the repeat, so this is the only place it can be caught before the build.
  const repeated = findRepeatedKey(text);
  if (repeated !== undefined) {
    throw new GenError(fileName, `${fileName}: ${repeated} is written twice in the same object`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new GenError(fileName, `${fileName}: the file is not a JSON object`);
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.key !== 'string') {
    throw new GenError(fileName, `${fileName}: the file has no text key`);
  }
  if (typeof record.order !== 'number' || !Number.isInteger(record.order)) {
    throw new GenError(fileName, `${fileName}: the file has no whole-number order`);
  }
  checkKeyMatches(fileName, record.key);
  return { key, order: record.order, relativePath: `../sources/${fileName}` };
}

export async function main(sourcesDir: string, outPath: string): Promise<number> {
  const temp = `${outPath}.tmp-${process.pid}`;
  try {
    let names: string[];
    try {
      names = (await readdir(sourcesDir)).filter((name) => name.endsWith('.json'));
    } catch {
      throw new GenError(basename(sourcesDir), `${basename(sourcesDir)}: the folder cannot be read`);
    }
    // Code-point order, so the first error reported is the same on every file system.
    names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const entries: GeneratedEntry[] = [];
    for (const name of names) entries.push(await readEntry(sourcesDir, name));
    const text = renderRegistry(sortEntries(entries));
    // The rename is the only step that touches the target, so a failure earlier leaves it as it was.
    await writeFile(temp, text, 'utf8');
    await rename(temp, outPath);
    return 0;
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    const message = error instanceof GenError ? error.message : `gen-registry: ${(error as Error).message}`;
    console.error(message);
    return 1;
  }
}

// The compiled copy sits in dist/scripts, one level deeper than the source, so the package is found by its manifest.
function packageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let step = 0; step < 4; step += 1) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  return dirname(dirname(fileURLToPath(import.meta.url)));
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
  const root = packageRoot();
  process.exitCode = await main(join(root, 'sources'), join(root, 'src', 'registry.generated.ts'));
}
