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

const NORFOLK_CHOICE = '810 UNION ST, NORFOLK, VA, 23510';

function lookupBody(address: string, confirm?: string): Json {
  if (address === buildingAddress(BUILDINGS.norfolk!)) {
    if (confirm === undefined) return { state: 'confirm-address', choices: [NORFOLK_CHOICE] };
    return { state: 'answer', source: 'norfolk', class: 'non-lead', matchedAddress: confirm };
  }
  const detroit = buildingAddress(DEMO.find((d) => d.expectedClass === 'lead')!);
  if (address === detroit) return { state: 'answer', source: 'detroit', class: 'lead' };
  if (address === buildingAddress(BUILDINGS.stlouis!)) return { state: 'answer', source: 'stlouis', class: 'lead' };
  if (address === buildingAddress(BUILDINGS.nys!)) return { state: 'answer', source: 'nys', class: 'unknown' };
  return { state: 'not-covered' };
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
  const norfolkLookup = (make: (confirm: string) => Json): Handler => (_u, b) => {
    const address = String(b?.address);
    const confirm = typeof b?.confirm === 'string' ? b.confirm : undefined;
    if (address !== buildingAddress(BUILDINGS.norfolk!) || confirm === undefined) {
      return jsonResponse(lookupBody(address, confirm));
    }
    return jsonResponse(make(confirm));
  };

  async function expectStepFail(overrides: Record<string, Handler>, label: string) {
    const r = await run(BASE_ARGS, overrides);
    expect(r.code).toBe(1);
    expect(r.out.find((l) => l.startsWith(label))).toContain(': fail');
    expect(r.out.at(-1)).toBe('m7: fail');
  }

  it('looks up Norfolk City Hall, sends the confirm step and passes on non-lead from norfolk', async () => {
    const posts: Json[] = [];
    const inner = stub().fetch;
    const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof init?.body === 'string') posts.push(JSON.parse(init.body) as Json);
      return inner(input, init);
    }) as typeof fetch;
    const out: string[] = [];
    const code = await main(BASE_ARGS, { out: (l) => out.push(l), err: () => undefined }, { fetch: spy });
    const norfolk = posts.filter((p) => p.address === '810 Union St, Norfolk, VA 23510');
    expect(norfolk).toHaveLength(2);
    expect(norfolk[1]!.confirm).toBe(NORFOLK_CHOICE);
    expect(code).toBe(0);
  });

  it('fails when Norfolk City Hall answers from another source', async () => {
    await expectStepFail(
      { '/api/lookup': norfolkLookup((c) => ({ state: 'answer', source: 'detroit', class: 'non-lead', matchedAddress: c })) },
      'step 2',
    );
  });

  it('fails when Norfolk City Hall does not read non-lead', async () => {
    await expectStepFail(
      { '/api/lookup': norfolkLookup((c) => ({ state: 'answer', source: 'norfolk', class: 'unknown', matchedAddress: c })) },
      'step 2',
    );
  });

  it('fails when matchedAddress differs from the confirmed choice', async () => {
    await expectStepFail(
      {
        '/api/lookup': norfolkLookup(() => ({
          state: 'answer',
          source: 'norfolk',
          class: 'non-lead',
          matchedAddress: '1 OTHER ST, NORFOLK, VA, 23510',
        })),
      },
      'step 2',
    );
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
