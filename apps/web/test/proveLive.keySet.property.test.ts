// Covers the exact-key check of prove-live on the count reply and on a /api/cities entry, through a
// stubbed fetch. It does not cover the lookup and check replies, or the real site.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { specs } from '@aavi/sources';
import { BUILDINGS, DEMO, buildingAddress } from '@aavi/sources/buildings';
import { main } from '../scripts/prove-live';

type Json = Record<string, unknown>;

const CHOICE = '810 UNION ST, NORFOLK, VA, 23510';
const COUNT_KEYS = ['source', 'name', 'askedAt', 'asOf', 'total', 'counts', 'basis', 'version'];
const CITY_KEYS = ['key', 'name', 'publisherPage', 'city', 'state', 'status', 'takenAt', 'stale', 'days', 'fieldsChangedOn', 'countDrops'];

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

function cityEntry(key: string): Json {
  return {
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
  };
}

// The line the Census geocoder returns for a building: upper case, with a comma before the ZIP.
function censusLine(b: { number: string; typedStreet: string; tail: string }): string {
  return `${b.number} ${b.typedStreet}, ${b.tail.replace(/ (\d{5})$/, ', $1')}`.toUpperCase();
}

// An answer with all 11 keys the lookup route sends.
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

function lookup(body: Json): Response {
  const address = String(body.address);
  const confirm = body.confirm;
  if (address === buildingAddress(BUILDINGS.norfolk!)) {
    return typeof confirm === 'string'
      ? json(answer('norfolk', 'non-lead', confirm))
      : json({ state: 'confirm-address', choices: [CHOICE] });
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
}

function checkBody(): Json {
  const row = (n: number): Json => ({ rowId: `row-${n}`, class: 'unknown', parts: { wholeLine: { raw: 'Unknown', class: 'unknown' } } });
  return { source: 'detroit', asOf: 'date not published', rows: [1, 2, 3, 4, 5].map(row) };
}

async function run(count: Json, cityEdit: (entry: Json) => Json) {
  const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/count') return json(count);
    if (url.pathname === '/api/lookup') return lookup(JSON.parse(String(init?.body)) as Json);
    if (url.pathname === '/api/cities') {
      return json({ cities: [...specs.keys()].map((k, i) => (i === 0 ? cityEdit(cityEntry(k)) : cityEntry(k))) });
    }
    return json(checkBody());
  }) as typeof fetch;
  const out: string[] = [];
  const code = await main(['--base', 'https://aavi.example'], { out: (l) => out.push(l), err: () => undefined }, { fetch: fake });
  return { code, out };
}

const identity = (e: Json): Json => e;
const without = (o: Json, k: string): Json => Object.fromEntries(Object.entries(o).filter(([key]) => key !== k));

describe('Property 23: key-set check rejects any missing or extra key', () => {
  // **Validates: Requirements 12.1, 12.5**
  it('passes the unmutated bodies', async () => {
    const r = await run(countBody(), identity);
    expect(r.code).toBe(0);
  });

  it('fails a count body with one documented key removed', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...COUNT_KEYS), async (key) => {
        const r = await run(without(countBody(), key), identity);
        expect(r.out.find((l) => l.startsWith('step 1'))).toContain(': fail');
        expect(r.code).toBe(1);
      }),
      { numRuns: 8 },
    );
  });

  it('fails a count body with one undocumented key added', async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[a-z]{3,10}$/).filter((k) => !COUNT_KEYS.includes(k)), async (key) => {
        const r = await run({ ...countBody(), [key]: 1 }, identity);
        expect(r.out.find((l) => l.startsWith('step 1'))).toContain(': fail');
      }),
      { numRuns: 10 },
    );
  });

  it('fails a cities entry with one documented key removed', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...CITY_KEYS.filter((k) => k !== 'key')), async (key) => {
        const r = await run(countBody(), (e) => without(e, key));
        expect(r.out.find((l) => l.startsWith('step 3'))).toContain(': fail');
        expect(r.code).toBe(1);
      }),
      { numRuns: 9 },
    );
  });

  it('fails a cities entry with one undocumented key added', async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[a-z]{3,10}$/).filter((k) => !CITY_KEYS.includes(k)), async (key) => {
        const r = await run(countBody(), (e) => ({ ...e, [key]: 1 }));
        expect(r.out.find((l) => l.startsWith('step 3'))).toContain(': fail');
      }),
      { numRuns: 10 },
    );
  });
});
