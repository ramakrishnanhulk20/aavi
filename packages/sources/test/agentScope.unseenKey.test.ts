// Not covered here: printing, the 200 character cut and the command entry point.
// This file checks that the match field diff walks the whole spec and does not read a fixed key list.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diffClassMaps, diffMatchFields } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';

const BASE = JSON.parse(
  readFileSync(new URL('../sources/nys.json', import.meta.url), 'utf8'),
) as SourceSpec;

function edit(change: (spec: Record<string, any>) => void): SourceSpec {
  const spec = JSON.parse(JSON.stringify(BASE)) as Record<string, any>;
  change(spec);
  return spec as unknown as SourceSpec;
}

function fieldsOf(next: SourceSpec): string[] {
  return diffMatchFields(BASE, next).map((l) => l.field);
}

describe('match field diff prints every changed key', () => {
  const keyCases: ReadonlyArray<[string, (s: Record<string, any>) => void, string]> = [
    ['addressField', (s) => (s.addressField = 'other_address'), 'addressField'],
    ['addressPattern', (s) => (s.addressPattern = 'spaced'), 'addressPattern'],
    ['resource', (s) => (s.resource = '2ddfd798-b71a-4f78-bc17-8c54c6a30511'), 'resource'],
    [
      'addressTable',
      (s) => (s.addressTable = { resource: '65855e14-549e-4992-b5be-d629afc676fa', key: 'PARID', leadKey: 'parcel_id' }),
      'addressTable',
    ],
    ['dialect', (s) => (s.dialect = 'arcgis'), 'dialect'],
    ['asOf', (s) => (s.asOf = { kind: 'row-field', field: 'Published_Date' }), 'asOf'],
  ];

  for (const [name, change, token] of keyCases) {
    it(`prints a changed ${name}`, () => {
      const lines = fieldsOf(edit(change));
      expect(lines.some((f) => f.includes(token))).toBe(true);
    });
  }

  it('prints a changed endpoint path when the host stays the same', () => {
    const next = edit((s) => (s.endpoint = 'https://health.data.ny.gov/resource/zzzz-0000.json'));
    expect(new URL(next.endpoint).host).toBe(new URL(BASE.endpoint).host);
    expect(fieldsOf(next).some((f) => f.includes('endpoint'))).toBe(true);
  });

  it('prints a key the code has never named', () => {
    const lines = fieldsOf(edit((s) => (s.someNewKey = 'x')));
    expect(lines.some((f) => f.includes('someNewKey'))).toBe(true);
  });

  it('prints a never-named key nested inside another object, with its full path', () => {
    const lines = fieldsOf(edit((s) => (s.someNewKey = { inner: { leaf: 1 } })));
    expect(lines).toContain('someNewKey.inner.leaf');
  });

  it('prints a never-named key nested inside a part', () => {
    const lines = fieldsOf(edit((s) => (s.wholeLine.futureSetting = 'on')));
    expect(lines.some((f) => f.includes('wholeLine') && f.includes('futureSetting'))).toBe(true);
  });

  it('prints an added key as a change from none', () => {
    const lines = diffMatchFields(BASE, edit((s) => (s.someNewKey = 'x')));
    const line = lines.find((l) => l.field.includes('someNewKey'));
    expect(line?.before).toBe('none');
    expect(line?.after).not.toBe('none');
  });

  it('prints a removed key as a change to none', () => {
    const lines = diffMatchFields(BASE, edit((s) => delete s.zipField));
    const line = lines.find((l) => l.field.includes('zipField'));
    expect(line?.before).not.toBe('none');
    expect(line?.after).toBe('none');
  });
});

describe('class maps stay with the class map diff', () => {
  it('prints nothing from the match diff for a class map change at any part', () => {
    const next = edit((s) => {
      s.wholeLine.classMap['zzz'] = 'lead';
      s.utilitySide.raiseOnly[0].classMap['Copper'] = 'unknown';
      s.homeSide.raiseOnly[0].classMap['Lead'] = 'non-lead';
    });
    expect(diffMatchFields(BASE, next)).toEqual([]);
    expect(diffClassMaps(BASE, next).length).toBeGreaterThan(0);
  });

  it('prints nothing for an identical spec', () => {
    expect(diffMatchFields(BASE, edit(() => {}))).toEqual([]);
  });
});
