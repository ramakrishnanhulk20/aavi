// Does not cover: whether the generated file type-checks or loads, the exact wording of every message,
// or how the generator is wired into the build. It covers one copy of the real sources folder plus
// single faults, and a smoke run that writes only to a temporary path.
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../scripts/gen-registry.js';

const realSources = join(dirname(fileURLToPath(import.meta.url)), '..', 'sources');

function registeredKeys(text: string): string[] {
  return [...text.matchAll(/^ {2}\['([a-z0-9]+)', spec\d+\],$/gm)].map((m) => m[1] as string);
}

describe('gen-registry', () => {
  let root: string;
  let dir: string;
  let outPath: string;
  let errors: string[];

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'aavi-genreg-'));
    dir = join(root, 'sources');
    outPath = join(root, 'registry.generated.ts');
    await cp(realSources, dir, { recursive: true });
    errors = [];
    vi.spyOn(console, 'error').mockImplementation((message: unknown) => {
      errors.push(String(message));
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it('includes an extra valid spec and places it by its order', async () => {
    const before = registeredKeys(await runAndRead());
    const usedOrders = new Set<number>();
    for (const name of await readdir(dir)) {
      usedOrders.add((JSON.parse(await readFile(join(dir, name), 'utf8')) as { order: number }).order);
    }
    expect(usedOrders.has(0)).toBe(false);

    // The key sorts last by name, so only its order can put it first.
    await writeFile(join(dir, 'zulu.json'), JSON.stringify({ key: 'zulu', order: 0 }));
    expect(await main(dir, outPath)).toBe(0);
    const after = registeredKeys(await readFile(outPath, 'utf8'));

    expect(after).toHaveLength(before.length + 1);
    expect(after[0]).toBe('zulu');
    expect(after.slice(1)).toEqual(before);
  });

  it('fails on a bad file name and names the file', async () => {
    await writeFile(join(dir, 'Bad-Name.json'), JSON.stringify({ key: 'Bad-Name', order: 50 }));
    expect(await main(dir, outPath)).toBe(1);
    expect(errors.join('\n')).toContain('Bad-Name.json');
  });

  it('fails when the key differs from the file name and names the file', async () => {
    await writeFile(join(dir, 'oslo.json'), JSON.stringify({ key: 'bergen', order: 50 }));
    expect(await main(dir, outPath)).toBe(1);
    const message = errors.join('\n');
    expect(message).toContain('oslo.json');
    expect(message).toContain('bergen');
  });

  it('fails on a duplicate order and names a file', async () => {
    await writeFile(join(dir, 'oslo.json'), JSON.stringify({ key: 'oslo', order: 1 }));
    expect(await main(dir, outPath)).toBe(1);
    const message = errors.join('\n');
    expect(message).toMatch(/oslo\.json|detroit\.json/);
    expect(message).toContain('order 1');
  });

  it('fails on invalid JSON and names the file', async () => {
    await writeFile(join(dir, 'oslo.json'), '{ not json');
    expect(await main(dir, outPath)).toBe(1);
    expect(errors.join('\n')).toContain('oslo.json');
  });

  it('writes a file of static imports only, to the path it is given', async () => {
    const text = await runAndRead();
    const lines = text.split('\n').filter((line) => line.trim() !== '');
    const allowed = [
      /^\/\/ /,
      /^import spec\d+ from '\.\.\/sources\/[a-z][a-z0-9]*\.json' with \{ type: 'json' \};$/,
      /^export const REGISTERED\b.*= \[$/,
      /^ {2}\['[a-z][a-z0-9]*', spec\d+\],$/,
      /^\];$/,
    ];
    for (const line of lines) {
      expect(allowed.some((pattern) => pattern.test(line)), line).toBe(true);
    }
    expect(text).not.toMatch(/import\(|require\(/);
    expect(registeredKeys(text).length).toBe((await readdir(realSources)).length);
  });

  async function runAndRead(): Promise<string> {
    expect(await main(dir, outPath)).toBe(0);
    return readFile(outPath, 'utf8');
  }
});
