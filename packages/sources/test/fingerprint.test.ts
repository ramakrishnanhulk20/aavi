// Does not cover the hash function itself or the field-list cache. It checks the command's output, that a
// failed read prints a kind word and never a field name or a raw value, and that a missing covered name
// stops the command and is named.
// Requirements 1.5, 1.7.
import { describe, expect, it } from 'vitest';
import { main } from '../scripts/fingerprint.js';
import { fieldCoverage, specFingerprint } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { liveNames, withFieldList } from './helpers/fieldListStub.js';

const detroit = specFor('detroit') as SourceSpec;
const pittsburgh = specFor('pittsburgh') as SourceSpec;

function liveFields() {
  const names = [...fieldCoverage(detroit)];
  return [
    ...names.map((name) => ({ name, type: 'esriFieldTypeString' })),
    { name: 'UNRELATED_COLUMN_X', type: 'esriFieldTypeString' },
  ];
}

async function run(argv: string[], reply: Scripted) {
  const fake = createFakeFetch(() => reply);
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fake.fetch });
  return { out, err, code, fake };
}

async function runWithout(key: string, spec: SourceSpec, without: string[]) {
  const fake = createFakeFetch(withFieldList(spec, () => undefined, without));
  const out: string[] = [];
  const err: string[] = [];
  const code = await main([key], { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fake.fetch });
  return { out, err, code };
}

describe('fingerprint command', () => {
  it('prints only the live hash for a source key', async () => {
    const fields = liveFields();
    const { out, err, code } = await run(['detroit'], { json: { fields } });
    const expected = specFingerprint(detroit, fields.filter((f) => f.name !== 'UNRELATED_COLUMN_X'));
    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out).toEqual([expected]);
    expect(out[0]).toMatch(/^[0-9a-f]{64}$/);
  });

  it('prints error: <kind> on a failed read and no field name or value', async () => {
    const { out, err, code } = await run(['detroit'], { fault: 'malformed-json' });
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^error: [a-z-]+$/);
    const text = [...out, ...err].join('\n');
    for (const field of liveFields()) expect(text).not.toContain(field.name);
  });

  it('prints error: unknown-source for a key that is not registered', async () => {
    const { err, code, fake } = await run(['nosuchcity'], { json: { fields: [] } });
    expect(code).toBe(1);
    expect(err).toEqual(['error: unknown-source']);
    expect(fake.calls()).toBe(0);
  });

  it('exits non-zero, prints no hash and names the missing field', async () => {
    const { out, err, code } = await runWithout('detroit', detroit, ['SERVICETYPE']);
    expect(code).not.toBe(0);
    expect(out.filter((l) => /^[0-9a-f]{64}$/.test(l))).toEqual([]);
    expect([...out, ...err].join('\n')).toContain('SERVICETYPE');
  });

  it('names every missing field when several are gone', async () => {
    const { out, err, code } = await runWithout('detroit', detroit, ['SERVICETYPE', 'PUBLICMATERIAL']);
    expect(code).not.toBe(0);
    const text = [...out, ...err].join('\n');
    expect(text).toContain('SERVICETYPE');
    expect(text).toContain('PUBLICMATERIAL');
  });

  it('refuses a joined Pittsburgh list that lacks one address-table field', async () => {
    const lost = liveNames(pittsburgh).find((n) => n.endsWith('PROPERTYZIP')) as string;
    const { out, err, code } = await runWithout('pittsburgh', pittsburgh, [lost]);
    expect(code).not.toBe(0);
    expect(out.filter((l) => /^[0-9a-f]{64}$/.test(l))).toEqual([]);
    expect([...out, ...err].join('\n')).toContain('PROPERTYZIP');
  });
});
