// Covers the request text of queryRowById and the draw failure reasons of queryRowAt, for each dialect, against scripted replies.
// Does not cover the matcher, the accuracy command, or any live city server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { queryRowAt, queryRowById, ROW_ID_PROPERTY } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { rowByIdReply, type Dialect, type RowByIdFault } from './helpers/candidateReplies.js';
import { rowId as socrataStyleId } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const SPEC_KEYS: Record<Dialect, string> = { arcgis: 'detroit', socrata: 'nys', ckan: 'pittsburgh' };
const DIALECTS: Dialect[] = ['arcgis', 'socrata', 'ckan'];

function specOf(dialect: Dialect): SourceSpec {
  const spec = specFor(SPEC_KEYS[dialect]);
  if (spec === undefined) throw new Error('missing bundled spec');
  return spec;
}

/** Socrata ids are row-xxxx.xxxx~xxxx text. The other two dialects use whole numbers. */
const idFor = (dialect: Dialect): fc.Arbitrary<string> =>
  dialect === 'socrata' ? socrataStyleId.filter((id) => id.startsWith('row-')) : fc.nat({ max: 2_000_000_000 }).map(String);

const SOME_ID: Record<Dialect, string> = { arcgis: '4242', socrata: 'row-ab12.cd34~ef56', ckan: '4242' };

/** The text the id must appear as in the request: bare digits for two dialects, quoted for Socrata. */
function expectedClause(dialect: Dialect, id: string): string {
  return dialect === 'socrata' ? `:id = '${id}'` : `= ${id}`;
}

function requestText(dialect: Dialect, url: string): string {
  const params = new URL(url).searchParams;
  if (dialect === 'arcgis') return params.get('where') ?? '';
  if (dialect === 'socrata') return params.get('$where') ?? '';
  return params.get('sql') ?? '';
}

describe.each(DIALECTS)('queryRowById, %s', (dialect) => {
  const spec = specOf(dialect);
  const id = SOME_ID[dialect];

  it('sends one request that names the id once, as a bare number or a quoted value, with a limit of one', async () => {
    const fake = createFakeFetch(() => rowByIdReply(dialect, id, 'present'));
    await queryRowById(spec, id, { fetch: fake.fetch });
    expect(fake.urls).toHaveLength(1);
    const url = new URL(fake.urls[0] as string);
    expect(url.origin).toBe(new URL(spec.endpoint).origin);
    const text = requestText(dialect, fake.urls[0] as string);
    expect(text).toContain(expectedClause(dialect, id));
    if (dialect === 'arcgis') {
      expect(url.searchParams.get('f')).toBe('json');
      expect(url.searchParams.get('resultRecordCount')).toBe('1');
      expect(text).toBe(`OBJECTID = ${id}`);
    } else if (dialect === 'socrata') {
      expect(url.searchParams.get('$limit')).toBe('1');
      expect(text).toBe(`:id = '${id}'`);
    } else {
      expect(text).toMatch(/LIMIT 1$/);
    }
  });

  it('returns the present row with its own id as text', async () => {
    const fake = createFakeFetch(() => rowByIdReply(dialect, id, 'present'));
    const out = await queryRowById(spec, id, { fetch: fake.fetch });
    expect(out.kind).toBe('row');
    if (out.kind === 'row') expect(out.row[ROW_ID_PROPERTY]).toBe(id);
  });

  it('gives no row for an absent id', async () => {
    const fake = createFakeFetch(() => rowByIdReply(dialect, id, 'absent'));
    const out = await queryRowById(spec, id, { fetch: fake.fetch });
    expect(out.kind).toBe(dialect === 'ckan' ? 'unresolved' : 'none');
  });

  it('names a failed read and gives no row', async () => {
    const fake = createFakeFetch(() => rowByIdReply(dialect, id, 'failing', {}, 'server-error'));
    const out = await queryRowById(spec, id, { fetch: fake.fetch });
    expect(out).toEqual({ kind: 'failed', reason: 'feed-error' });
  });

  it.each(["1; DROP", '1 or 1=1', "x'y", '', '-1', '01', '1.5', '99999999999999999999'])(
    'makes no request for the unquotable id %j',
    async (bad) => {
      const fake = createFakeFetch(() => rowByIdReply(dialect, id, 'present'));
      const out = await queryRowById(spec, bad, { fetch: fake.fetch });
      expect(out).toEqual({ kind: 'error' });
      expect(fake.calls()).toBe(0);
    },
  );

  it('writes any well-formed id into the request only in its own form', async () => {
    await fc.assert(
      fc.asyncProperty(idFor(dialect), async (rowId) => {
        const fake = createFakeFetch(() => rowByIdReply(dialect, rowId, 'present'));
        const out = await queryRowById(spec, rowId, { fetch: fake.fetch });
        expect(requestText(dialect, fake.urls[0] as string)).toContain(expectedClause(dialect, rowId));
        expect(out.kind).toBe('row');
        if (out.kind === 'row') expect(out.row[ROW_ID_PROPERTY]).toBe(rowId);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe.each(DIALECTS)('queryRowAt draw failure reasons, %s', (dialect) => {
  const spec: SourceSpec = { ...specOf(dialect), timeoutMs: 50 };
  const space = { size: 10, first: 0 };

  const cases: Array<[RowByIdFault, string]> = [
    ['timeout', 'timeout'],
    ['oversize-body', 'transport-limit'],
    ['server-error', 'feed-error'],
    ['malformed-json', 'bad-shape'],
  ];

  it.each(cases)('maps the scripted %s to %s', async (fault, reason) => {
    const fake = createFakeFetch(() => rowByIdReply(dialect, SOME_ID[dialect], 'failing', {}, fault));
    const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
    expect(out).toEqual({ kind: 'failed', reason });
  });

  it('maps a transport error to feed-error', async () => {
    const fake = createFakeFetch(() => ({ fault: 'transport-error' }));
    const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
    expect(out).toEqual({ kind: 'failed', reason: 'feed-error' });
  });

  it('maps a reply of the wrong shape to bad-shape', async () => {
    const fake = createFakeFetch(() => ({ json: 'not a feed reply' }));
    const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
    expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
  });
});

describe('queryRowAt request order, Socrata', () => {
  const spec: SourceSpec = { ...specOf('socrata'), timeoutMs: 50 };
  const space = { size: 10, first: 0 };
  const id = SOME_ID.socrata;

  it('makes the id request first and the by-id request second, and reads no accuracy field at an offset', async () => {
    const fake = createFakeFetch((_url, call) =>
      call === 0 ? rowByIdReply('socrata', id, 'present') : rowByIdReply('socrata', id, 'present', {}),
    );
    const out = await queryRowAt(spec, 3, { fetch: fake.fetch }, space);
    expect(fake.urls).toHaveLength(2);
    const first = new URL(fake.urls[0] as string).searchParams;
    const second = new URL(fake.urls[1] as string).searchParams;
    expect(first.get('$select')).toBe(':id');
    expect(first.get('$offset')).toBe('3');
    expect(second.get('$where')).toBe(`:id = '${id}'`);
    expect(second.get('$offset')).toBeNull();
    expect(out.kind).toBe('row');
    if (out.kind === 'row') expect(out.row[ROW_ID_PROPERTY]).toBe(id);
  });

  it('gives one bad-shape failure and no second request when the id reply has no row id', async () => {
    const fake = createFakeFetch(() => ({ json: [{}] }));
    const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
    expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
    expect(fake.urls).toHaveLength(1);
  });

  it('gives bad-shape when the by-id request returns no row', async () => {
    const fake = createFakeFetch((_url, call) =>
      call === 0 ? rowByIdReply('socrata', id, 'present') : rowByIdReply('socrata', id, 'absent'),
    );
    const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
    expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
    expect(fake.urls).toHaveLength(2);
  });

  it.each([
    ['timeout', 'timeout'],
    ['oversize-body', 'transport-limit'],
    ['server-error', 'feed-error'],
    ['malformed-json', 'bad-shape'],
  ] as Array<[RowByIdFault, string]>)('maps a %s in the by-id request to %s', async (fault, reason) => {
    const fake = createFakeFetch((_url, call) =>
      call === 0 ? rowByIdReply('socrata', id, 'present') : rowByIdReply('socrata', id, 'failing', {}, fault),
    );
    const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
    expect(out).toEqual({ kind: 'failed', reason });
    expect(fake.urls).toHaveLength(2);
  });
});

describe.each(['arcgis', 'ckan'] as const)('queryRowAt request count, %s', (dialect) => {
  it('makes exactly one request for the drawn position', async () => {
    const spec: SourceSpec = { ...specOf(dialect), timeoutMs: 50 };
    const fake = createFakeFetch(() => rowByIdReply(dialect, SOME_ID[dialect], 'present'));
    const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, { size: 10, first: 0 });
    expect(fake.urls).toHaveLength(1);
    expect(out.kind).toBe('row');
  });
});
