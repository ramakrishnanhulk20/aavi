// Feature: m8-fixes-2, Property 2: A joined field is looked up under its prefixed name, in every table that reads it.
// **Validates: Requirements 1.5, 1.11, 1.13, 1.14**
// Covers specFingerprint on a joined CKAN spec against a live list, with each covered name written as l.<name> or a.<name>,
// and a name read from both tables (a shared join key, a lead field named like an address column) held under both prefixes.
// Does not cover ArcGIS or Socrata specs, a CKAN spec without an address table, the coded-value hash,
// the field-list read itself, or any live city server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fieldListPrefix } from '../src/dialects/ckan.js';
import { fieldCoverage, specFingerprint, type FieldInfo } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const pittsburgh = specFor('pittsburgh') as SourceSpec;

const name = fc.stringMatching(/^[A-Za-z][A-Za-z0-9_]{1,10}$/);

// A joined spec shaped like Pittsburgh's, with its own field names and with the optional address columns present or absent.
const joinedSpec: fc.Arbitrary<SourceSpec> = fc
  .record({
    names: fc.uniqueArray(name, { minLength: 9, maxLength: 9 }),
    unit: fc.boolean(),
    fraction: fc.boolean(),
    city: fc.boolean(),
  })
  .map(({ names, unit, fraction, city }) => {
    const [address, house, zip, unitName, fractionName, cityName, utility, home, key] = names as [
      string, string, string, string, string, string, string, string, string,
    ];
    return {
      ...pittsburgh,
      addressField: address,
      houseNumberField: house,
      zipField: zip,
      unitField: unit ? unitName : undefined,
      fractionField: fraction ? fractionName : undefined,
      cityField: city ? cityName : undefined,
      addressTable: { resource: 'address-table', key, leadKey: `${key}_lead` },
      utilitySide: { official: { ...pittsburgh.utilitySide!.official!, field: utility } },
      homeSide: { official: { ...pittsburgh.homeSide!.official!, field: home } },
    } as SourceSpec;
  });

// Coverage may hold bare names or names already tagged with their table, so a tagged name is kept as it is.
function prefixedLive(spec: SourceSpec): FieldInfo[] {
  return fieldCoverage(spec).map((n) => ({ name: /^[al]\./.test(n) ? n : fieldListPrefix(spec, n), type: 'text' }));
}

// A joined spec in which one name is read from both tables: the join key shared by both tables, and
// optionally a lead-table field that carries the same name as the address table's ZIP column.
const sharedNameSpec: fc.Arbitrary<{ spec: SourceSpec; shared: string[] }> = fc
  .record({
    names: fc.uniqueArray(name, { minLength: 9, maxLength: 9 }),
    shareZip: fc.boolean(),
  })
  .map(({ names, shareZip }) => {
    const [address, house, zip, utility, home, key] = names as [string, string, string, string, string, string];
    const spec = {
      ...pittsburgh,
      addressField: address,
      houseNumberField: house,
      zipField: zip,
      unitField: undefined,
      fractionField: undefined,
      cityField: undefined,
      addressTable: { resource: 'address-table', key, leadKey: key },
      utilitySide: { official: { ...pittsburgh.utilitySide!.official!, field: shareZip ? zip : utility } },
      homeSide: { official: { ...pittsburgh.homeSide!.official!, field: home } },
    } as SourceSpec;
    return { spec, shared: shareZip ? [key, zip] : [key] };
  });

// A live list holding every covered name in both tables for each shared name, minus the entries named in `drop`.
function sharedLive(spec: SourceSpec, shared: string[], drop: string[] = []): FieldInfo[] {
  const names = new Set<string>([...prefixedLive(spec).map((f) => f.name), ...shared.flatMap((n) => [`a.${n}`, `l.${n}`])]);
  for (const d of drop) names.delete(d);
  return [...names].map((n) => ({ name: n, type: 'text' }));
}

// Columns the spec never reads. They must never rescue a missing covered name.
const decoys: FieldInfo[] = [
  { name: 'l.unread_column', type: 'text' },
  { name: 'a.unread_column', type: 'text' },
];

function isHash(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

describe('Property 2: a Pittsburgh-joined field is looked up under its prefixed name', () => {
  it('prefixes address-table fields with a. and the rest with l.', () => {
    fc.assert(
      fc.property(joinedSpec, (spec) => {
        const addressSide = new Set(
          [spec.addressField, spec.houseNumberField, spec.zipField, spec.fractionField, spec.unitField, spec.cityField].filter(
            (n): n is string => n !== undefined,
          ),
        );
        for (const n of fieldCoverage(spec)) {
          if (addressSide.has(n)) expect(fieldListPrefix(spec, n)).toBe(`a.${n}`);
          else expect(fieldListPrefix(spec, n)).toMatch(/^[la]\./);
        }
        expect(fieldListPrefix(spec, spec.addressField)).toBe(`a.${spec.addressField}`);
        expect(fieldListPrefix(spec, spec.utilitySide!.official!.field)).toBe(`l.${spec.utilitySide!.official!.field}`);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives a hash when every covered name is present under its prefix', () => {
    fc.assert(
      fc.property(joinedSpec, (spec) => {
        const live = [...prefixedLive(spec), ...decoys];
        const result = specFingerprint(spec, live);
        expect(result).not.toBe('fields-missing');
        expect(isHash(result)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives fields-missing when one prefixed name is dropped', () => {
    fc.assert(
      fc.property(joinedSpec, fc.nat(), (spec, pick) => {
        const live = prefixedLive(spec);
        const at = pick % live.length;
        const without = [...live.slice(0, at), ...live.slice(at + 1), ...decoys];
        expect(specFingerprint(spec, without)).toBe('fields-missing');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives fields-missing when one prefixed name is renamed', () => {
    fc.assert(
      fc.property(joinedSpec, fc.nat(), (spec, pick) => {
        const live = prefixedLive(spec);
        const at = pick % live.length;
        const renamed = live.map((f, i) => (i === at ? { ...f, name: `${f.name}!` } : f));
        expect(specFingerprint(spec, [...renamed, ...decoys])).toBe('fields-missing');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives fields-missing when a covered name is listed without its prefix', () => {
    fc.assert(
      fc.property(joinedSpec, fc.nat(), (spec, pick) => {
        const live = prefixedLive(spec);
        const at = pick % live.length;
        const bare = live.map((f, i) => (i === at ? { ...f, name: f.name.slice(2) } : f));
        expect(specFingerprint(spec, [...bare, ...decoys])).toBe('fields-missing');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('covers a name read from both tables under both prefixes', () => {
    fc.assert(
      fc.property(sharedNameSpec, ({ spec, shared }) => {
        const coverage = fieldCoverage(spec);
        for (const n of shared) {
          expect(coverage).toContain(`a.${n}`);
          expect(coverage).toContain(`l.${n}`);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives a hash when a shared name is listed under both prefixes', () => {
    fc.assert(
      fc.property(sharedNameSpec, ({ spec, shared }) => {
        expect(isHash(specFingerprint(spec, [...sharedLive(spec, shared), ...decoys]))).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('refuses a live list that holds a shared name under one prefix only', () => {
    fc.assert(
      fc.property(sharedNameSpec, fc.nat(), fc.boolean(), ({ spec, shared }, pick, dropAddress) => {
        const n = shared[pick % shared.length]!;
        const live = sharedLive(spec, shared, [dropAddress ? `a.${n}` : `l.${n}`]);
        expect(specFingerprint(spec, [...live, ...decoys])).toBe('fields-missing');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('changes the fingerprint when the live l. key entry changes, with the same key in both tables', () => {
    fc.assert(
      fc.property(sharedNameSpec, ({ spec }) => {
        const key = spec.addressTable!.key;
        const base = [...sharedLive(spec, [key]), ...decoys];
        const changed = base.map((f) => (f.name === `l.${key}` ? { ...f, type: 'int' } : f));
        const before = specFingerprint(spec, base);
        const after = specFingerprint(spec, changed);
        expect(isHash(before)).toBe(true);
        expect(isHash(after)).toBe(true);
        expect(after).not.toBe(before);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('refuses a real Pittsburgh list that lists every name unprefixed', () => {
    const bare = fieldCoverage(pittsburgh).map((n) => ({ name: n.replace(/^[al]\./, ''), type: 'text' }));
    expect(specFingerprint(pittsburgh, bare)).toBe('fields-missing');
  });
});
