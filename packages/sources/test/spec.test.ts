// Does not cover network behaviour on a valid spec or how lookup uses one beyond refusing a bad one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { census, lookup } from '../src/index.js';
import { SpecError, detroitSpec, parseSpec } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { RUNS } from './helpers/propertyConfig.js';

const detroitText = readFileSync(join(PACKAGE_FOLDER, 'sources', 'detroit.json'), 'utf8');

function mutated(change: (obj: Record<string, unknown>) => void): string {
  const obj = JSON.parse(detroitText) as Record<string, unknown>;
  change(obj);
  return JSON.stringify(obj);
}

function rejection(text: string): SpecError {
  try {
    parseSpec(text);
  } catch (error) {
    expect(error).toBeInstanceOf(SpecError);
    return error as SpecError;
  }
  throw new Error('parseSpec accepted a spec it should reject');
}

describe('detroit.json', () => {
  const parsed: unknown = JSON.parse(detroitText);

  it('parses as a JSON object', () => {
    expect(typeof parsed).toBe('object');
    expect(parsed).not.toBeNull();
    expect(Array.isArray(parsed)).toBe(false);
  });

  it('holds exactly the 13 listed fields', () => {
    expect(Object.keys(parsed as object).sort()).toEqual(
      [
        'key', 'name', 'publisherPage', 'dialect', 'endpoint', 'locality', 'addressField',
        'wholeLineField', 'utilitySideField', 'homeSideField', 'excludeField', 'excludeValue', 'classMap',
      ].sort(),
    );
  });

  it('carries the approved values and no extra classMap keys', () => {
    expect(parsed).toStrictEqual({
      key: 'detroit',
      name: 'Detroit Water and Sewerage Department',
      publisherPage: 'https://detroitmi.gov/LSLR',
      dialect: 'arcgis',
      endpoint:
        'https://utility.arcgis.com/usrsvcs/servers/785ae3fe403c46e48434c9f3108f9c10/rest/services/Service_Lines_Public/FeatureServer/0',
      locality: { city: 'Detroit', state: 'MI' },
      addressField: 'PROPERTYADDRESS',
      wholeLineField: 'FEDERALCLASSIFICATION',
      utilitySideField: 'PUBLICMATERIAL',
      homeSideField: 'PRIVATEMATERIAL',
      excludeField: 'SERVICETYPE',
      excludeValue: 'Fire Line',
      classMap: {
        Lead: 'lead',
        Galvanized: 'galvanized-requiring-replacement',
        'Lead Status Unknown': 'unknown',
        'Non-Lead': 'non-lead',
      },
    });
  });

  it('uses https for endpoint and publisherPage', () => {
    for (const value of [detroitSpec.endpoint, detroitSpec.publisherPage]) {
      expect(new URL(value).protocol).toBe('https:');
    }
  });

  it('loads through detroitSpec to the same data', () => {
    expect(detroitSpec).toStrictEqual(parsed);
  });
});

describe('parseSpec rejections', () => {
  it('accepts the Detroit text', () => {
    expect(parseSpec(detroitText)).toStrictEqual(detroitSpec);
  });

  it('rejects invalid JSON', () => {
    expect(rejection('{ not json').message).toContain('not valid JSON');
  });

  it('rejects a top-level value that is not an object', () => {
    expect(rejection('[]').field).toBe('spec');
  });

  it('rejects a missing field and names it', () => {
    const error = rejection(mutated((o) => delete o.endpoint));
    expect(error.field).toBe('endpoint');
    expect(error.message).toContain('endpoint');
  });

  it('rejects an empty string and names the field', () => {
    expect(rejection(mutated((o) => (o.name = ''))).field).toBe('name');
  });

  it('rejects a non-https endpoint and names the field', () => {
    const error = rejection(mutated((o) => (o.endpoint = 'http://example.org/FeatureServer/0')));
    expect(error.field).toBe('endpoint');
    expect(error.message).toContain('https');
  });

  it('rejects a classMap value outside the four classes', () => {
    expect(rejection(mutated((o) => ((o.classMap as Record<string, string>).Lead = 'safe'))).field).toBe(
      'classMap.Lead',
    );
  });
});

// Feature: core-slice, Property 16: Invalid specs are rejected and cause zero Network_Calls
// Validates: Requirements 2.7
describe('Property 16: invalid specs are rejected and cause zero Network_Calls', () => {
  type Obj = Record<string, unknown>;
  interface Mutation {
    apply: (obj: Obj) => void;
    field: string;
  }

  const topFields = [
    'key', 'name', 'publisherPage', 'dialect', 'endpoint', 'locality', 'addressField',
    'wholeLineField', 'utilitySideField', 'homeSideField', 'excludeField', 'excludeValue', 'classMap',
  ];
  const textFields = topFields.filter((f) => f !== 'locality' && f !== 'classMap');
  const classKeys = Object.keys(detroitSpec.classMap);
  const wrongTypes: unknown[] = [42, null, true, ['x'], { a: 1 }];

  const removed = fc.constantFrom(...topFields).map(
    (field): Mutation => ({ field, apply: (o) => void delete o[field] }),
  );
  const added = fc.stringMatching(/^[a-z]{1,12}$/).map(
    (tail): Mutation => ({ field: `extra${tail}`, apply: (o) => void (o[`extra${tail}`] = 'x') }),
  );
  const wrongTyped = fc
    .tuple(fc.constantFrom(...textFields, 'locality', 'classMap'), fc.constantFrom(...wrongTypes))
    .map(([field, value]): Mutation => ({ field, apply: (o) => void (o[field] = value) }));
  const wrongLocality = fc
    .tuple(fc.constantFrom('city', 'state'), fc.constantFrom(...wrongTypes, ''))
    .map(
      ([part, value]): Mutation => ({
        field: `locality.${part}`,
        apply: (o) => void ((o.locality as Obj)[part] = value),
      }),
    );
  const emptied = fc.constantFrom(...textFields).map(
    (field): Mutation => ({ field, apply: (o) => void (o[field] = '') }),
  );
  const tooLong = fc
    .tuple(fc.constantFrom(...textFields), fc.integer({ min: 2049, max: 4000 }))
    .map(([field, length]): Mutation => ({ field, apply: (o) => void (o[field] = 'a'.repeat(length)) }));
  const badClass = fc
    .tuple(fc.constantFrom(...classKeys), fc.constantFrom('safe', 'Lead', '', 'non-lead ', 'LEAD'))
    .map(
      ([key, value]): Mutation => ({
        field: `classMap.${key}`,
        apply: (o) => void ((o.classMap as Obj)[key] = value),
      }),
    );
  const notHttps = fc
    .tuple(
      fc.constantFrom('endpoint', 'publisherPage'),
      fc.constantFrom('http://example.org/a', 'ftp://example.org/a', 'example.org/a', 'file:///a', 'not a url'),
    )
    .map(([field, value]): Mutation => ({ field, apply: (o) => void (o[field] = value) }));

  const mutation = fc.oneof(removed, added, wrongTyped, wrongLocality, emptied, tooLong, badClass, notHttps);

  it('parseSpec names the field, and lookup and census make no call', async () => {
    await fc.assert(
      fc.asyncProperty(mutation, async ({ apply, field }) => {
        const obj = JSON.parse(detroitText) as Obj;
        apply(obj);

        let error: unknown;
        try {
          parseSpec(JSON.stringify(obj));
        } catch (e) {
          error = e;
        }
        expect(error).toBeInstanceOf(SpecError);
        // Replacing a whole object (locality, classMap) with another object can fail on
        // one of its parts, so the named field may be the mutated field or a path under it.
        const named = (error as SpecError).field;
        expect(named === field || named.startsWith(`${field}.`)).toBe(true);
        expect((error as SpecError).message).toContain(named);

        const transport = createFakeFetch(() => ({ json: {} }));
        const bad = obj as unknown as SourceSpec;
        const looked = await lookup(bad, 'Main Street', { fetch: transport.fetch });
        expect(looked).toStrictEqual({ state: 'source-unavailable' });
        await expect(census(bad, { fetch: transport.fetch, now: () => new Date(0) })).rejects.toMatchObject({
          kind: 'bad-spec',
        });
        expect(transport.calls()).toBe(0);
      }),
      { numRuns: RUNS },
    );
  });
});
