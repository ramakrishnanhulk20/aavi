// Property 33: a duplicate final name or an oversized list always fails as bad-shape.
// Does not cover the sort order, transport failures, the schema check, or any live city server.
// **Validates: Requirements 22.12, 22.13**
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_FIELD_COUNT, queryFieldList } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

function specOf(key: string): SourceSpec {
  const spec = specFor(key);
  if (spec === undefined) throw new Error('missing bundled spec');
  return spec;
}

const detroit = specOf('detroit');
const nys = specOf('nys');
const pittsburgh = specOf('pittsburgh');
const ckanAlone: SourceSpec = { ...pittsburgh };
delete ckanAlone.addressTable;

const BAD_SHAPE = { kind: 'failed', reason: 'bad-shape' };

type Reply = { json: unknown };

interface Target {
  label: string;
  spec: SourceSpec;
  // Builds the scripted reply for call number `call`, giving `list` to the chosen list and a short valid list to the other.
  reply: (list: string[], call: number, bad: number) => Reply;
}

const arcgis = (names: string[]): Reply => ({ json: { fields: names.map((name) => ({ name, type: 't' })) } });
const socrata = (names: string[]): Reply => ({
  json: { columns: names.map((fieldName) => ({ fieldName, dataTypeName: 't' })) },
});
const ckan = (names: string[]): Reply => ({
  json: { success: true, result: { fields: names.map((id) => ({ id, type: 't' })) } },
});

const targets: Target[] = [
  { label: 'arcgis', spec: detroit, reply: (list) => arcgis(list) },
  { label: 'socrata', spec: nys, reply: (list) => socrata(list) },
  { label: 'ckan single resource', spec: ckanAlone, reply: (list) => ckan(list) },
  {
    label: 'ckan lead resource',
    spec: pittsburgh,
    reply: (list, call, bad) => ckan(call === bad ? list : ['ok']),
  },
  {
    label: 'ckan address resource',
    spec: pittsburgh,
    reply: (list, call, bad) => ckan(call === bad ? list : ['ok']),
  },
];

const badCall = (t: Target): number => (t.label === 'ckan address resource' ? 1 : 0);

const target = fc.constantFrom(...targets);
const name = fc.string({ minLength: 1, maxLength: 8 });

describe('Property 33: duplicates and oversized lists', () => {
  it('a list holding two entries with the same name fails as bad-shape', async () => {
    await fc.assert(
      fc.asyncProperty(
        target,
        fc.uniqueArray(name, { minLength: 1, maxLength: 20 }),
        fc.nat(),
        fc.nat(),
        async (t, names, a, b) => {
          const dup = names[a % names.length] as string;
          const list = [...names];
          list.splice(b % (list.length + 1), 0, dup);
          const bad = badCall(t);
          const fake = createFakeFetch((_url, call) => t.reply(list, call, bad));
          expect(await queryFieldList(t.spec, { fetch: fake.fetch })).toEqual(BAD_SHAPE);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a list under the cap with no repeated name is accepted, so the failures above come from the duplicate', async () => {
    await fc.assert(
      fc.asyncProperty(target, fc.uniqueArray(name, { minLength: 1, maxLength: 20 }), async (t, names) => {
        const bad = badCall(t);
        const fake = createFakeFetch((_url, call) => t.reply(names, call, bad));
        const out = await queryFieldList(t.spec, { fetch: fake.fetch });
        expect(out.kind).toBe('fields');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a list over MAX_FIELD_COUNT fails as bad-shape, even when every name is distinct', async () => {
    await fc.assert(
      fc.asyncProperty(target, fc.integer({ min: 1, max: 3 }), async (t, extra) => {
        const list = Array.from({ length: MAX_FIELD_COUNT + extra }, (_, i) => `f${i}`);
        const bad = badCall(t);
        const fake = createFakeFetch((_url, call) => t.reply(list, call, bad));
        expect(await queryFieldList(t.spec, { fetch: fake.fetch })).toEqual(BAD_SHAPE);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
