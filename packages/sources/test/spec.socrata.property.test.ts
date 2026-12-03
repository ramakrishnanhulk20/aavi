// Covers the validator's Socrata rules and the spec round trip only.
// It does not cover the ArcGIS endpoint rule beyond "not held to the Socrata rule", class maps or the registry.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { declaredParts } from '../src/parts.js';
import { assertValidSpec, parseSpec, SpecError } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import { extendedSourceSpec, socrataId } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;

const hostLabel = fc.string({
  unit: fc.constantFrom(...[...'abcdefghijklmnopqrstuvwxyz0123456789']),
  minLength: 1,
  maxLength: 10,
});
// The last label starts with a letter, because a numeric last label makes URL read the host as an IPv4 address.
const host = fc.tuple(fc.array(hostLabel, { minLength: 1, maxLength: 2 }), hostLabel).map(([labels, last]) => [...labels, `x${last}`].join('.'));

function baseSpec(over: Record<string, unknown>): Record<string, unknown> {
  return {
    key: 'testcity',
    name: 'Test City Water',
    order: 1,
    testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
    fieldsHash: '0'.repeat(64),
    publisherPage: 'https://example.org/lead',
    dialect: 'socrata',
    endpoint: 'https://data.example.org/resource/abcd-1234.json',
    locality: { city: 'Testville', state: 'TS', stateFips: '99', placeGeoids: ['9900001'] },
    addressField: 'addr',
    addressPattern: 'prefix',
    asOf: { kind: 'none' },
    wholeLine: { field: 'cls', classMap: { L: 'lead' } },
    ...over,
  };
}

function rejection(spec: unknown): SpecError | null {
  try {
    assertValidSpec(spec);
    return null;
  } catch (error) {
    if (error instanceof SpecError) return error;
    throw error;
  }
}

describe('socrata spec validator properties', () => {
  // Feature: socrata-nys, Property 1: Only a reviewed Socrata endpoint is accepted
  // **Validates: Requirements 1.3, 1.4, 1.5, 1.6**
  it('accepts a Socrata endpoint only in the reviewed form', () => {
    const mutations: ((id: string, h: string) => { text: string; httpsOnly: boolean })[] = [
      (id, h) => ({ text: `https://${h}/resource/${id.toUpperCase()}.json`, httpsOnly: true }),
      (id, h) => ({ text: `https://${h}/resource/${id.slice(0, 7)}.json`, httpsOnly: true }),
      (id, h) => ({ text: `https://${h}/resource/${id}x.json`, httpsOnly: true }),
      (id, h) => ({ text: `https://${h}/resource/${id.replace('-', '')}.json`, httpsOnly: true }),
      (id, h) => ({ text: `https://${h}/resource/${id}.json?a=1`, httpsOnly: true }),
      (id, h) => ({ text: `https://${h}/resource/${id}.json#frag`, httpsOnly: true }),
      (id, h) => ({ text: `https://${h}:8443/resource/${id}.json`, httpsOnly: true }),
      (id, h) => ({ text: `https://user@${h}/resource/${id}.json`, httpsOnly: true }),
      (id, h) => ({ text: `https://${h}/resource/${id}.json/extra`, httpsOnly: true }),
      (id, h) => ({ text: `http://${h}/resource/${id}.json`, httpsOnly: false }),
    ];
    fc.assert(
      fc.property(socrataId, host, fc.nat({ max: mutations.length - 1 }), (id, h, which) => {
        expect(rejection(baseSpec({ endpoint: `https://${h}/resource/${id}.json` }))).toBeNull();

        const { text, httpsOnly } = mutations[which]!(id, h);
        // Upper-casing an id made only of digits changes nothing, so that draw is not a mutation.
        fc.pre(text !== `https://${h}/resource/${id}.json`);
        expect(rejection(baseSpec({ endpoint: text }))?.field).toBe('endpoint');
        // An ArcGIS spec is not held to the resource-path rule. Only the https rule still applies.
        const arcgis = rejection(baseSpec({ dialect: 'arcgis', endpoint: text }));
        if (httpsOnly) expect(arcgis).toBeNull();
        else expect(arcgis?.field).toBe('endpoint');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('accepts a generated id exactly when it is four and four lower-case letters or digits', () => {
    const idText = fc.oneof(
      socrataId,
      fc.string({ unit: fc.constantFrom(...[...'abcXYZ019-_.']), maxLength: 10 }),
    );
    fc.assert(
      fc.property(idText, (id) => {
        const error = rejection(baseSpec({ endpoint: `https://data.example.org/resource/${id}.json` }));
        if (/^[a-z0-9]{4}-[a-z0-9]{4}$/.test(id)) expect(error).toBeNull();
        else expect(error?.field).toBe('endpoint');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 2: Dialect, zipField and locality.city rules
  // **Validates: Requirements 1.1, 1.2, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7**
  it('accepts the dialect only when it is arcgis or socrata', () => {
    const dialect = fc.oneof(
      fc.constantFrom('arcgis', 'socrata', 'ARCGIS', 'Socrata', 'CKAN', ''),
      fc.string({ maxLength: 12 }),
    );
    fc.assert(
      fc.property(dialect, (value) => {
        const error = rejection(baseSpec({ dialect: value }));
        if (value === 'arcgis' || value === 'socrata') expect(error).toBeNull();
        else expect(error?.field).toBe('dialect');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('accepts a zipField only when it is a plain identifier', () => {
    const value = fc.oneof(
      fc.string({ maxLength: 12 }),
      fc.string({ unit: fc.constantFrom(...[...'abzAZ09_ -."\'']), maxLength: 10 }),
      fc.constantFrom('zip', 'n', 'N', 'nn', '', '9zip', 'zip code'),
      fc.constantFrom(null, 5, true, {}, ['zip']),
    );
    fc.assert(
      fc.property(value, (zip) => {
        const error = rejection(baseSpec({ zipField: zip }));
        const ok = typeof zip === 'string' && IDENTIFIER.test(zip) && zip !== 'n' && zip !== 'N' && zip !== 'addr' && zip !== 'cls';
        if (ok) expect(error).toBeNull();
        else expect(error).not.toBeNull();
        if (!ok && (typeof zip !== 'string' || zip !== 'addr') && zip !== 'cls') expect(error?.field).toBe('zipField');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('names the field and its first use when zipField repeats another declared field', () => {
    fc.assert(
      fc.property(extendedSourceSpec, (spec) => {
        fc.pre(spec.zipField !== undefined);
        const first = rejection({ ...spec, zipField: spec.addressField });
        expect(first?.field).toBe('zipField');
        expect(first?.message).toContain(spec.addressField);
        expect(first?.message).toContain('addressField');

        // A declared part comes after zipField in the duplicate check, so the part is the second use.
        const part = declaredParts(spec)[0];
        fc.pre(part !== undefined);
        const second = rejection({ ...spec, zipField: part!.part.field, addressField: spec.addressField });
        expect(second?.field).toBe(`${part!.path}.field`);
        expect(second?.message).toContain(part!.part.field);
        expect(second?.message).toContain('first used at zipField');
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('requires locality.city exactly when the spec has no zipField', () => {
    fc.assert(
      fc.property(extendedSourceSpec, (spec) => {
        expect(rejection(spec)).toBeNull();
        const { city: _city, ...noCity } = spec.locality;
        const stripped = { ...spec, locality: noCity } as unknown;
        const error = rejection(stripped);
        if (spec.zipField !== undefined) expect(error).toBeNull();
        else expect(error?.field).toBe('locality.city');
        // A city that is present must still be non-empty text.
        expect(rejection({ ...spec, locality: { ...noCity, city: '' } })?.field).toBe('locality.city');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 3: groupTimeoutMs is a whole number from 1,000 to 120,000
  // **Validates: Requirements 11.1, 11.2, 11.3, 11.8**
  it('accepts groupTimeoutMs only as a whole number from 1000 to 120000', () => {
    const value = fc.oneof(
      fc.integer({ min: 1000, max: 120000 }),
      fc.integer({ min: -5000, max: 130000 }),
      fc.double({ noNaN: false }),
      fc.constantFrom(999, 1000, 120000, 120001, 1.5, -1, NaN, Infinity, -Infinity, null, true, false, '120000', '', {}, []),
      fc.string({ maxLength: 8 }),
    );
    fc.assert(
      fc.property(value, (group) => {
        const error = rejection(baseSpec({ groupTimeoutMs: group }));
        const ok = typeof group === 'number' && Number.isInteger(group) && group >= 1000 && group <= 120000;
        if (ok) expect(error).toBeNull();
        else expect(error?.field).toBe('groupTimeoutMs');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('never compares groupTimeoutMs with timeoutMs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 30000 }),
        fc.integer({ min: 1000, max: 120000 }),
        (timeoutMs, groupTimeoutMs) => {
          expect(rejection(baseSpec({ timeoutMs, groupTimeoutMs }))).toBeNull();
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: socrata-nys, Property 4: Spec round trip
  // **Validates: Requirements 1.7, 8.8, 11.10**
  it('parses, serializes and parses again to an equal spec', () => {
    fc.assert(
      fc.property(extendedSourceSpec, (spec: SourceSpec) => {
        const first = parseSpec(JSON.stringify(spec));
        const second = parseSpec(JSON.stringify(first));
        expect(second).toEqual(first);
        expect(first).toEqual(spec);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
