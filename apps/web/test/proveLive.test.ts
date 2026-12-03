// Covers prove-live against a stubbed fetch held in memory. It does not cover the real site, real
// network timeouts, the redirect and size caps, the per-route call budget, or the entry-point guard.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { SEVERITY_ORDER, specs } from '@aavi/sources';
import { BUILDINGS, DEMO, buildingAddress } from '@aavi/sources/buildings';
import { checkClassifier, main, parseBase, printable } from '../scripts/prove-live';

type Json = Record<string, unknown>;
type Handler = (url: URL, body: Json | null) => Response;

const BASE = 'https://aavi.example';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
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

// The line the Census geocoder returns for a building: upper case, with a comma before the ZIP.
function censusLine(b: { number: string; typedStreet: string; tail: string }): string {
  return `${b.number} ${b.typedStreet}, ${b.tail.replace(/ (\d{5})$/, ', $1')}`.toUpperCase();
}

interface Pinned {
  key: string;
  label: string;
  building: { number: string; typedStreet: string; word: string; tail: string };
  cls: string;
}

const PINNED: readonly Pinned[] = [
  { key: 'detroit', label: 'detroit demo', building: DEMO.find((d) => d.expectedClass === 'lead')!, cls: 'lead' },
  { key: 'stlouis', label: 'st louis city hall', building: BUILDINGS.stlouis!, cls: 'lead' },
  { key: 'nys', label: 'buffalo city hall', building: BUILDINGS.nys!, cls: 'unknown' },
  { key: 'norfolk', label: 'norfolk city hall', building: BUILDINGS.norfolk!, cls: 'non-lead' },
];

// An answer with all 11 keys the lookup route sends.
function fullAnswer(source: string, cls: string, matchedAddress: string): Json {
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

// A source key listed in confirmFor answers with a one-line choice list first. Every other source
// answers directly, because Census matches the line exactly (C11).
function lookupBody(address: string, confirm?: string, confirmFor: readonly string[] = []): Json {
  const hit = PINNED.find((p) => address === buildingAddress(p.building));
  if (hit === undefined) return { state: 'not-covered' };
  const line = censusLine(hit.building);
  if (confirmFor.includes(hit.key)) {
    if (confirm === undefined) return { state: 'confirm-address', choices: [line] };
    return fullAnswer(hit.key, hit.cls, confirm);
  }
  return fullAnswer(hit.key, hit.cls, line);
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

function checkBody(partClass: unknown = 'unknown', rowClass: unknown = 'unknown'): Json {
  const row = (n: number): Json => ({
    rowId: `row-${n}`,
    class: rowClass,
    parts: { wholeLine: { raw: 'Unknown', class: partClass } },
  });
  return { source: 'detroit', asOf: 'date not published', rows: [1, 2, 3, 4, 5].map(row) };
}

const PASSING: Record<string, Handler> = {
  '/api/count': () => jsonResponse(countBody()),
  '/api/lookup': (_u, body) =>
    jsonResponse(lookupBody(String(body?.address), typeof body?.confirm === 'string' ? body.confirm : undefined)),
  '/api/cities': () => jsonResponse(citiesBody()),
  '/api/check': () => jsonResponse(checkBody()),
};

function stub(overrides: Record<string, Handler> = {}): { fetch: typeof fetch; calls: string[] } {
  const routes = { ...PASSING, ...overrides };
  const calls: string[] = [];
  const fake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    const handler = routes[url.pathname];
    if (handler === undefined) return new Response('nope', { status: 404 });
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Json) : null;
    return handler(url, body);
  };
  return { fetch: fake as typeof fetch, calls };
}

async function run(argv: string[], overrides: Record<string, Handler> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const s = stub(overrides);
  const code = await main(argv, { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: s.fetch });
  return { code, out, err, calls: s.calls };
}

const BASE_ARGS = ['--base', BASE];

describe('printable', () => {
  it('writes an ANSI escape as a literal \\u001b', () => {
    expect(printable('\u001b[31mred')).toBe('\\u001b[31mred');
  });

  it('writes bidirectional marks and astral characters as escapes', () => {
    expect(printable('a\u202eb')).toBe('a\\u202eb');
    expect(printable('\u{1F600}')).toBe('\\u{1f600}');
  });

  it('cuts the text at the limit', () => {
    expect(printable('abcdef', 3)).toBe('abc');
  });

  it('only ever returns printable ASCII', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (text) => /^[\u0020-\u007e]*$/.test(printable(text))),
    );
  });
});

describe('parseBase', () => {
  it('accepts a bare https origin', () => {
    expect(parseBase('https://aavi.example')).toEqual({ ok: true, origin: 'https://aavi.example' });
  });

  it.each([
    'http://aavi.example',
    'ftp://aavi.example',
    'https://user:pw@aavi.example',
    'https://aavi.example/path',
    'https://aavi.example/?q=1',
    'https://aavi.example/#top',
    'aavi.example',
    '',
  ])('refuses %s', (value) => {
    expect(parseBase(value)).toEqual({ ok: false });
  });

  it('refuses anything that is not a string', () => {
    expect(parseBase(undefined)).toEqual({ ok: false });
    expect(parseBase(42)).toEqual({ ok: false });
  });

  it('refuses every non-https scheme', () => {
    fc.assert(
      fc.property(fc.constantFrom('http', 'ftp', 'ws', 'file', 'javascript'), fc.domain(), (scheme, host) => {
        expect(parseBase(`${scheme}://${host}`)).toEqual({ ok: false });
      }),
    );
  });
});

describe('main base handling', () => {
  it('refuses a non-https base, exits 2, makes no call and prints no verdict', async () => {
    const r = await run(['--base', 'http://aavi.example']);
    expect(r.code).toBe(2);
    expect(r.calls).toEqual([]);
    expect(r.out).toEqual([]);
    expect(r.err.length).toBeGreaterThan(0);
  });

  it('refuses a missing base', async () => {
    const r = await run([]);
    expect(r.code).toBe(2);
    expect(r.calls).toEqual([]);
  });
});

describe('main against a fully passing stub', () => {
  it('passes every step, exits 0 and ends with m7: pass', async () => {
    const r = await run(BASE_ARGS);
    expect(r.out).toHaveLength(6);
    expect(r.out.slice(0, 5).every((l) => l.includes(': pass'))).toBe(true);
    expect(r.out.at(-1)).toBe('m7: pass');
    expect(r.code).toBe(0);
  });

  it('accepts --base=value', async () => {
    const r = await run([`--base=${BASE}`]);
    expect(r.code).toBe(0);
  });

  it('sends no cookie, key or authorization header', async () => {
    const seen: Headers[] = [];
    const inner = stub().fetch;
    const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Headers(init?.headers));
      return inner(input, init);
    }) as typeof fetch;
    await main(BASE_ARGS, { out: () => undefined, err: () => undefined }, { fetch: spy });
    expect(seen.length).toBeGreaterThan(0);
    for (const h of seen) {
      expect(h.has('cookie')).toBe(false);
      expect(h.has('authorization')).toBe(false);
      expect(h.has('x-api-key')).toBe(false);
    }
  });
});

describe('main fails unless the shape is exact', () => {
  async function expectFail(overrides: Record<string, Handler>, stepLabel: string) {
    const r = await run(BASE_ARGS, overrides);
    expect(r.code).toBe(1);
    expect(r.out.at(-1)).toBe('m7: fail');
    expect(r.out.find((l) => l.startsWith(stepLabel))).toContain(': fail');
  }

  it('fails on a 200 response with an empty body', async () => {
    const empty: Handler = () => jsonResponse('');
    const r = await run(BASE_ARGS, {
      '/api/count': empty,
      '/api/lookup': empty,
      '/api/cities': empty,
      '/api/check': empty,
    });
    expect(r.code).not.toBe(0);
    expect(r.out.slice(0, 4).every((l) => l.includes(': fail'))).toBe(true);
    expect(r.out.at(-1)).toBe('m7: fail');
  });

  it('fails on a 200 response with no content type', async () => {
    await expectFail({ '/api/count': () => new Response('{}', { status: 200 }) }, 'step 1');
  });

  it('fails when count has an extra key', async () => {
    await expectFail({ '/api/count': () => jsonResponse({ ...countBody(), extra: 1 }) }, 'step 1');
  });

  it('fails when the counts do not sum to total', async () => {
    const body = countBody();
    body.total = 300_001;
    await expectFail({ '/api/count': () => jsonResponse(body) }, 'step 1');
  });

  it('fails when total is not above 200,000', async () => {
    const body = { ...countBody(), total: 200_000, counts: { lead: 0, 'galvanized-requiring-replacement': 0, unknown: 0, 'non-lead': 200_000 } };
    await expectFail({ '/api/count': () => jsonResponse(body) }, 'step 1');
  });

  it('fails when a not-covered lookup carries a class', async () => {
    await expectFail(
      {
        '/api/lookup': (_u, b) => {
          const body = lookupBody(String(b?.address));
          return jsonResponse(body.state === 'not-covered' ? { ...body, class: 'non-lead' } : body);
        },
      },
      'step 2',
    );
  });

  it('fails when the Detroit demo does not read lead', async () => {
    await expectFail(
      {
        '/api/lookup': (_u, b) => {
          const body = lookupBody(String(b?.address));
          return jsonResponse(body.source === 'detroit' ? { ...body, class: 'non-lead' } : body);
        },
      },
      'step 2',
    );
  });

  it('fails when a city is missing from the list', async () => {
    const body = citiesBody();
    (body.cities as unknown[]).pop();
    await expectFail({ '/api/cities': () => jsonResponse(body) }, 'step 3');
  });

  it('fails when check returns four rows', async () => {
    const body = checkBody();
    (body.rows as unknown[]).pop();
    await expectFail({ '/api/check': () => jsonResponse(body) }, 'step 4');
  });

  it('fails when a check row holds an address', async () => {
    const body = checkBody();
    (body.rows as Json[])[0]!.rowId = '123 Main Street';
    await expectFail({ '/api/check': () => jsonResponse(body) }, 'step 4');
  });

  it('fails on a non-200 status even with a valid body', async () => {
    await expectFail({ '/api/count': () => jsonResponse(countBody(), 500) }, 'step 1');
  });

  it('prints upstream escapes literally and never as a control character', async () => {
    const body = { ...countBody(), source: '\u001b[31mdetroit' };
    const r = await run(BASE_ARGS, { '/api/count': () => jsonResponse(body) });
    const joined = r.out.join('\n');
    expect(joined).toContain('\\u001b[31mdetroit');
    expect(joined).not.toContain('\u001b');
    expect(r.out.at(-1)).toBe('m7: fail');
  });

  it('ends with a verdict line whichever step fails', () => {
    const steps = ['/api/count', '/api/lookup', '/api/cities', '/api/check'] as const;
    return fc.assert(
      fc.asyncProperty(fc.constantFrom(...steps), async (path) => {
        const r = await run(BASE_ARGS, { [path]: () => jsonResponse('') });
        expect(r.out.at(-1)).toBe('m7: fail');
        expect(r.code).toBe(1);
      }),
      { numRuns: 8 },
    );
  });
});

describe('main checks the content of an answer', () => {
  async function expectStepFail(overrides: Record<string, Handler>, label: string) {
    const r = await run(BASE_ARGS, overrides);
    expect(r.code).toBe(1);
    expect(r.out.find((l) => l.startsWith(label))).toContain(': fail');
    expect(r.out.at(-1)).toBe('m7: fail');
  }

  // The failure must name the tweaked building. For Norfolk City Hall it must also not be the old
  // rule that forced a choice list, which would hide the content check.
  async function expectBuildingFail(key: string, handler: Handler) {
    const r = await run(BASE_ARGS, { '/api/lookup': handler });
    const line = r.out.find((l) => l.startsWith('step 2')) ?? '';
    expect(r.code).toBe(1);
    expect(line).toContain(': fail');
    expect(line).toContain(`${PINNED.find((p) => p.key === key)!.label}:`);
    if (key === 'norfolk') expect(line).not.toContain('expected a choice list');
    expect(r.out.at(-1)).toBe('m7: fail');
  }

  // A lookup handler where the sources in confirmFor ask for a confirm step and the rest answer
  // directly. tweak edits the answer body of one source, on either path.
  const lookupWith =
    (confirmFor: readonly string[], tweak?: (body: Json, key: string) => Json): Handler =>
    (_u, b) => {
      const address = String(b?.address);
      const confirm = typeof b?.confirm === 'string' ? b.confirm : undefined;
      const body = lookupBody(address, confirm, confirmFor);
      const hit = PINNED.find((p) => address === buildingAddress(p.building));
      if (tweak === undefined || hit === undefined || body.state !== 'answer') return jsonResponse(body);
      return jsonResponse(tweak(body, hit.key));
    };

  const PATHS: readonly { name: string; confirmFor: readonly string[] }[] = [
    { name: 'direct', confirmFor: [] },
    { name: 'confirm', confirmFor: PINNED.map((p) => p.key) },
  ];

  async function lookupPosts(handler: Handler) {
    const posts: Json[] = [];
    const inner = stub({ '/api/lookup': handler }).fetch;
    const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof init?.body === 'string') posts.push(JSON.parse(init.body) as Json);
      return inner(input, init);
    }) as typeof fetch;
    const out: string[] = [];
    const code = await main(BASE_ARGS, { out: (l) => out.push(l), err: () => undefined }, { fetch: spy });
    return { posts, out, code };
  }

  it('accepts a direct answer for every building, Norfolk City Hall included, with one request each', async () => {
    const r = await lookupPosts(lookupWith([]));
    const norfolk = r.posts.filter((p) => p.address === buildingAddress(BUILDINGS.norfolk!));
    expect(norfolk).toHaveLength(1);
    expect(norfolk[0]!.confirm).toBeUndefined();
    expect(r.out.find((l) => l.startsWith('step 2'))).toContain(': pass');
    expect(r.code).toBe(0);
  });

  it('accepts a one-choice confirm step followed by the confirmed answer for every building', async () => {
    const r = await lookupPosts(lookupWith(PINNED.map((p) => p.key)));
    const norfolk = r.posts.filter((p) => p.address === buildingAddress(BUILDINGS.norfolk!));
    expect(norfolk).toHaveLength(2);
    expect(norfolk[1]!.confirm).toBe(censusLine(BUILDINGS.norfolk!));
    expect(r.out.find((l) => l.startsWith('step 2'))).toContain(': pass');
    expect(r.code).toBe(0);
  });

  describe.each(PATHS)('on the $name path', ({ confirmFor }) => {
    it.each(PINNED.map((p) => p.key))('fails when %s answers from another source', async (key) => {
      await expectBuildingFail(
        key,
        lookupWith(confirmFor, (body, k) => (k === key ? { ...body, source: 'akron' } : body)),
      );
    });

    it('fails on a wrong pinned class for any building', () =>
      fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...PINNED.map((p) => p.key)),
          fc.constantFrom('lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'),
          async (key, wrong) => {
            const pin = PINNED.find((p) => p.key === key)!.cls;
            fc.pre(wrong !== pin);
            await expectBuildingFail(
              key,
              lookupWith(confirmFor, (body, k) => (k === key ? { ...body, class: wrong } : body)),
            );
          },
        ),
        { numRuns: 12 },
      ));

    it.each(PINNED.map((p) => p.key))('fails when %s has a matchedAddress other than the matched line', async (key) => {
      await expectBuildingFail(
        key,
        lookupWith(confirmFor, (body, k) =>
          k === key ? { ...body, matchedAddress: '1 OTHER ST, NORFOLK, VA, 23510' } : body,
        ),
      );
    });

    it.each(PINNED.map((p) => p.key))('fails when %s has no matchedAddress', async (key) => {
      await expectBuildingFail(
        key,
        lookupWith(confirmFor, (body, k) => {
          if (k !== key) return body;
          const { matchedAddress: _m, ...rest } = body;
          return rest;
        }),
      );
    });
  });

  it('fails when the confirm choice does not hold the check word', async () => {
    await expectStepFail(
      {
        '/api/lookup': (_u, b) =>
          jsonResponse(
            b?.address === buildingAddress(BUILDINGS.norfolk!) && b?.confirm === undefined
              ? { state: 'confirm-address', choices: ['1 OTHER ST, NORFOLK, VA, 23510'] }
              : lookupBody(String(b?.address), typeof b?.confirm === 'string' ? b.confirm : undefined),
          ),
      },
      'step 2',
    );
  });

  it('accepts a null class on a part in Check our work', async () => {
    const r = await run(BASE_ARGS, { '/api/check': () => jsonResponse(checkBody(null)) });
    expect(r.out.find((l) => l.startsWith('step 4'))).toContain(': pass');
    expect(r.code).toBe(0);
  });

  it('fails when a part class is a string that is not a class word', async () => {
    await expectStepFail({ '/api/check': () => jsonResponse(checkBody('safe')) }, 'step 4');
  });

  it.each([null, undefined, 'safe', 'Lead', 7, ''])('fails when the row class is %s', async (bad) => {
    // checkBody turns an undefined argument into 'unknown', so a missing class is built by dropping the key.
    const body = (): Json => {
      if (bad !== undefined) return checkBody(null, bad);
      const base = checkBody(null);
      const rows = (base.rows as Json[]).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'class')));
      return { ...base, rows };
    };
    await expectStepFail({ '/api/check': () => jsonResponse(body()) }, 'step 4');
  });

  it('fails when a count key is missing', async () => {
    const { basis: _basis, ...body } = countBody();
    await expectStepFail({ '/api/count': () => jsonResponse(body) }, 'step 1');
  });

  it('fails when a count field has the wrong type', async () => {
    await expectStepFail({ '/api/count': () => jsonResponse({ ...countBody(), name: 7 }) }, 'step 1');
    await expectStepFail({ '/api/count': () => jsonResponse({ ...countBody(), askedAt: 7 }) }, 'step 1');
  });

  it('fails when a city entry has an extra key', async () => {
    const body = citiesBody();
    (body.cities as Json[])[0]!.extra = 1;
    await expectStepFail({ '/api/cities': () => jsonResponse(body) }, 'step 3');
  });
});

describe('checkClassifier', () => {
  it('finds no broken rule in the real classifier', () => {
    expect(checkClassifier(200)).toBeNull();
  });

  it('uses the four severity classes', () => {
    expect(SEVERITY_ORDER).toHaveLength(4);
  });
});
