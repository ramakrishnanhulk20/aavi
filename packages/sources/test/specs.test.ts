// Covers the registry and Detroit's spec. It does not cover the validator rules
// or any live call to the city server.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { queryCandidates } from '../src/feed.js';
import { specFor, specs } from '../src/specs.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

const WHOLE_LINE_0_2_0 = {
  Lead: 'lead',
  Galvanized: 'galvanized-requiring-replacement',
  'Lead Status Unknown': 'unknown',
  'Non-Lead': 'non-lead',
};

const MATERIAL_0_2_0 = {
  PB: 'lead',
  GI: 'galvanized-requiring-replacement',
  COP: 'non-lead',
  Copper: 'non-lead',
  CI: 'non-lead',
  DI: 'non-lead',
  PVC: 'non-lead',
  PE: 'non-lead',
  HDPE: 'non-lead',
  AC: 'non-lead',
  BS: 'non-lead',
};

const detroit = JSON.parse(readFileSync(join(PACKAGE_FOLDER, 'sources', 'detroit.json'), 'utf8'));

describe('sources/detroit.json', () => {
  it('keeps the whole-line class map of 0.2.0 entry by entry', () => {
    expect(detroit.wholeLine.field).toBe('FEDERALCLASSIFICATION');
    expect(detroit.wholeLine.classMap).toEqual(WHOLE_LINE_0_2_0);
  });

  it('keeps the utility side class map of 0.2.0 as a raise-only part', () => {
    expect(detroit.utilitySide.official).toBeUndefined();
    expect(detroit.utilitySide.raiseOnly).toHaveLength(1);
    expect(detroit.utilitySide.raiseOnly[0].field).toBe('PUBLICMATERIAL');
    expect(detroit.utilitySide.raiseOnly[0].classMap).toEqual(MATERIAL_0_2_0);
  });

  it('keeps the home side class map of 0.2.0 as a raise-only part', () => {
    expect(detroit.homeSide.official).toBeUndefined();
    expect(detroit.homeSide.raiseOnly).toHaveLength(1);
    expect(detroit.homeSide.raiseOnly[0].field).toBe('PRIVATEMATERIAL');
    expect(detroit.homeSide.raiseOnly[0].classMap).toEqual(MATERIAL_0_2_0);
  });

  it('uses the new address, exclusion and date fields', () => {
    expect(detroit.addressPattern).toBe('prefix');
    expect(detroit.exclude).toEqual({ field: 'SERVICETYPE', value: 'Fire Line' });
    expect(detroit.asOf).toEqual({ kind: 'none' });
    expect(detroit.excludeField).toBeUndefined();
    expect(detroit.excludeValue).toBeUndefined();
    expect(detroit.addressField).toBe('PROPERTYADDRESS');
  });
});

describe('the registry', () => {
  it('holds detroit', () => {
    expect([...specs.keys()]).toEqual(['detroit']);
    expect(specFor('detroit')?.key).toBe('detroit');
  });

  it('returns undefined for inherited names, the empty string and non-string keys', () => {
    for (const key of ['constructor', '__proto__', 'toString', '', 'Detroit']) {
      expect(specFor(key)).toBeUndefined();
    }
    for (const key of [undefined, null, 1, {}, ['detroit']]) {
      expect(specFor(key as unknown as string)).toBeUndefined();
    }
  });

  it('matches the files in sources/, and each key matches its filename', () => {
    const files = readdirSync(join(PACKAGE_FOLDER, 'sources'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -'.json'.length))
      .sort();
    expect(files).toEqual([...specs.keys()].sort());
    for (const [name, spec] of specs) expect(spec.key).toBe(name);
  });
});

describe('the registered Detroit spec', () => {
  const spec = specFor('detroit');

  it('has the same class maps as 0.2.0', () => {
    expect(spec?.wholeLine?.classMap).toEqual(WHOLE_LINE_0_2_0);
    expect(spec?.utilitySide?.raiseOnly?.[0]?.classMap).toEqual(MATERIAL_0_2_0);
    expect(spec?.homeSide?.raiseOnly?.[0]?.classMap).toEqual(MATERIAL_0_2_0);
  });

  it('has the expected exclude, address pattern and date kind', () => {
    expect(spec?.exclude).toEqual({ field: 'SERVICETYPE', value: 'Fire Line' });
    expect(spec?.addressPattern).toBe('prefix');
    expect(spec?.asOf).toEqual({ kind: 'none' });
  });

  it('still sends exactly the four declared fields in the candidate query', async () => {
    const fake = createFakeFetch(() => ({ json: { features: [] } }));
    await queryCandidates(spec as NonNullable<typeof spec>, '1=1', { fetch: fake.fetch });
    const sent = new URL(fake.urls[0] as string).searchParams.get('outFields');
    expect(sent).toBe('PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL');
  });
});