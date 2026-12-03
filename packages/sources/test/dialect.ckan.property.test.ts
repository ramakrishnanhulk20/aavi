// Covers the SQL text of the CKAN dialect and the candidate field list only.
// Reply reading, limits, timeouts and the scripted server are tested in other files.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as ckan from '../src/dialects/ckan.js';
import { queryCandidates } from '../src/feed.js';
import { declaredParts } from '../src/parts.js';
import type { SourceSpec } from '../src/types.js';
import { MATCH_ALL, buildCandidateWhere, buildSampleWhere } from '../src/where.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { ckanSourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { readSql, sqlOf } from './helpers/sqlReader.js';
import type { ReadSql } from './helpers/sqlReader.js';

const SERVER_LIMIT = 32001;
const GROUP_CAP = 5000;

function partFieldNames(spec: SourceSpec): string[] {
  return [...new Set(declaredParts(spec).map((d) => d.part.field))];
}

function addressTableFields(spec: SourceSpec): Set<string> {
  const names = [spec.addressField, spec.houseNumberField, spec.zipField, spec.cityField];
  return new Set(names.filter((n): n is string => n !== undefined));
}

function declaredColumns(spec: SourceSpec): Set<string> {
  const names = new Set<string>([spec.addressField, ...partFieldNames(spec), '_id']);
  for (const f of [spec.houseNumberField, spec.zipField, spec.cityField]) if (f !== undefined) names.add(f);
  if (spec.exclude !== undefined) names.add(spec.exclude.field);
  if (spec.asOf.kind === 'row-field') names.add(spec.asOf.field);
  return names;
}

interface Built {
  kind: 'candidates' | 'group' | 'count' | 'count-filtered' | 'range' | 'sample-row';
  url: string;
  joins: boolean;
  allowedNumbers: number[];
  rowsReturned: boolean;
}

function requestsFor(spec: SourceSpec, id: number): Built[] | null {
  const style = ckan.filterStyle(spec);
  const candidateWhere = buildCandidateWhere(
    spec,
    { houseNumber: '414', suffix: null, streetPart: 'GRANT', zip: '15219', town: 'TESTVILLE' },
    style,
  );
  const sampleWhere = buildSampleWhere(spec, style);
  const fields = partFieldNames(spec);
  if (candidateWhere === null || sampleWhere === null || fields.length === 0) return null;
  const hasTable = spec.addressTable !== undefined;
  const out: Built[] = [
    {
      kind: 'candidates',
      url: ckan.candidateUrl(spec, candidateWhere, [spec.addressField, ...fields], 6),
      joins: hasTable,
      allowedNumbers: [6],
      rowsReturned: true,
    },
    {
      kind: 'group',
      url: ckan.groupedUrl(spec, fields, GROUP_CAP),
      joins: false,
      allowedNumbers: [GROUP_CAP + 1],
      rowsReturned: true,
    },
    { kind: 'count', url: ckan.countUrl(spec, undefined), joins: false, allowedNumbers: [], rowsReturned: false },
    { kind: 'range', url: ckan.rangeUrl(spec), joins: false, allowedNumbers: [], rowsReturned: false },
    {
      kind: 'sample-row',
      url: ckan.addressAtUrl(spec, id, sampleWhere),
      joins: hasTable,
      allowedNumbers: [id, 1],
      rowsReturned: true,
    },
  ];
  if (sampleWhere !== MATCH_ALL) {
    out.push({
      kind: 'count-filtered',
      url: ckan.countUrl(spec, sampleWhere),
      joins: hasTable,
      // The sample filter starts with the always-true clause 1=1 when only a town is declared.
      allowedNumbers: [1],
      rowsReturned: false,
    });
  }
  return out;
}

function checkTables(spec: SourceSpec, read: ReadSql, joins: boolean): void {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  for (const t of read.tables) expect(t.name).toMatch(uuid);
  const table = spec.addressTable;
  if (joins && table !== undefined) {
    expect(read.tables).toEqual([
      { keyword: 'FROM', name: table.resource, alias: 'a' },
      { keyword: 'JOIN', name: spec.resource, alias: 'l' },
    ]);
    expect(read.join).toEqual({
      left: { alias: 'l', name: table.leadKey },
      right: { alias: 'a', name: table.key },
    });
  } else {
    expect(read.tables).toEqual([{ keyword: 'FROM', name: spec.resource, alias: 'l' }]);
    expect(read.join).toBeNull();
  }
}

function checkColumns(spec: SourceSpec, read: ReadSql, joins: boolean): void {
  const declared = declaredColumns(spec);
  const inAddressTable = addressTableFields(spec);
  // Join keys may share a name with a declared field, so the ON clause is judged apart.
  const withoutOn = readSql(read.masked.replace(/\bON\s+[a-z]\."[^"]*"\s*=\s*[a-z]\."[^"]*"/, ''));
  for (const c of withoutOn.columns) {
    expect(declared.has(c.name)).toBe(true);
    const wantsA = joins && spec.addressTable !== undefined && inAddressTable.has(c.name);
    expect(c.alias).toBe(wantsA ? 'a' : 'l');
  }
}

describe('Feature: ckan-pittsburgh, Property 7: Every CKAN request is one bounded SELECT over declared columns', () => {
  it('holds for every request kind, with and without an address table', async () => {
    // **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.9, 4.10, 5.1, 5.2, 5.3, 9.1, 9.2, 9.3, 10.1, 11.1, 11.5, 12.3, 12.4, 19.1**
    await fc.assert(
      fc.property(ckanSourceSpec, fc.integer({ min: 0, max: 2 ** 40 }), (spec, id) => {
        const requests = requestsFor(spec, id);
        fc.pre(requests !== null);
        for (const r of requests as Built[]) {
          const sql = sqlOf(r.url);
          expect(sql).not.toBeNull();
          expect(new URL(r.url).origin + new URL(r.url).pathname).toBe(spec.endpoint);
          const read = readSql(sql as string);
          expect(read.masked.startsWith('SELECT ')).toBe(true);
          expect(read.masked.match(/\bSELECT\b/g)).toHaveLength(1);
          expect(read.withoutLiterals).not.toMatch(/[;]|--|\/\*/);
          checkTables(spec, read, r.joins);
          checkColumns(spec, read, r.joins);
          for (const n of read.numbers) expect(r.allowedNumbers).toContain(n);
          const limit = /\bLIMIT (\d+)$/.exec(read.masked);
          if (r.rowsReturned) {
            expect(limit).not.toBeNull();
            expect(Number(limit?.[1])).toBeLessThanOrEqual(SERVER_LIMIT);
          }
          if (r.kind === 'group') {
            expect(read.join).toBeNull();
            expect(read.columns.every((c) => c.alias === 'l')).toBe(true);
          }
          if (r.kind === 'range') {
            expect(read.columns.map((c) => c.name)).toEqual(['_id', '_id']);
          }
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});

describe('Feature: ckan-pittsburgh, Property 8: The candidate field list', () => {
  it('sends the address, parts, date, town, ZIP and house number fields once each, in order, then the row id', async () => {
    // **Validates: Requirements 5.1, 5.2, 5.3**
    await fc.assert(
      fc.asyncProperty(ckanSourceSpec, async (spec) => {
        const fake = createFakeFetch(() => ({ json: { success: true, result: { records: [] } } }));
        await queryCandidates(spec, MATCH_ALL, { fetch: fake.fetch });
        expect(fake.urls).toHaveLength(1);
        const sql = sqlOf(fake.urls[0] as string) as string;
        const list = /^SELECT (.*?) FROM /.exec(readSql(sql).masked)?.[1] ?? '';
        const sent = [...list.matchAll(/[la]\."([^"]*)"/g)].map((m) => m[1]);

        const expected = [spec.addressField, ...partFieldNames(spec)];
        if (spec.asOf.kind === 'row-field') expected.push(spec.asOf.field);
        if (spec.cityField !== undefined) expected.push(spec.cityField);
        if (spec.zipField !== undefined) expected.push(spec.zipField);
        if (spec.houseNumberField !== undefined) expected.push(spec.houseNumberField);
        // The lead table's own _id comes last, whatever else is joined.
        expect(sent).toEqual([...new Set(expected), '_id']);
        expect(list.endsWith('l."_id" AS _id')).toBe(true);

        if (spec.houseNumberField !== undefined) {
          expect(sent[sent.length - 2]).toBe(spec.houseNumberField);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
