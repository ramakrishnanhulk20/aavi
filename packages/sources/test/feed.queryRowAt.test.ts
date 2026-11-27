// Covers the requests queryRowAt sends for each dialect and how each named failure of the id step and the row step is reported, against scripted replies.
// Does not cover the matcher, the accuracy command, the dialect reply readers on their own, or any live city server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { queryRowAt, ROW_ID_PROPERTY } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { rowByIdReply, type Dialect, type RowByIdFault } from './helpers/candidateReplies.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const SPEC_KEYS: Record<Dialect, string> = { arcgis: 'detroit', socrata: 'nys', ckan: 'pittsburgh' };
const SOME_ID: Record<Dialect, string> = { arcgis: '4242', socrata: 'row-ab12.cd34~ef56', ckan: '4242' };

function specOf(dialect: Dialect): SourceSpec {
  const spec = specFor(SPEC_KEYS[dialect]);
  if (spec === undefined) throw new Error('missing bundled spec');
  return { ...spec, timeoutMs: 50 };
}

const FAULTS: Array<[RowByIdFault, string]> = [
  ['timeout', 'timeout'],
  ['oversize-body', 'transport-limit'],
  ['server-error', 'feed-error'],
  ['malformed-json', 'bad-shape'],
];

describe('queryRowAt, Socrata, two requests in a fixed order', () => {
  const spec = specOf('socrata');
  const space = { size: 1000, first: 0 };
  const id = SOME_ID.socrata;

  it('asks for the id alone at the offset, then for the row by id with the accuracy fields', async () => {
    const fake = createFakeFetch(() => rowByIdReply('socrata', id, 'present'));
    const out = await queryRowAt(spec, 7, { fetch: fake.fetch }, space);
    expect(fake.urls).toHaveLength(2);
    const first = new URL(fake.urls[0] as string).searchParams;
    const second = new URL(fake.urls[1] as string).searchParams;

    expect(first.get('$select')).toBe(':id');
    expect(first.get('$offset')).toBe('7');
    expect(first.get('$limit')).toBe('1');

    expect(second.get('$where')).toBe(`:id = '${id}'`);
    expect(second.get('$offset')).toBeNull();
    const selected = (second.get('$select') ?? '').split(',');
    expect(selected[0]).toBe(':id');
    expect(selected).toContain(spec.addressField);
    expect(selected.length).toBeGreaterThan(2);

    expect(out.kind).toBe('row');
    if (out.kind === 'row') expect(out.row[ROW_ID_PROPERTY]).toBe(id);
  });

  it('never selects the accuracy fields in a request that has an offset, and never reorders the two requests', async () => {
    await fc.assert(
      fc.asyncProperty(fc.nat({ max: 999 }), async (index) => {
        const fake = createFakeFetch(() => rowByIdReply('socrata', id, 'present'));
        await queryRowAt(spec, index, { fetch: fake.fetch }, space);
        expect(fake.urls).toHaveLength(2);
        const first = new URL(fake.urls[0] as string).searchParams;
        const second = new URL(fake.urls[1] as string).searchParams;
        expect(first.get('$offset')).toBe(String(index));
        expect(first.get('$select')).toBe(':id');
        expect(second.get('$offset')).toBeNull();
        expect(second.get('$where')).toContain(':id = ');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives none and sends no second request when the id step finds no row', async () => {
    const fake = createFakeFetch(() => ({ json: [] }));
    const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
    expect(out).toEqual({ kind: 'none' });
    expect(fake.urls).toHaveLength(1);
  });

  describe('id step failures', () => {
    it.each(FAULTS)('maps a %s in the id request to %s and sends no second request', async (fault, reason) => {
      const fake = createFakeFetch(() => rowByIdReply('socrata', id, 'failing', {}, fault));
      const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
      expect(out).toEqual({ kind: 'failed', reason });
      expect(fake.urls).toHaveLength(1);
    });

    it('maps a transport error in the id request to feed-error', async () => {
      const fake = createFakeFetch(() => ({ fault: 'transport-error' }));
      const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
      expect(out).toEqual({ kind: 'failed', reason: 'feed-error' });
      expect(fake.urls).toHaveLength(1);
    });

    it('maps an id reply of the wrong shape to bad-shape', async () => {
      const fake = createFakeFetch(() => ({ json: 'not a feed reply' }));
      const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
      expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
      expect(fake.urls).toHaveLength(1);
    });

    it.each([
      ['no id property', [{}]],
      ['an empty id', [{ ':id': '' }]],
      ['an id that cannot be quoted', [{ ':id': "x'y" }]],
      ['a numeric id', [{ ':id': 12 }]],
    ])('sends no second request when the id row has %s', async (_name, rows) => {
      const fake = createFakeFetch(() => ({ json: rows }));
      const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
      expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
      expect(fake.urls).toHaveLength(1);
    });
  });

  describe('row step failures', () => {
    const route = (fault: RowByIdFault) => (_url: URL, call: number) =>
      call === 0 ? rowByIdReply('socrata', id, 'present') : rowByIdReply('socrata', id, 'failing', {}, fault);

    it.each(FAULTS)('maps a %s in the by-id request to %s', async (fault, reason) => {
      const fake = createFakeFetch(route(fault));
      const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
      expect(out).toEqual({ kind: 'failed', reason });
      expect(fake.urls).toHaveLength(2);
    });

    it('maps a transport error in the by-id request to feed-error', async () => {
      const fake = createFakeFetch((_url, call) =>
        call === 0 ? rowByIdReply('socrata', id, 'present') : { fault: 'transport-error' },
      );
      const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
      expect(out).toEqual({ kind: 'failed', reason: 'feed-error' });
    });

    it('gives bad-shape when the by-id reply has no row', async () => {
      const fake = createFakeFetch((_url, call) =>
        call === 0 ? rowByIdReply('socrata', id, 'present') : rowByIdReply('socrata', id, 'absent'),
      );
      const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
      expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
      expect(fake.urls).toHaveLength(2);
    });

    it('gives bad-shape when the by-id row has no usable id', async () => {
      const fake = createFakeFetch((_url, call) =>
        call === 0 ? rowByIdReply('socrata', id, 'present') : { json: [{}] },
      );
      const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
      expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
    });
  });
});

describe.each(['arcgis', 'ckan'] as const)('queryRowAt, %s, one request', (dialect) => {
  const spec = specOf(dialect);
  const space = { size: 1000, first: 0 };

  it('sends exactly one request and returns the row with its id', async () => {
    const fake = createFakeFetch(() => rowByIdReply(dialect, SOME_ID[dialect], 'present'));
    const out = await queryRowAt(spec, 5, { fetch: fake.fetch }, space);
    expect(fake.urls).toHaveLength(1);
    expect(new URL(fake.urls[0] as string).origin).toBe(new URL(spec.endpoint).origin);
    expect(out.kind).toBe('row');
    if (out.kind === 'row') expect(out.row[ROW_ID_PROPERTY]).toBe(SOME_ID[dialect]);
  });

  it('sends exactly one request for any drawn position', async () => {
    await fc.assert(
      fc.asyncProperty(fc.nat({ max: 999 }), async (index) => {
        const fake = createFakeFetch(() => rowByIdReply(dialect, SOME_ID[dialect], 'present'));
        await queryRowAt(spec, index, { fetch: fake.fetch }, space);
        expect(fake.urls).toHaveLength(1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it.each(FAULTS)('maps a %s to %s with one request', async (fault, reason) => {
    const fake = createFakeFetch(() => rowByIdReply(dialect, SOME_ID[dialect], 'failing', {}, fault));
    const out = await queryRowAt(spec, 0, { fetch: fake.fetch }, space);
    expect(out).toEqual({ kind: 'failed', reason });
    expect(fake.urls).toHaveLength(1);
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
