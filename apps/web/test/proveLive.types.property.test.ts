// Covers the type check of prove-live on the count reply, through a stubbed fetch. It does not cover
// the other steps, the sum check on counts, or the real site.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { main } from '../scripts/prove-live';

type Json = Record<string, unknown>;

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });

function countBody(): Json {
  return {
    source: 'detroit',
    name: 'Detroit',
    askedAt: '2027-03-01T12:00:00.000Z',
    asOf: { date: '2027-02-28', basis: 'published by the city' },
    total: 300_000,
    counts: { lead: 10_000, 'galvanized-requiring-replacement': 20_000, unknown: 70_000, 'non-lead': 200_000 },
    basis: 'city class',
    version: '0.10.0',
  };
}

async function stepOne(body: Json): Promise<string> {
  const fake = (async (input: RequestInfo | URL) => {
    if (new URL(String(input)).pathname === '/api/count') return json(body);
    return json({});
  }) as typeof fetch;
  const out: string[] = [];
  await main(['--base', 'https://aavi.example'], { out: (l) => out.push(l), err: () => undefined }, { fetch: fake });
  return out.find((l) => l.startsWith('step 1')) ?? '';
}

const FIELDS = ['source', 'name', 'askedAt', 'total', 'lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'] as const;
const CLASSES = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];

function wrongTyped(field: string, bad: unknown): Json {
  const body = countBody();
  if (CLASSES.includes(field)) body.counts = { ...(body.counts as Json), [field]: bad };
  else body[field] = bad;
  return body;
}

describe('Property 25: the type check rejects a wrong-typed count field', () => {
  // **Validates: Requirements 12.6**
  it('passes a body with every field of its documented type', async () => {
    expect(await stepOne(countBody())).toContain(': pass');
  });

  it('fails when one text field holds a non-string', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('source', 'name', 'askedAt'),
        fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.integer(), { maxLength: 2 })),
        async (field, bad) => {
          expect(await stepOne(wrongTyped(field, bad))).toContain(': fail');
        },
      ),
      { numRuns: 25 },
    );
  });

  it('fails when total or a class count holds a non-number', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...FIELDS.slice(3)),
        fc.oneof(fc.string(), fc.boolean(), fc.constant(null), fc.array(fc.integer(), { maxLength: 2 })),
        async (field, bad) => {
          expect(await stepOne(wrongTyped(field, bad))).toContain(': fail');
        },
      ),
      { numRuns: 25 },
    );
  });
});
