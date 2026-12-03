// Does not cover the value lines, the counts or the other gate verdicts. gate.test.ts holds those.
// It checks only the structural check: the live field hash against the spec's fieldsHash.
// Requirements 1.6, 1.8.
import { describe, expect, it } from 'vitest';
import { main, type Registry } from '../scripts/gate.js';
import { specFingerprint } from '../src/feed.js';
import { assertValidSpec } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

const KEY = 'zzgatehash';
const HOST = 'gate-hash-fixture.example';
const ZEROS = '0'.repeat(64);

function specWith(fieldsHash: string): SourceSpec {
  const spec = {
    key: KEY,
    name: 'Fixture Water Department',
    order: 1,
    testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
    publisherPage: `https://${HOST}/lead`,
    dialect: 'arcgis',
    endpoint: `https://${HOST}/arcgis/rest/services/Lines/FeatureServer/0`,
    locality: { city: 'Fixtureville', state: 'MI', stateFips: '26', placeGeoids: ['2622000'] },
    addressField: 'ADDR',
    addressPattern: 'prefix',
    asOf: { kind: 'none' },
    fieldsHash,
    wholeLine: { field: 'W', classMap: { Lead: 'lead', 'Non-Lead': 'non-lead', Unknown: 'unknown' } },
  } as unknown as SourceSpec;
  assertValidSpec(spec);
  return spec;
}

const LIVE = [
  { name: 'ADDR', type: 'esriFieldTypeString' },
  { name: 'W', type: 'esriFieldTypeString' },
  { name: 'OBJECTID', type: 'esriFieldTypeOID' },
];

function feed() {
  return createFakeFetch((url) => {
    if (url.searchParams.has('returnCountOnly')) return { json: { count: 7 } };
    if (url.searchParams.has('outStatistics')) {
      return { json: { features: [{ attributes: { W: 'Non-Lead', n: 7 } }] } };
    }
    return { json: { fields: LIVE } };
  });
}

async function run(spec: SourceSpec, fake: Pick<ReturnType<typeof feed>, 'fetch'>) {
  const registry: Registry = { specFor: (key) => (key === KEY ? spec : undefined) };
  const out: string[] = [];
  const err: string[] = [];
  const code = await main([KEY], { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fake.fetch }, async () => registry);
  return { out, err, code };
}

describe('gate: field hash check', () => {
  it('fails with fields-changed and prints both hashes when the live hash differs', async () => {
    const fake = feed();
    const spec = specWith(ZEROS);
    const live = specFingerprint(spec, LIVE);
    const { out, code } = await run(spec, fake);
    expect(code).toBe(1);
    expect(out).toContain(`fields sha256 live: ${live}`);
    expect(out).toContain(`fields sha256 spec: ${ZEROS}`);
    expect(out.at(-1)).toBe('gate: fail fields-changed');
    expect(out.filter((l) => l.startsWith('value\t') || l.startsWith('rows '))).toEqual([]);
    expect(fake.calls()).toBe(1);
  });

  it('does not fail on fields when the hashes match', async () => {
    const probe = specWith(ZEROS);
    const live = specFingerprint(probe, LIVE);
    expect(live).toMatch(/^[0-9a-f]{64}$/);
    const { out } = await run(specWith(live), feed());
    expect(out).toContain(`fields sha256 live: ${live}`);
    expect(out).toContain(`fields sha256 spec: ${live}`);
    expect(out).not.toContain('gate: fail fields-changed');
  });

  it('fails and prints the missing names when the live list lacks a covered field', async () => {
    const without = LIVE.filter((f) => f.name !== 'ADDR');
    const fake = createFakeFetch((url) => {
      if (url.searchParams.has('returnCountOnly')) return { json: { count: 7 } };
      if (url.searchParams.has('outStatistics')) {
        return { json: { features: [{ attributes: { W: 'Non-Lead', n: 7 } }] } };
      }
      return { json: { fields: without } };
    });
    const { out, err, code } = await run(specWith(ZEROS), fake);
    expect(code).toBe(1);
    const text = [...out, ...err].join('\n');
    expect(text).toMatch(/\bADDR\b/);
    expect(out.at(-1)).toMatch(/^gate: fail /);
    expect(out.filter((l) => l.startsWith('value\t') || l.startsWith('rows '))).toEqual([]);
  });
});
