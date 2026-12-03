// Not covered here: the git side of the scope check and the shape of every line, only the
// printed marker for match-affecting changes. The tests inject the git runner and the spec reader.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOWARD_NON_LEAD_SUFFIX, main, type ScopeDeps } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';

const MARK = 'changes which record answers';
const BASE_TEXT = readFileSync(new URL('../sources/nys.json', import.meta.url), 'utf8');

function edit(change: (spec: Record<string, any>) => void): string {
  const spec = JSON.parse(BASE_TEXT) as Record<string, any>;
  change(spec);
  return JSON.stringify(spec);
}

async function run(mergeText: string): Promise<{ lines: string[]; code: number }> {
  const deps: ScopeDeps = {
    run: async () => ({ outcome: 'ok', stdout: 'M\0packages/sources/sources/nys.json\0' }),
    parseSpec: (text) => JSON.parse(text) as SourceSpec,
    readText: (path) => (path.includes('merge') ? mergeText : BASE_TEXT),
    isRegularFile: () => true,
  };
  const lines: string[] = [];
  const code = await main(['bot', 'bot', 'base', 'merge'], { out: (l) => lines.push(l) }, deps);
  return { lines, code };
}

function marked(lines: string[]): string[] {
  return lines.filter((l) => l.includes(MARK));
}

describe('agent-scope marks changes that alter which record answers', () => {
  it('marks a changed part field', async () => {
    const { lines } = await run(edit((s) => (s.wholeLine.field = 'other_field')));
    expect(marked(lines).some((l) => l.includes('wholeLine'))).toBe(true);
  });

  it('marks a changed part role', async () => {
    const { lines } = await run(
      edit((s) => {
        const part = s.utilitySide.raiseOnly.shift();
        s.utilitySide.official = part;
      }),
    );
    expect(marked(lines).some((l) => l.includes('utilitySide'))).toBe(true);
  });

  it('marks a changed locality', async () => {
    const { lines } = await run(edit((s) => (s.locality.stateFips = '37')));
    expect(marked(lines).some((l) => l.includes('locality'))).toBe(true);
  });

  it('marks a changed zipField, unitField and exclude', async () => {
    const { lines } = await run(
      edit((s) => {
        s.zipField = 'other_zip';
        s.unitField = 'unit';
        s.exclude = { field: 'status', value: 'void' };
      }),
    );
    for (const name of ['zipField', 'unitField', 'exclude']) {
      expect(marked(lines).some((l) => l.includes(name))).toBe(true);
    }
  });

  it('marks a changed endpoint host', async () => {
    const { lines } = await run(edit((s) => (s.endpoint = 'https://elsewhere.example.org/resource/j63k-4n92.json')));
    expect(marked(lines).some((l) => l.includes('endpoint'))).toBe(true);
  });

  it('marks a changed fieldsHash', async () => {
    const { lines } = await run(edit((s) => (s.fieldsHash = 'a'.repeat(64))));
    expect(marked(lines).some((l) => l.includes('fieldsHash'))).toBe(true);
  });

  it('marks a changed endpoint path on the same host', async () => {
    const { lines } = await run(edit((s) => (s.endpoint = 'https://health.data.ny.gov/resource/zzzz-0000.json')));
    expect(marked(lines).some((l) => l.includes('endpoint'))).toBe(true);
  });

  it('marks a changed addressField, addressPattern and asOf', async () => {
    const { lines } = await run(
      edit((s) => {
        s.addressField = 'other_address';
        s.addressPattern = 'spaced';
        s.asOf = { kind: 'none' };
      }),
    );
    for (const name of ['addressField', 'addressPattern', 'asOf']) {
      expect(marked(lines).some((l) => l.includes(name))).toBe(true);
    }
  });

  it('marks a key the code has never named', async () => {
    const { lines } = await run(edit((s) => (s.someNewKey = 'x')));
    expect(marked(lines).some((l) => l.includes('someNewKey'))).toBe(true);
  });

  it('prints no mark when nothing that picks the record changed', async () => {
    const { lines, code } = await run(BASE_TEXT);
    expect(marked(lines)).toEqual([]);
    expect(code).toBe(0);
  });

  it('cuts every printed line at 200 characters', async () => {
    const { lines } = await run(edit((s) => (s.locality.city = 'x'.repeat(500))));
    expect(marked(lines).length).toBeGreaterThan(0);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(200);
  });

  it('still prints a class map change toward non-lead with its mark', async () => {
    const { lines } = await run(edit((s) => (s.wholeLine.classMap['Lead'] = 'non-lead')));
    expect(lines.some((l) => l.endsWith(TOWARD_NON_LEAD_SUFFIX))).toBe(true);
  });
});
