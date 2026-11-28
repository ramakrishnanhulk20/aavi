// Does not cover: random texts (see spec.duplicateKey.property.test.ts), invalid JSON beyond one
// example, or the registry load, which only sees objects the JSON loader has already collapsed.
// The generator and agent-scope are run for real over temporary files and a scripted git.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main as generate } from '../scripts/gen-registry.js';
import { main as scope, type GitRunner, type ScopeDeps } from '../scripts/agent-scope.js';
import { findRepeatedKey } from '../src/repeatedKey.js';
import { parseSpec, SpecError } from '../src/spec.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

const SOURCES = join(PACKAGE_FOLDER, 'sources');
const base = readFileSync(join(SOURCES, 'detroit.json'), 'utf8');

const withTopRepeat = base.replace('{', '{\n  "key": "norfolk",');
const withMapRepeat = base.replace('"PB": "lead",', '"PB": "non-lead",\n          "PB": "lead",');

function rejection(text: string): SpecError | undefined {
  try {
    parseSpec(text);
  } catch (error) {
    return error instanceof SpecError ? error : undefined;
  }
  return undefined;
}

describe('a repeated key in a spec file', () => {
  it('accepts the real spec, which uses the same class map keys in two objects', () => {
    expect(rejection(base)).toBeUndefined();
    expect(findRepeatedKey(base)).toBeUndefined();
  });

  it('refuses a repeated top-level key with the path key', () => {
    expect(rejection(withTopRepeat)?.field).toBe('key');
  });

  it('refuses a repeated class map key with two classes, naming the path to it', () => {
    expect(rejection(withMapRepeat)?.field).toBe('utilitySide.raiseOnly[0].classMap.PB');
  });

  it('names repeats inside testBuilding and locality', () => {
    const building = base.replace('"number": "2",', '"number": "2",\n    "number": "3",');
    expect(rejection(building)?.field).toBe('testBuilding.number');
    const locality = base.replace('"state": "MI"', '"state": "MI",\n    "state": "OH"');
    expect(rejection(locality)?.field).toBe('locality.state');
  });

  it('leaves invalid JSON to JSON.parse, with the path spec', () => {
    expect(rejection('{"key": "a", "key": ')?.field).toBe('spec');
  });
});

describe('findRepeatedKey reads strings fully', () => {
  it('treats an escaped quote or backslash inside a key as part of the key', () => {
    expect(findRepeatedKey(String.raw`{"a\"b":1,"a":2}`)).toBeUndefined();
    expect(findRepeatedKey(String.raw`{"a\"b":1,"a\"b":2}`)).toBe('a"b');
    expect(findRepeatedKey(String.raw`{"a\\":1,"a\\":2}`)).toBe('a\\');
    expect(findRepeatedKey(String.raw`{"a\\":1,"a":2}`)).toBeUndefined();
  });

  it('is not fooled by keys or braces written inside string values', () => {
    expect(findRepeatedKey(String.raw`{"a":"x\", \"a\": {","b":"}"}`)).toBeUndefined();
    expect(findRepeatedKey(String.raw`{"a":"\"","a":"\""}`)).toBe('a');
  });

  it('compares keys by decoded value, plain against a unicode escape', () => {
    expect(findRepeatedKey(String.raw`{"PB":1,"P\u0042":2}`)).toBe('PB');
    expect(findRepeatedKey(String.raw`{"P\u0042":1,"PB":2}`)).toBe('PB');
    expect(findRepeatedKey(String.raw`{"\/":1,"/":2}`)).toBe('/');
    expect(findRepeatedKey(String.raw`{"a\tb\n":1,"a\u0009b\u000a":2}`)).toBe('a\tb\n');
  });

  it('joins a surrogate pair written as two escapes with the same character written plain', () => {
    expect(findRepeatedKey(String.raw`{"\ud83d\ude00":1,"😀":2}`)).toBe('😀');
    expect(findRepeatedKey(String.raw`{"\ud83d":1,"\ude00":2}`)).toBeUndefined();
  });

  it('uses the list index form for a repeat inside a list', () => {
    expect(findRepeatedKey('{"list":[{"a":1},{"b":1,"b":2}]}')).toBe('list[1].b');
    expect(findRepeatedKey('{"list":[[{"a":1,"a":1}]]}')).toBe('list[0][0].a');
  });

  it('allows the same key in two different objects', () => {
    expect(findRepeatedKey('{"a":{"x":1},"b":{"x":2},"c":[{"x":3},{"x":4}]}')).toBeUndefined();
  });
});

describe('the generator refuses a repeated key', () => {
  let root: string;
  let dir: string;
  let outPath: string;
  let errors: string[];

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'aavi-dupkey-'));
    dir = join(root, 'sources');
    outPath = join(root, 'registry.generated.ts');
    await cp(SOURCES, dir, { recursive: true });
    errors = [];
    vi.spyOn(console, 'error').mockImplementation((message: unknown) => {
      errors.push(String(message));
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it('fails naming the file and the path, and leaves the earlier output as it was', async () => {
    expect(await generate(dir, outPath)).toBe(0);
    const before = await readFile(outPath, 'utf8');

    await writeFile(join(dir, 'detroit.json'), withMapRepeat);
    expect(await generate(dir, outPath)).toBe(1);
    const message = errors.join('\n');
    expect(message).toContain('detroit.json');
    expect(message).toContain('utilitySide.raiseOnly[0].classMap.PB');
    expect(await readFile(outPath, 'utf8')).toBe(before);
  });

  it('fails on a repeated top-level key with the path key', async () => {
    await writeFile(join(dir, 'oslo.json'), '{"key":"oslo","order":50,"key":"oslo"}');
    expect(await generate(dir, outPath)).toBe(1);
    expect(errors.join('\n')).toContain('oslo.json: key');
  });
});

describe('agent-scope refuses a K.json with a repeated key', () => {
  const run: GitRunner = async () => ({ outcome: 'ok', stdout: 'M\0packages/sources/sources/detroit.json\0' });

  function depsReading(text: string): ScopeDeps {
    return { run, parseSpec, readText: () => text, isRegularFile: () => true };
  }

  it('prints the path and fails with spec-invalid', async () => {
    const lines: string[] = [];
    const code = await scope(['bot', 'bot', '/base', '/merge'], { out: (l) => lines.push(l) }, depsReading(withMapRepeat));
    expect(code).toBe(1);
    expect(lines).toContain('spec error at: "utilitySide.raiseOnly[0].classMap.PB"');
    expect(lines[lines.length - 1]).toBe('agent-scope: fail spec-invalid');
  });

  it('still passes the unchanged file', async () => {
    const lines: string[] = [];
    const code = await scope(['bot', 'bot', '/base', '/merge'], { out: (l) => lines.push(l) }, depsReading(base));
    expect(code).toBe(0);
    expect(lines[lines.length - 1]).toBe('agent-scope: pass');
  });
});
