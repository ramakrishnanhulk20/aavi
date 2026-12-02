// Does not cover: generated request or reply shapes (see the dialect.ckan property tests),
// the network layer, or the lookup flow built on these functions.
import { describe, expect, it } from 'vitest';
import * as ckan from '../src/dialects/ckan.js';
import { ROW_ID_PROPERTY } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { MATCH_ALL } from '../src/where.js';
import { sqlOf } from './helpers/sqlReader.js';

const pittsburgh = specFor('pittsburgh') as SourceSpec;
const LEAD = '2ddfd798-b71a-4f78-bc17-8c54c6a30511';
const ADDRESS = '65855e14-549e-4992-b5be-d629afc676fa';
const JOIN = `FROM "${ADDRESS}" a JOIN "${LEAD}" l ON l."parcel_id" = a."PARID"`;
const WHERE =
  `a."PROPERTYHOUSENUM" = '414' AND UPPER(a."PROPERTYADDRESS") LIKE 'GRANT%' AND a."PROPERTYZIP" = '15219'`;
const FIELDS = ['PROPERTYADDRESS', 'public_status', 'private_status', 'PROPERTYZIP', 'PROPERTYHOUSENUM'];

const { addressTable: _dropped, ...rest } = pittsburgh;
const single: SourceSpec = rest;

function sql(url: string): string {
  const text = sqlOf(url);
  expect(text).not.toBeNull();
  return text as string;
}

describe('CKAN request text for the Pittsburgh spec', () => {
  it('candidate request joins both tables and limits to 6', () => {
    expect(sql(ckan.candidateUrl(pittsburgh, WHERE, FIELDS, 6))).toBe(
      `SELECT a."PROPERTYADDRESS", l."public_status", l."private_status", a."PROPERTYZIP", a."PROPERTYHOUSENUM", l."_id" AS _id ${JOIN} WHERE ${WHERE} LIMIT 6`,
    );
  });

  it('candidate request without an address table reads the lead table only', () => {
    expect(sql(ckan.candidateUrl(single, "l.\"PROPERTYHOUSENUM\" = '414'", FIELDS, 6))).toBe(
      `SELECT l."PROPERTYADDRESS", l."public_status", l."private_status", l."PROPERTYZIP", l."PROPERTYHOUSENUM", l."_id" AS _id FROM "${LEAD}" l WHERE l."PROPERTYHOUSENUM" = '414' LIMIT 6`,
    );
  });

  it('grouped request stays on the lead table and asks for cap plus one', () => {
    expect(sql(ckan.groupedUrl(pittsburgh, ['public_status', 'private_status'], 5000))).toBe(
      `SELECT l."public_status", l."private_status", count(*) AS n FROM "${LEAD}" l GROUP BY l."public_status", l."private_status" ORDER BY l."public_status", l."private_status" LIMIT 5001`,
    );
  });

  it('count without a filter, or with the match-all text, does not join', () => {
    const bare = `SELECT count(*) AS n FROM "${LEAD}" l`;
    expect(sql(ckan.countUrl(pittsburgh, undefined))).toBe(bare);
    expect(sql(ckan.countUrl(pittsburgh, MATCH_ALL))).toBe(bare);
  });

  it('count with a filter joins and applies it', () => {
    expect(sql(ckan.countUrl(pittsburgh, WHERE))).toBe(`SELECT count(*) AS n ${JOIN} WHERE ${WHERE}`);
  });

  it('range request reads the lowest and highest row id', () => {
    expect(sql(ckan.rangeUrl(pittsburgh))).toBe(`SELECT min(l."_id") AS lo, max(l."_id") AS hi FROM "${LEAD}" l`);
  });

  it('sample row request asks for one row id', () => {
    expect(sql(ckan.addressAtUrl(pittsburgh, 7, MATCH_ALL))).toBe(
      `SELECT a."PROPERTYADDRESS", a."PROPERTYHOUSENUM", a."PROPERTYFRACTION", a."PROPERTYUNIT", a."PROPERTYZIP" ${JOIN} WHERE l."_id" = 7 LIMIT 1`,
    );
  });

  it('every request carries the sql parameter alone', () => {
    expect([...new URL(ckan.rangeUrl(pittsburgh)).searchParams.keys()]).toEqual(['sql']);
  });
});

const ok = (records: unknown) => ({ success: true, result: { records } });

describe('CKAN reply failures give a named failure with no class', () => {
  const bad: [string, unknown][] = [
    ['success false', { success: false, result: { records: [] } }],
    ['missing result', { success: true }],
    ['records not an array', ok({})],
    ['element not an object', ok([null])],
    ['element is text', ok(['x'])],
  ];

  it.each(bad)('candidates: %s', (_name, body) => {
    expect(ckan.readCandidates(body, FIELDS, 6)).toEqual({ kind: 'failed', reason: 'bad-shape' });
  });

  it.each(bad)('groups: %s', (_name, body) => {
    expect(ckan.readGroups(body, ['public_status'])).toEqual({ kind: 'failed', reason: 'bad-shape' });
  });

  it('a candidate list as long as the limit is incomplete', () => {
    const records = Array.from({ length: 6 }, (_v, i) => ({ _id: i + 1 }));
    expect(ckan.readCandidates(ok(records), FIELDS, 6)).toEqual({ kind: 'incomplete' });
  });
});

describe('CKAN candidate row ids', () => {
  it('each returned row carries its _id as text', () => {
    const read = ckan.readCandidates(ok([{ PROPERTYADDRESS: '414 GRANT ST', _id: 17 }]), ['PROPERTYADDRESS'], 6);
    expect(read).toEqual({ kind: 'rows', rows: [{ PROPERTYADDRESS: '414 GRANT ST', [ROW_ID_PROPERTY]: '17' }] });
  });

  it.each([
    ['missing', undefined],
    ['negative', -1],
    ['fractional', 1.5],
    ['text', '17'],
    ['empty text', ''],
    ['null', null],
  ])('an id that is %s gives a failed outcome', (_name, id) => {
    const record = id === undefined ? { PROPERTYADDRESS: 'x' } : { PROPERTYADDRESS: 'x', _id: id };
    expect(ckan.readCandidates(ok([record]), ['PROPERTYADDRESS'], 6)).toEqual({ kind: 'failed', reason: 'bad-shape' });
  });

  it('one bad id fails the whole reply, even beside good rows', () => {
    const records = [{ _id: 1 }, { _id: 2 }, {}];
    expect(ckan.readCandidates(ok(records), [], 6)).toEqual({ kind: 'failed', reason: 'bad-shape' });
  });
});

describe('CKAN group rows', () => {
  it('a row with no public_status carries null', () => {
    const read = ckan.readGroups(ok([{ n: 3 }]), ['public_status']);
    expect(read).toEqual({ kind: 'rows', rows: [{ public_status: null, n: 3 }], serverCut: false });
  });

  it('drops undeclared keys', () => {
    const read = ckan.readGroups(ok([{ public_status: 'LEAD', extra: 'x', n: 1 }]), ['public_status']);
    expect(read.kind === 'rows' && read.rows[0]).toEqual({ public_status: 'LEAD', n: 1 });
  });
});

describe('CKAN count reply', () => {
  it('reads an exact whole number', () => {
    expect(ckan.readCount(ok([{ n: 12 }]))).toEqual({ kind: 'count', count: 12 });
  });

  it.each([
    ['no n', ok([{}])],
    ['two rows', ok([{ n: 1 }, { n: 2 }])],
    ['no rows', ok([])],
  ])('%s is a named failure', (_name, body) => {
    expect(ckan.readCount(body)).toEqual({ kind: 'failed', reason: 'bad-shape' });
  });

  it.each([['text', '5'], ['fraction', 1.5], ['negative', -1], ['null', null]])('n as %s is bad-count', (_name, n) => {
    expect(ckan.readCount(ok([{ n }]))).toEqual({ kind: 'bad-count' });
  });
});

describe('CKAN range reply', () => {
  it('reads lo and hi', () => {
    expect(ckan.readRange(ok([{ lo: 1, hi: 9 }]))).toEqual({ kind: 'range', lo: 1, hi: 9 });
  });

  it.each([
    ['lo above hi', ok([{ lo: 9, hi: 1 }])],
    ['fractional hi', ok([{ lo: 1, hi: 2.5 }])],
    ['null bounds', ok([{ lo: null, hi: null }])],
  ])('%s is bad-range', (_name, body) => {
    expect(ckan.readRange(body)).toEqual({ kind: 'bad-range' });
  });

  it('two rows is a named failure', () => {
    expect(ckan.readRange(ok([{ lo: 1, hi: 2 }, { lo: 1, hi: 2 }]))).toEqual({ kind: 'failed', reason: 'bad-shape' });
  });
});
