// Covers the request sequence and the outcome of queryRowAt over scripted replies, for each dialect.
// Does not cover the accuracy command, the matcher, the sample command, or any live city server.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { queryRowAt, ROW_ID_PROPERTY } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { rowByIdReply, type RowByIdFault } from './helpers/candidateReplies.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const FAULTS: Array<[RowByIdFault, 'timeout' | 'transport-limit' | 'feed-error' | 'bad-shape']> = [
  ['timeout', 'timeout'],
  ['oversize-body', 'transport-limit'],
  ['server-error', 'feed-error'],
  ['malformed-json', 'bad-shape'],
];

function specOf(key: string): SourceSpec {
  const spec = specFor(key);
  if (spec === undefined) throw new Error('missing bundled spec');
  return { ...spec, timeoutMs: 50 };
}

type Step =
  | { kind: 'ok' }
  | { kind: 'fault'; fault: RowByIdFault; reason: string }
  | { kind: 'absent' }
  | { kind: 'no-id' };

const faultStep: fc.Arbitrary<Step> = fc
  .constantFrom(...FAULTS)
  .map(([fault, reason]) => ({ kind: 'fault', fault, reason }) as Step);

const idStep: fc.Arbitrary<Step> = fc.oneof(
  fc.constant<Step>({ kind: 'ok' }),
  faultStep,
  fc.constant<Step>({ kind: 'no-id' }),
);
const rowStep: fc.Arbitrary<Step> = fc.oneof(fc.constant<Step>({ kind: 'ok' }), faultStep, fc.constant<Step>({ kind: 'absent' }));

const idPart = fc.stringMatching(/^[a-z0-9]{4}$/);
const socrataId = fc.tuple(idPart, idPart, idPart).map(([a, b, c]) => `row-${a}.${b}~${c}`);
const numericId = fc.nat({ max: 2_000_000_000 }).map(String);

function reply(dialect: 'arcgis' | 'socrata' | 'ckan', id: string, step: Step) {
  if (step.kind === 'ok') return rowByIdReply(dialect, id, 'present');
  if (step.kind === 'absent') return rowByIdReply(dialect, id, 'absent');
  if (step.kind === 'fault') return rowByIdReply(dialect, id, 'failing', {}, step.fault);
  return { json: [{}] };
}

describe('queryRowAt, Socrata two-step draw', () => {
  const spec = specOf('nys');
  const space = { size: 1000, first: 0 };

  it('sends the id request then the by-id request, stops at the first failing step, and never reads every field at an offset', async () => {
    await fc.assert(
      fc.asyncProperty(socrataId, fc.nat({ max: 999 }), idStep, rowStep, async (id, index, first, second) => {
        const fake = createFakeFetch((_url, call) => reply('socrata', id, call === 0 ? first : second));
        const out = await queryRowAt(spec, index, { fetch: fake.fetch }, space);

        const idFailsFirst = first.kind !== 'ok';
        expect(fake.urls).toHaveLength(idFailsFirst ? 1 : 2);

        const idParams = new URL(fake.urls[0] as string).searchParams;
        expect(idParams.get('$select')).toBe(':id');
        expect(idParams.get('$offset')).toBe(String(index));
        for (const url of fake.urls) {
          const params = new URL(url).searchParams;
          const selectsId = params.get('$select') === ':id';
          if (params.get('$offset') !== null) expect(selectsId).toBe(true);
        }

        if (first.kind === 'fault') {
          expect(out).toEqual({ kind: 'failed', reason: first.reason });
        } else if (first.kind === 'no-id') {
          expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
        } else {
          const byId = new URL(fake.urls[1] as string).searchParams;
          expect(byId.get('$where')).toBe(`:id = '${id}'`);
          expect(byId.get('$offset')).toBeNull();
          if (second.kind === 'fault') expect(out).toEqual({ kind: 'failed', reason: second.reason });
          else if (second.kind === 'absent') expect(out).toEqual({ kind: 'failed', reason: 'bad-shape' });
          else {
            expect(out.kind).toBe('row');
            if (out.kind === 'row') expect(out.row[ROW_ID_PROPERTY]).toBe(id);
          }
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe.each([
  ['arcgis', 'detroit'],
  ['ckan', 'pittsburgh'],
] as const)('queryRowAt, %s one-request draw', (dialect, key) => {
  const spec = specOf(key);

  it('sends exactly one request and maps its reply to one outcome', async () => {
    await fc.assert(
      fc.asyncProperty(numericId, fc.nat({ max: 9 }), rowStep, async (id, index, step) => {
        const fake = createFakeFetch(() => reply(dialect, id, step));
        const out = await queryRowAt(spec, index, { fetch: fake.fetch }, { size: 10, first: 0 });
        expect(fake.urls).toHaveLength(1);
        if (step.kind === 'fault') expect(out).toEqual({ kind: 'failed', reason: step.reason });
        else if (step.kind === 'absent') expect(['none', 'unresolved']).toContain(out.kind);
        else {
          expect(out.kind).toBe('row');
          if (out.kind === 'row') expect(out.row[ROW_ID_PROPERTY]).toBe(id);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
