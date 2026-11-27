// Covers the Row_Id each dialect asks for and writes, and the failed outcome for a missing or malformed one.
// It does not cover the second Socrata read, the sample reads, the matcher's use of the id or any live server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as arcgis from '../src/dialects/arcgis.js';
import * as ckan from '../src/dialects/ckan.js';
import * as socrata from '../src/dialects/socrata.js';
import { ROW_ID_PROPERTY, rowIdOf } from '../src/feed.js';
import type { FeedOutcome } from '../src/feed.js';
import type { SourceSpec } from '../src/types.js';
import {
  badIdReply,
  candidateReply,
  wellFormedId,
  type BadId,
  type Dialect,
} from './helpers/candidateReplies.js';
import { wideSourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const LIMIT = 6;
const FIELDS = ['ADDR', 'SIDE'] as const;

const dialects = { arcgis, socrata, ckan } as const;
const dialectName = fc.constantFrom<Dialect>('arcgis', 'socrata', 'ckan');
const badKind = fc.constantFrom<BadId>('missing', 'negative', 'fractional', 'empty-text');

// Rows with the two declared fields only. Text is drawn, so no address is written in this file.
const rows = fc
  .array(
    fc.record({
      ADDR: fc.string({ maxLength: 20 }),
      SIDE: fc.string({ maxLength: 8 }),
    }),
    { minLength: 1, maxLength: LIMIT - 1 },
  );

const specOf = (dialect: Dialect): fc.Arbitrary<SourceSpec> =>
  wideSourceSpec.filter((s) => s.dialect === dialect);

function bodyOf(reply: { json?: unknown }): unknown {
  return reply.json;
}

// The request text each dialect sends, read back into one string the id column can be found in.
function requestText(dialect: Dialect, spec: SourceSpec): string {
  const url = new URL(dialects[dialect].candidateUrl(spec, '1=1', FIELDS, LIMIT));
  switch (dialect) {
    case 'arcgis':
      return url.searchParams.get('outFields') ?? '';
    case 'socrata':
      return url.searchParams.get('$select') ?? '';
    case 'ckan':
      return url.searchParams.get('sql') ?? '';
  }
}

describe('Row_Id in each dialect', () => {
  it('asks for the dialect id column in the candidate request', () => {
    fc.assert(
      fc.property(dialectName.chain((d) => fc.tuple(fc.constant(d), specOf(d))), ([dialect, spec]) => {
        const text = requestText(dialect, spec);
        if (dialect === 'arcgis') expect(text.split(',')).toContain('OBJECTID');
        if (dialect === 'socrata') expect(text.split(',')).toContain(':id');
        // With an address table the id is still the lead table's own, written with the lead alias.
        if (dialect === 'ckan') expect(text).toContain('l."_id" AS _id');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('writes every row id as non-empty text and keeps the row count and order', () => {
    fc.assert(
      fc.property(dialectName, rows, (dialect, drawn) => {
        const reply = candidateReply(dialect, drawn);
        const out: FeedOutcome = dialects[dialect].readCandidates(bodyOf(reply), FIELDS, LIMIT);
        expect(out.kind).toBe('rows');
        if (out.kind !== 'rows') return;
        expect(out.rows).toHaveLength(drawn.length);
        out.rows.forEach((row, i) => {
          const id = row[ROW_ID_PROPERTY];
          expect(typeof id).toBe('string');
          expect(id).not.toBe('');
          expect(rowIdOf(row)).toBe(String(wellFormedId(dialect, i)));
        });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('fails the whole reply when any row has a missing or malformed id', () => {
    fc.assert(
      fc.property(dialectName, rows, badKind, (dialect, drawn, kind) => {
        const reply = badIdReply(dialect, drawn, kind);
        const out = dialects[dialect].readCandidates(bodyOf(reply), FIELDS, LIMIT);
        expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('fails when one row among good rows has a bad id', () => {
    fc.assert(
      fc.property(
        dialectName,
        rows,
        badKind,
        fc.nat(),
        (dialect, drawn, kind, at) => {
          const good = bodyOf(candidateReply(dialect, drawn));
          const bad = bodyOf(badIdReply(dialect, drawn, kind));
          const pick = at % drawn.length;
          const mixed = splice(dialect, good, bad, pick);
          const out = dialects[dialect].readCandidates(mixed, FIELDS, LIMIT);
          expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('never returns rows that lack a usable id', () => {
    fc.assert(
      fc.property(dialectName, rows, fc.option(badKind, { nil: undefined }), (dialect, drawn, kind) => {
        const reply = kind === undefined ? candidateReply(dialect, drawn) : badIdReply(dialect, drawn, kind);
        const out = dialects[dialect].readCandidates(bodyOf(reply), FIELDS, LIMIT);
        if (out.kind === 'rows') for (const row of out.rows) expect(rowIdOf(row)).not.toBeNull();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// Replaces the row at `index` of the good reply with the same row from the bad reply.
function splice(dialect: Dialect, good: unknown, bad: unknown, index: number): unknown {
  const pick = <T>(g: T[], b: T[]): T[] => g.map((row, i) => (i === index ? (b[i] as T) : row));
  if (dialect === 'arcgis') {
    const g = good as { features: unknown[] };
    const b = bad as { features: unknown[] };
    return { features: pick(g.features, b.features) };
  }
  if (dialect === 'socrata') return pick(good as unknown[], bad as unknown[]);
  const g = good as { success: boolean; result: { records: unknown[] } };
  const b = bad as { result: { records: unknown[] } };
  return { success: true, result: { records: pick(g.result.records, b.result.records) } };
}
