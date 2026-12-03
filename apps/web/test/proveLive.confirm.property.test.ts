// Covers the matchedAddress check after the Norfolk City Hall confirm step, through a stubbed fetch. It
// does not cover the other lookup cases, the other steps, or the real site.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { specs } from '@aavi/sources';
import { BUILDINGS, DEMO, buildingAddress } from '@aavi/sources/buildings';
import { main } from '../scripts/prove-live';

type Json = Record<string, unknown>;

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });

function otherBody(path: string): Json {
  if (path === '/api/count') {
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
  if (path === '/api/cities') {
    return {
      cities: [...specs.keys()].map((key) => ({
        key,
        name: key.toUpperCase(),
        publisherPage: `https://${key}.example/inventory`,
        city: key.toUpperCase(),
        state: 'XX',
        status: 'ok',
        takenAt: '2027-02-28T12:00:00.000Z',
        stale: false,
        days: [{ date: '2027-02-28', status: 'ok' }],
        fieldsChangedOn: [],
        countDrops: [],
      })),
    };
  }
  const row = (n: number): Json => ({ rowId: `row-${n}`, class: 'unknown', parts: { wholeLine: { raw: 'Unknown', class: 'unknown' } } });
  return { source: 'detroit', asOf: 'date not published', rows: [1, 2, 3, 4, 5].map(row) };
}

// The line the Census geocoder returns for a building: upper case, with a comma before the ZIP.
function censusLine(b: { number: string; typedStreet: string; tail: string }): string {
  return `${b.number} ${b.typedStreet}, ${b.tail.replace(/ (\d{5})$/, ', $1')}`.toUpperCase();
}

function answer(source: string, cls: string, matchedAddress: string): Json {
  const part = { field: 'MATERIAL', role: 'official', raw: 'Unknown', class: 'unknown' };
  return {
    state: 'answer',
    matchedAddress,
    class: cls,
    wholeLine: 'not-published',
    utilitySide: { class: 'unknown', parts: [part] },
    homeSide: { class: 'unknown', parts: [part] },
    recordCount: 1,
    sourceName: 'City water inventory',
    sourceUrl: 'https://data.example/inventory',
    source,
    asOf: { date: '2027-02-28', basis: 'published by the city' },
  };
}

async function stepTwo(choice: string, matched: string): Promise<string> {
  const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname !== '/api/lookup') return json(otherBody(url.pathname));
    const body = JSON.parse(String(init?.body)) as Json;
    const address = String(body.address);
    if (address === buildingAddress(BUILDINGS.norfolk!)) {
      return typeof body.confirm === 'string'
        ? json(answer('norfolk', 'non-lead', matched))
        : json({ state: 'confirm-address', choices: [choice] });
    }
    if (address === buildingAddress(DEMO.find((d) => d.expectedClass === 'lead')!)) {
      return json(answer('detroit', 'lead', censusLine(DEMO.find((d) => d.expectedClass === 'lead')!)));
    }
    if (address === buildingAddress(BUILDINGS.stlouis!)) {
      return json(answer('stlouis', 'lead', censusLine(BUILDINGS.stlouis!)));
    }
    if (address === buildingAddress(BUILDINGS.nys!)) {
      return json(answer('nys', 'unknown', censusLine(BUILDINGS.nys!)));
    }
    return json({ state: 'not-covered' });
  }) as typeof fetch;
  const out: string[] = [];
  await main(['--base', 'https://aavi.example'], { out: (l) => out.push(l), err: () => undefined }, { fetch: fake });
  return out.find((l) => l.startsWith('step 2')) ?? '';
}

// The choice must hold the check word UNION, or the run fails for a different reason.
const choiceArb = fc.stringMatching(/^[A-Z0-9 ,]{0,12}$/).map((tail) => `810 UNION ST ${tail}`);
const matchedArb = fc.stringMatching(/^[A-Z0-9 ,]{1,24}$/);

describe('Property 24: the confirm check requires matchedAddress to equal the confirmed choice', () => {
  // **Validates: Requirements 12.2**
  it('passes if and only if the two are equal', async () => {
    await fc.assert(
      fc.asyncProperty(choiceArb, matchedArb, fc.boolean(), async (choice, other, same) => {
        const matched = same ? choice : other;
        const line = await stepTwo(choice, matched);
        expect(line.includes(': pass')).toBe(matched === choice);
      }),
      { numRuns: 25 },
    );
  });
});
