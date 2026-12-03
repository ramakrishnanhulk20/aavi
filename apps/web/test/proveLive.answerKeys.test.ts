// Covers how prove-live judges the shape of a lookup answer (all 11 keys, sourceUrl, asOf) through a
// stubbed fetch, and that its key list matches the lookup route's. It does not cover the other steps,
// the pinned classes, or the real site.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { specs } from '@aavi/sources';
import { BUILDINGS, DEMO, buildingAddress } from '@aavi/sources/buildings';
import { main } from '../scripts/prove-live';

type Json = Record<string, unknown>;

const BASE = 'https://aavi.example';

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });

// The line the Census geocoder returns for a building: upper case, with a comma before the ZIP.
function censusLine(b: { number: string; typedStreet: string; tail: string }): string {
  return `${b.number} ${b.typedStreet}, ${b.tail.replace(/ (\d{5})$/, ', $1')}`.toUpperCase();
}

const DETROIT = DEMO.find((d) => d.expectedClass === 'lead')!;
const PINNED = [
  { key: 'detroit', building: DETROIT, cls: 'lead' },
  { key: 'stlouis', building: BUILDINGS.stlouis!, cls: 'lead' },
  { key: 'nys', building: BUILDINGS.nys!, cls: 'unknown' },
  { key: 'norfolk', building: BUILDINGS.norfolk!, cls: 'non-lead' },
];

const ANSWER_KEYS = [
  'state', 'matchedAddress', 'class', 'wholeLine', 'utilitySide', 'homeSide', 'recordCount',
  'sourceName', 'sourceUrl', 'source', 'asOf',
];

function fullAnswer(key: string, cls: string, matchedAddress: string): Json {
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
    source: key,
    asOf: { date: '2027-02-28', basis: 'published by the city' },
  };
}

function lookupHandler(edit: (answer: Json) => Json): (body: Json) => Response {
  return (body) => {
    const address = String(body.address);
    const hit = PINNED.find((p) => address === buildingAddress(p.building));
    if (hit === undefined) return json({ state: 'not-covered' });
    return json(edit(fullAnswer(hit.key, hit.cls, censusLine(hit.building))));
  };
}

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

function citiesBody(): Json {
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

function checkBody(): Json {
  const row = (n: number): Json => ({
    rowId: `row-${n}`,
    class: 'unknown',
    parts: { wholeLine: { raw: 'Unknown', class: 'unknown' } },
  });
  return { source: 'detroit', asOf: 'date not published', rows: [1, 2, 3, 4, 5].map(row) };
}

async function run(edit: (answer: Json) => Json) {
  const lookup = lookupHandler(edit);
  const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/count') return json(countBody());
    if (url.pathname === '/api/cities') return json(citiesBody());
    if (url.pathname === '/api/lookup') return lookup(JSON.parse(String(init?.body)) as Json);
    return json(checkBody());
  }) as typeof fetch;
  const out: string[] = [];
  const code = await main(['--base', BASE], { out: (l) => out.push(l), err: () => undefined }, { fetch: fake });
  return { code, step2: out.find((l) => l.startsWith('step 2')) ?? '', last: out.at(-1) };
}

const same = (a: Json): Json => a;
const without = (a: Json, key: string): Json => Object.fromEntries(Object.entries(a).filter(([k]) => k !== key));

async function expectStep2Fails(edit: (answer: Json) => Json) {
  const r = await run(edit);
  expect(r.step2).toContain(': fail');
  expect(r.code).toBe(1);
  expect(r.last).toBe('m7: fail');
}

describe('prove-live checks the whole lookup answer', () => {
  it('passes a complete answer', async () => {
    const r = await run(same);
    expect(r.step2).toContain(': pass');
    expect(r.code).toBe(0);
  });

  it('fails an answer that holds only state, source, class and matchedAddress', async () => {
    await expectStep2Fails((a) => ({ state: a.state, source: a.source, class: a.class, matchedAddress: a.matchedAddress }));
  });

  it.each(ANSWER_KEYS)('fails an answer with the key %s missing', async (key) => {
    await expectStep2Fails((a) => without(a, key));
  });

  it('fails an answer with an extra key', async () => {
    await expectStep2Fails((a) => ({ ...a, neighbours: [] }));
  });

  it.each([
    ['not https', 'http://data.example/inventory'],
    ['another scheme', 'ftp://data.example/inventory'],
    ['does not parse', 'not a url'],
    ['empty', ''],
  ])('fails a sourceUrl that is %s', async (_name, sourceUrl) => {
    await expectStep2Fails((a) => ({ ...a, sourceUrl }));
  });

  it('fails a sourceUrl that is not a string', async () => {
    await expectStep2Fails((a) => ({ ...a, sourceUrl: 7 }));
  });

  it.each([
    ['a free-form string', 'yesterday'],
    ['a date in the wrong format', { date: '28/02/2027', basis: 'published by the city' }],
    ['a date with no basis', { date: '2027-02-28' }],
    ['a number', 7],
    ['null', null],
  ])('fails an asOf that is %s', async (_name, asOf) => {
    await expectStep2Fails((a) => ({ ...a, asOf }));
  });

  it.each(['date not published', 'date unavailable'])('accepts the asOf text "%s"', async (asOf) => {
    const r = await run((a) => ({ ...a, asOf }));
    expect(r.step2).toContain(': pass');
  });
});

describe('the key list prove-live checks equals the key list the lookup route sends', () => {
  const read = (relative: string): string => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

  it('matches, key for key', () => {
    const route = read('../app/api/lookup/route.ts');
    const start = route.indexOf("case 'answer':");
    const end = route.indexOf("case 'more-than-one-address'");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const bodyStart = route.indexOf('body: {', start);
    const bodyEnd = route.indexOf('\n        },', bodyStart);
    expect(bodyStart).toBeGreaterThan(start);
    expect(bodyEnd).toBeGreaterThan(bodyStart);
    const sent = [...route.slice(bodyStart, bodyEnd).matchAll(/^ {10}(\w+):/gm)].map((m) => m[1]!);

    const script = read('../scripts/prove-live.ts');
    const list = /ANSWER_KEYS[^=]*=\s*\[([^\]]*)\]/.exec(script);
    expect(list).not.toBeNull();
    const checked = [...list![1]!.matchAll(/'(\w+)'/g)].map((m) => m[1]!);

    expect(sent).toHaveLength(11);
    expect([...checked].sort()).toEqual([...sent].sort());
  });
});
