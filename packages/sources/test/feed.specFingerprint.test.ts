// Does not cover the hash function, the cache window or random spec shapes. Those are in
// feed.fieldFingerprint.property.test.ts and feed.specFingerprint.property.test.ts.
// It runs the ten registered specs against recorded-shape field lists with one covered name removed.
// The lists are built from the spec's own names, so no city's real columns are claimed.
import { describe, expect, it } from 'vitest';
import { SpecError, assertValidSpec } from '../src/spec.js';
import { fieldCoverage, specFingerprint } from '../src/feed.js';
import { declaredParts } from '../src/parts.js';
import { checkFields } from '../src/route.js';
import { specFor, specs } from '../src/specs.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch, type Route, type Scripted } from './helpers/fakeFetch.js';
import { freshClock, liveNames, liveSpec, withFieldList } from './helpers/fieldListStub.js';

const ALL: SourceSpec[] = [...specs.values()];

// Coverage holds names with their table prefix. These checks look at the field names alone.
const unprefixed = (spec: SourceSpec): string[] => [...new Set(fieldCoverage(spec).map((n) => n.replace(/^[al]\./, '')))];

function depsFor(route: Route): Deps {
  return { now: freshClock(), fetch: createFakeFetch(route).fetch };
}

describe('fieldCoverage', () => {
  it.each(ALL.map((s) => [s.key, s] as const))('%s: names every field the spec reads', (_key, spec) => {
    const covered = unprefixed(spec);
    expect(covered).toContain(spec.addressField);
    for (const declared of declaredParts(spec)) expect(covered).toContain(declared.part.field);
    if (spec.exclude !== undefined) expect(covered).toContain(spec.exclude.field);
    if (spec.addressTable !== undefined) {
      expect(covered).toContain(spec.addressTable.key);
      expect(covered).toContain(spec.addressTable.leadKey);
    }
    for (const optional of [spec.houseNumberField, spec.fractionField, spec.unitField, spec.cityField, spec.zipField]) {
      if (optional !== undefined) expect(covered).toContain(optional);
    }
    if (spec.asOf.kind === 'row-field') expect(covered).toContain(spec.asOf.field);
  });

  it('holds exclude.field for Detroit and both join keys for Pittsburgh', () => {
    expect(unprefixed(specFor('detroit') as SourceSpec)).toContain('SERVICETYPE');
    const covered = unprefixed(specFor('pittsburgh') as SourceSpec);
    expect(covered).toContain('PARID');
    expect(covered).toContain('parcel_id');
  });

  // checkDuplicateFields lists a spec's fields. A name it refuses as a repeat must be a covered name.
  it.each(ALL.map((s) => [s.key, s] as const))('%s: shares its field lister with the duplicate-name check', (_key, spec) => {
    const covered = unprefixed(spec);
    const joinKeys = spec.addressTable === undefined ? [] : [spec.addressTable.key, spec.addressTable.leadKey];
    for (const name of covered) {
      if (name === spec.addressField || joinKeys.includes(name)) continue;
      const clash = { ...spec, addressField: name };
      let refused: unknown;
      try {
        assertValidSpec(clash);
      } catch (e) {
        refused = e;
      }
      expect(refused, name).toBeInstanceOf(SpecError);
      expect((refused as SpecError).message, name).toContain('repeats the field name');
    }
  });
});

describe('specFingerprint and checkFields with one covered name removed', () => {
  it.each(ALL.map((s) => [s.key, s] as const))('%s: the full list is ok', async (_key, spec) => {
    const live = liveSpec(spec);
    const route = withFieldList(live, () => undefined);
    expect(await checkFields(live, depsFor(route))).toBe('ok');
  });

  it.each(ALL.map((s) => [s.key, s] as const))('%s: any one missing name gives fields-missing and source-changed', async (_key, spec) => {
    const live = liveSpec(spec);
    const present = liveNames(live).map((name) => ({ name, type: 'text' }));
    for (const name of liveNames(live)) {
      expect(specFingerprint(live, present.filter((f) => f.name !== name)), name).toBe('fields-missing');
      const route = withFieldList(live, () => undefined, [name]);
      expect(await checkFields(live, depsFor(route)), name).toBe('source-changed');
    }
  });
});

describe('Pittsburgh joined fields', () => {
  const pittsburgh = liveSpec(specFor('pittsburgh') as SourceSpec);

  it('lists its joined names under l. and a.', () => {
    const names = liveNames(pittsburgh);
    expect(names).toContain('a.PROPERTYADDRESS');
    expect(names).toContain('l.public_status');
  });

  it('gives source-changed when a joined address-table field changes type', async () => {
    const base = withFieldList(pittsburgh, () => undefined);
    const route: Route = (url, call) => {
      const reply = base(url, call);
      const json = reply?.json as { result?: { fields?: { id: string; type: string }[] } } | undefined;
      const fields = json?.result?.fields;
      if (fields === undefined) return reply;
      const changed = fields.map((f) => (f.id === 'PROPERTYADDRESS' ? { ...f, type: 'int' } : f));
      return { ...reply, json: { ...json, result: { ...json?.result, fields: changed } } } as Scripted;
    };
    expect(await checkFields(pittsburgh, depsFor(route))).toBe('source-changed');
  });

  it('gives source-changed when a joined field is renamed in its table', async () => {
    const base = withFieldList(pittsburgh, () => undefined);
    const route: Route = (url, call) => {
      const reply = base(url, call);
      const json = reply?.json as { result?: { fields?: { id: string; type: string }[] } } | undefined;
      const fields = json?.result?.fields;
      if (fields === undefined) return reply;
      const renamed = fields.map((f) => (f.id === 'PROPERTYZIP' ? { ...f, id: 'PROPERTYZIP2' } : f));
      return { ...reply, json: { ...json, result: { ...json?.result, fields: renamed } } } as Scripted;
    };
    expect(await checkFields(pittsburgh, depsFor(route))).toBe('source-changed');
  });

  it('refuses a list that holds the names without their table prefix', () => {
    const bare = unprefixed(pittsburgh).map((name) => ({ name, type: 'text' }));
    expect(specFingerprint(pittsburgh, bare)).toBe('fields-missing');
  });
});
