// Covers only the validator's ckan, table and split rules and the spec round trip.
// It does not cover SQL text, replies, the shipped Pittsburgh file or any network call.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assertValidSpec, parseSpec, SpecError } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import {
  ckanEndpointFor,
  ckanHost,
  ckanSourceSpec,
  resourceId,
  specFieldName,
  wideSourceSpec,
} from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Loose = Record<string, unknown>;

function rejection(spec: unknown): SpecError | null {
  try {
    assertValidSpec(spec);
    return null;
  } catch (error) {
    if (error instanceof SpecError) return error;
    throw error;
  }
}

const loose = (spec: SourceSpec): Loose => ({ ...(spec as unknown as Loose) });
const without = (spec: Loose, key: string): Loose => {
  const copy = { ...spec };
  delete copy[key];
  return copy;
};

describe('ckan endpoint and dialect', () => {
  // Feature: ckan-pittsburgh, Property 1: Only a reviewed CKAN endpoint is accepted
  // **Validates: Requirements 1.1, 1.2, 1.3, 1.4**
  it('accepts the reviewed form and rejects each altered form at endpoint', () => {
    fc.assert(
      fc.property(
        ckanSourceSpec,
        ckanHost,
        fc.constantFrom(
          'upper-host', 'port', 'user', 'query', 'empty-query', 'fragment', 'trailing-slash',
          'other-path', 'extra-segment', 'http',
        ),
        (spec, host, change) => {
          const good = ckanEndpointFor(host);
          expect(rejection({ ...loose(spec), endpoint: good })).toBeNull();
          const bad: Record<string, string> = {
            'upper-host': `https://${host.slice(0, 1).toUpperCase()}${host.slice(1)}/api/3/action/datastore_search_sql`,
            port: `https://${host}:8443/api/3/action/datastore_search_sql`,
            user: `https://user@${host}/api/3/action/datastore_search_sql`,
            query: `${good}?x=1`,
            'empty-query': `${good}?`,
            fragment: `${good}#f`,
            'trailing-slash': `${good}/`,
            'other-path': `https://${host}/api/3/action/datastore_search`,
            'extra-segment': `${good}/extra`,
            http: `http://${host}/api/3/action/datastore_search_sql`,
          };
          const error = rejection({ ...loose(spec), endpoint: bad[change] });
          expect(error).not.toBeNull();
          expect(error?.field).toBe('endpoint');
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('accepts an endpoint text only when it equals the reviewed form', () => {
    fc.assert(
      fc.property(ckanSourceSpec, fc.oneof(fc.string({ maxLength: 40 }), ckanHost.map(ckanEndpointFor)), (spec, text) => {
        const error = rejection({ ...loose(spec), endpoint: text });
        const reviewed = /^https:\/\/[a-z0-9]+(\.[a-z0-9]+)*\/api\/3\/action\/datastore_search_sql$/.test(text);
        if (reviewed) expect(error).toBeNull();
        else {
          expect(error).not.toBeNull();
          expect(error?.field).toBe('endpoint');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('accepts the three dialects and rejects any other value at dialect', () => {
    const others = fc.oneof(
      fc.string({ maxLength: 12 }),
      fc.constantFrom('ARCGIS', 'Socrata', 'ckan ', 'sql'),
      fc.integer(),
      fc.constant(null),
      fc.constant(true),
    );
    fc.assert(
      fc.property(wideSourceSpec, others, (spec, value) => {
        expect(rejection(spec)).toBeNull();
        if (value === 'arcgis' || value === 'socrata' || value === 'ckan') return;
        const error = rejection({ ...loose(spec), dialect: value });
        expect(error?.field).toBe('dialect');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('ckan tables and split declarations', () => {
  const badResource = fc.oneof(
    fc.string({ maxLength: 40 }),
    resourceId.map((id) => id.toUpperCase()),
    resourceId.map((id) => id.slice(1)),
    resourceId.map((id) => `${id.slice(0, 35)}"`),
    fc.integer(),
    fc.constant(null),
  );
  const badName = fc.constantFrom('', '1abc', 'a b', 'a"b', 'n', 'N', 'a;b', '_id', 'a-b');

  // Feature: ckan-pittsburgh, Property 2: Table and split declarations are accepted only in their allowed forms
  // **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7**
  it('accepts resource only as a lower-case UUID, and requires it for ckan', () => {
    fc.assert(
      fc.property(ckanSourceSpec, fc.oneof(resourceId, badResource), (spec, value) => {
        const error = rejection({ ...loose(spec), resource: value });
        if (typeof value === 'string' && UUID.test(value)) expect(error).toBeNull();
        else expect(error?.field).toBe('resource');
        expect(rejection(without(loose(spec), 'resource'))?.field).toBe('resource');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('refuses resource and addressTable on the other dialects', () => {
    fc.assert(
      fc.property(
        wideSourceSpec.filter((s) => s.dialect !== 'ckan'),
        resourceId,
        specFieldName,
        (spec, id, name) => {
          expect(rejection({ ...loose(spec), resource: id })?.field).toBe('resource');
          const table = { resource: id, key: name, leadKey: name };
          expect(rejection({ ...loose(spec), addressTable: table })?.field).toBe('addressTable');
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('accepts addressTable only with exactly resource, key and leadKey in their forms', () => {
    const change = fc.constantFrom(
      'ok', 'drop-resource', 'drop-key', 'drop-leadKey', 'extra', 'bad-resource', 'bad-key', 'bad-leadKey', 'not-object',
    );
    fc.assert(
      fc.property(
        ckanSourceSpec,
        resourceId,
        specFieldName,
        specFieldName,
        change,
        badResource,
        badName,
        (spec, id, key, leadKey, kind, resourceValue, nameValue) => {
          const table: Loose = { resource: id, key, leadKey };
          let expected: string | null = null;
          let value: unknown = table;
          switch (kind) {
            case 'drop-resource': delete table.resource; expected = 'addressTable.resource'; break;
            case 'drop-key': delete table.key; expected = 'addressTable.key'; break;
            case 'drop-leadKey': delete table.leadKey; expected = 'addressTable.leadKey'; break;
            case 'extra': table.other = 'x'; expected = 'addressTable.other'; break;
            case 'bad-resource':
              table.resource = resourceValue;
              if (!(typeof resourceValue === 'string' && UUID.test(resourceValue))) expected = 'addressTable.resource';
              break;
            case 'bad-key': table.key = nameValue; expected = 'addressTable.key'; break;
            case 'bad-leadKey': table.leadKey = nameValue; expected = 'addressTable.leadKey'; break;
            case 'not-object': value = 'table'; expected = 'addressTable'; break;
            default: break;
          }
          const error = rejection({ ...loose(spec), addressTable: value });
          if (expected === null) expect(error).toBeNull();
          else expect(error?.field).toBe(expected);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('accepts only prefix, spaced and split as the address pattern', () => {
    fc.assert(
      fc.property(wideSourceSpec, fc.oneof(fc.string({ maxLength: 10 }), fc.constantFrom('Split', 'SPLIT', 'exact')), (spec, value) => {
        if (value === 'prefix' || value === 'spaced' || value === 'split') return;
        expect(rejection({ ...loose(spec), addressPattern: value })?.field).toBe('addressPattern');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('requires houseNumberField for split and refuses it for prefix and spaced', () => {
    fc.assert(
      fc.property(wideSourceSpec, badName, specFieldName, (spec, bad, extra) => {
        const plain = loose(spec);
        if (spec.addressPattern === 'split') {
          expect(rejection(without(plain, 'houseNumberField'))?.field).toBe('houseNumberField');
          expect(rejection({ ...plain, houseNumberField: bad })?.field).toBe('houseNumberField');
          expect(rejection({ ...plain, houseNumberField: 5 })?.field).toBe('houseNumberField');
        } else {
          expect(rejection({ ...plain, houseNumberField: extra })?.field).toBe('houseNumberField');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('names a repeated houseNumberField and the first use, and ignores the join keys', () => {
    fc.assert(
      fc.property(
        wideSourceSpec.filter((s) => s.addressPattern === 'split'),
        fc.nat(),
        (spec, pick) => {
          const earlier: [string, string][] = [['addressField', spec.addressField]];
          if (spec.exclude) earlier.push(['exclude.field', spec.exclude.field]);
          if (spec.asOf.kind === 'row-field') earlier.push(['asOf.field', spec.asOf.field]);
          if (spec.cityField !== undefined) earlier.push(['cityField', spec.cityField]);
          if (spec.zipField !== undefined) earlier.push(['zipField', spec.zipField]);
          const [path, name] = earlier[pick % earlier.length];
          const error = rejection({ ...loose(spec), houseNumberField: name });
          expect(error?.field).toBe('houseNumberField');
          expect(error?.message).toContain(name);
          expect(error?.message).toContain(path);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
    fc.assert(
      fc.property(ckanSourceSpec, resourceId, (spec, id) => {
        const table = { resource: id, key: spec.addressField, leadKey: spec.addressField };
        expect(rejection({ ...loose(spec), addressTable: table })).toBeNull();
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('accepts the split pattern for every dialect', () => {
    fc.assert(
      fc.property(wideSourceSpec.filter((s) => s.addressPattern === 'split'), (spec) => {
        expect(['arcgis', 'socrata', 'ckan']).toContain(spec.dialect);
        expect(typeof spec.houseNumberField).toBe('string');
        expect(rejection(spec)).toBeNull();
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});

describe('spec round trip', () => {
  // Feature: ckan-pittsburgh, Property 3: Spec round trip
  // **Validates: Requirements 3.8, 19.8**
  it('parses, serializes and parses again to an equal spec', () => {
    fc.assert(
      fc.property(wideSourceSpec, (spec) => {
        const first = parseSpec(JSON.stringify(spec));
        const second = parseSpec(JSON.stringify(first));
        expect(second).toEqual(first);
        expect(first).toEqual(spec);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
