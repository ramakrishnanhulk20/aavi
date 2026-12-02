// Does not cover the value lines and their marks in depth, the live city servers, or the hook that runs
// the gate. It checks the command's verdicts, exit codes, usage and registry failures, and that
// no failure line carries a count, a class, a key, a token or a URL.
// Requirements 1.3, 1.4, 1.6, 2.6, 3.3, 3.5, 3.6, 3.7, 6.1 to 6.4, 6.7, 6.8, 15.1, 15.6, 15.7.
import { describe, expect, it, vi } from 'vitest';
import { main, type Registry } from '../scripts/gate.js';
import { SpecError, assertValidSpec } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { liveSpec, withFieldList } from './helpers/fieldListStub.js';

// A hand-built source cannot produce a less-severe row: the classifier never ranks the overall class
// below the whole-line class. The summary is wrapped so one test can force that count and reach the verdict.
const forced = vi.hoisted(() => ({ less: 0 }));
vi.mock('../scripts/crosscheck.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../scripts/crosscheck.js')>();
  return {
    ...real,
    summarizeGroups: (...args: Parameters<typeof real.summarizeGroups>) => {
      const summary = real.summarizeGroups(...args);
      if (typeof summary === 'string' || forced.less === 0) return summary;
      return { ...summary, less: forced.less };
    },
  };
});

const KEY = 'zzgate';
const HOST = 'gate-fixture.example';
const TOKEN = 'tok-9f3a7c21-secret';

const LEAD_MAP = { PB: 'lead', COP: 'non-lead' };

const rawSpec = {
  key: KEY,
  name: 'Fixture Water Department',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
  fieldsHash: '0'.repeat(64),
  publisherPage: `https://${HOST}/lead`,
  dialect: 'arcgis',
  endpoint: `https://${HOST}/arcgis/rest/services/Lines/FeatureServer/0`,
  locality: { city: 'Fixtureville', state: 'MI', stateFips: '26', placeGeoids: ['2622000'] },
  addressField: 'ADDR',
  addressPattern: 'prefix',
  asOf: { kind: 'none' },
  wholeLine: {
    field: 'W',
    classMap: { Lead: 'lead', 'Non-Lead': 'non-lead', Unknown: 'unknown' },
  },
  utilitySide: { raiseOnly: [{ field: 'U', classMap: LEAD_MAP }] },
  homeSide: { raiseOnly: [{ field: 'H', classMap: LEAD_MAP }] },
} as unknown as SourceSpec;
const spec = liveSpec(rawSpec);
assertValidSpec(spec);

const registry: Registry = { specFor: (key) => (key === KEY ? spec : undefined) };

// 5 non-lead rows and 2 lead rows: 7 in all.
const CLEAN = [
  { attributes: { W: 'Non-Lead', U: 'COP', H: 'COP', n: 5 } },
  { attributes: { W: 'Lead', U: 'PB', H: 'COP', n: 2 } },
];

function feed(over: { count?: Scripted; groups?: Scripted } = {}) {
  return createFakeFetch(withFieldList(spec, (url) =>
    url.searchParams.has('returnCountOnly')
      ? (over.count ?? { json: { count: 7 } })
      : (over.groups ?? { json: { features: CLEAN } }),
  ));
}

async function run(
  argv: string[],
  fake: ReturnType<typeof feed>,
  loadRegistry: () => Promise<Registry> = async () => registry,
) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (l) => out.push(l), err: (l) => err.push(l) }, { fetch: fake.fetch, appToken: TOKEN }, loadRegistry);
  const text = [...out, ...err].join('\n');
  expect(text).not.toContain(TOKEN);
  expect(text).not.toContain(HOST);
  expect(text).not.toContain('https:');
  expect(text).not.toContain('returnCountOnly');
  return { out, err, code };
}

function expectFailureOnly(result: { out: string[]; code: number }, kind: string) {
  expect(result.code).toBe(1);
  expect(result.out.at(-1)).toBe(`gate: fail ${kind}`);
  expect(result.out.filter((l) => l.startsWith('value\t') || l.startsWith('rows '))).toEqual([]);
  expect(result.out.filter((l) => l.startsWith('gate:'))).toEqual([`gate: fail ${kind}`]);
}

describe('gate: clean source', () => {
  it('prints the full report and ends with gate: pass', async () => {
    forced.less = 0;
    const fake = feed();
    const { out, err, code } = await run([KEY], fake);
    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out.at(-1)).toBe('gate: pass');
    expect(out.slice(0, 7)).toEqual([
      'dialect arcgis',
      expect.stringMatching(/^part W wholeLine$/),
      expect.stringMatching(/^part [UH] (utility|home)Side\.raiseOnly$/),
      expect.stringMatching(/^part [UH] (utility|home)Side\.raiseOnly$/),
      'address pattern prefix',
      'locality city state stateFips placeGeoids',
      'record date none',
    ]);
    expect(out).toContain('value\tW\t"Non-Lead"\tnon-lead\t5');
    expect(out).toContain('value\tW\t"Lead"\tlead\t2');
    expect(out).toContain('value\tW\t"Unknown"\tunknown\t0\tnot seen');
    expect(out).toContain('rows total 7');
    expect(out).toContain('rows grouped 7');
    expect(out).toContain('rows lead 2');
    expect(out).toContain('rows non-lead 5');
    expect(out).toContain('rows more-severe 0');
    expect(out).toContain('rows equal 7');
    expect(out).toContain('rows less-severe 0');
    expect(fake.calls()).toBe(3);
  });
});

describe('gate: usage', () => {
  it.each([[[]], [['one', 'two']]])('gives usage and exit 2 for %j with no call', async (argv) => {
    const fake = feed();
    const { out, err, code } = await run(argv, fake);
    expect(code).toBe(2);
    expect(out).toEqual([]);
    expect(err).toEqual(['usage: npm run gate -w @aavi/sources -- <source>']);
    expect(fake.calls()).toBe(0);
  });
});

describe('gate: unknown source', () => {
  it.each([[''], ['DETROIT'], ['Denver'], ['constructor']])('refuses %j with no call', async (key) => {
    const fake = feed();
    const { out, err, code } = await run([key], fake, () => import('../src/specs.js'));
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['error: unknown-source']);
    expect(fake.calls()).toBe(0);
  });
});

describe('gate: registry load', () => {
  it('prints bad-spec and the SpecError path', async () => {
    const fake = feed();
    const { out, code } = await run([KEY], fake, async () => {
      throw new SpecError('utilitySide.official.classMap', 'bad class');
    });
    expect(code).toBe(1);
    expect(out).toEqual(['gate: fail bad-spec', 'utilitySide.official.classMap']);
    expect(fake.calls()).toBe(0);
  });

  it('prints bad-spec alone for a plain Error', async () => {
    const fake = feed();
    const { out, err, code } = await run([KEY], fake, async () => {
      throw new Error('boom https://secret.example/path');
    });
    expect(code).toBe(1);
    expect(out).toEqual(['gate: fail bad-spec']);
    expect(err).toEqual([]);
    expect(fake.calls()).toBe(0);
  });
});

describe('gate: Feed failures', () => {
  const failures: [string, Scripted, string][] = [
    ['error object', { json: { error: { code: 400, message: 'bad' } } }, 'feed-error'],
    ['malformed json', { fault: 'malformed-json' }, 'bad-json'],
    ['wrong shape', { json: [] }, 'bad-json'],
    ['oversize body', { fault: 'oversize-body' }, 'transport-limit'],
    ['http 500', { fault: 'server-error' }, 'transport-limit'],
    ['network error', { fault: 'transport-error' }, 'transport-limit'],
    ['certificate error', { fault: 'certificate-error' }, 'transport-limit'],
    ['redirect to another host', { redirectTo: 'https://other.example/x' }, 'transport-limit'],
  ];

  it.each(failures)('count request: %s', async (_name, reply, kind) => {
    const fake = feed({ count: reply });
    const result = await run([KEY], fake);
    expectFailureOnly(result, kind);
    expect(fake.calls()).toBe(2);
  });

  it('count request: a bad count', async () => {
    const fake = feed({ count: { json: { count: -1 } } });
    expectFailureOnly(await run([KEY], fake), 'bad-count');
  });

  it.each(failures)('group request: %s', async (_name, reply, kind) => {
    const fake = feed({ groups: reply });
    const result = await run([KEY], fake);
    expectFailureOnly(result, kind);
    expect(fake.calls()).toBe(3);
  });

  it('group request: a bad row count', async () => {
    const features = [{ attributes: { W: 'Lead', U: 'PB', H: 'PB', n: '3' } }];
    expectFailureOnly(await run([KEY], feed({ groups: { json: { features } } })), 'bad-count');
  });

  it('group request: a value that is not text, null or a whole number', async () => {
    const features = [{ attributes: { W: { a: 1 }, U: 'PB', H: 'PB', n: 3 } }];
    expectFailureOnly(await run([KEY], feed({ groups: { json: { features } } })), 'bad-json');
  });
});

describe('gate: too many groups', () => {
  it('fails when the server says the list was cut short, with no counts printed', async () => {
    const groups = { json: { features: CLEAN, exceededTransferLimit: true } };
    expectFailureOnly(await run([KEY], feed({ groups })), 'too-many-groups');
  });

  it('fails for more than 1000 groups, with no counts printed', async () => {
    const features = Array.from({ length: 1001 }, (_, i) => ({ attributes: { W: `V${i}`, U: 'COP', H: 'COP', n: 1 } }));
    expectFailureOnly(await run([KEY], feed({ groups: { json: { features } } })), 'too-many-groups');
  });
});

describe('gate: count and severity verdicts', () => {
  it('fails count-mismatch and still prints both totals', async () => {
    forced.less = 0;
    const { out, code } = await run([KEY], feed({ count: { json: { count: 8 } } }));
    expect(code).toBe(1);
    expect(out).toContain('rows total 8');
    expect(out).toContain('rows grouped 7');
    expect(out.at(-1)).toBe('gate: fail count-mismatch');
    expect(out.filter((l) => l.startsWith('gate:'))).toHaveLength(1);
  });

  it('fails less-severe when a row ends below its whole-line class', async () => {
    forced.less = 3;
    try {
      const { out, code } = await run([KEY], feed());
      expect(code).toBe(1);
      expect(out).toContain('rows less-severe 3');
      expect(out.at(-1)).toBe('gate: fail less-severe');
    } finally {
      forced.less = 0;
    }
  });

  it('puts count-mismatch before less-severe', async () => {
    forced.less = 3;
    try {
      const { out } = await run([KEY], feed({ count: { json: { count: 8 } } }));
      expect(out.at(-1)).toBe('gate: fail count-mismatch');
    } finally {
      forced.less = 0;
    }
  });

  it('puts a Feed failure before count-mismatch and less-severe', async () => {
    forced.less = 3;
    try {
      const result = await run([KEY], feed({ count: { json: { count: 8 } }, groups: { fault: 'malformed-json' } }));
      expectFailureOnly(result, 'bad-json');
      const first = await run([KEY], feed({ count: { fault: 'server-error' } }));
      expectFailureOnly(first, 'transport-limit');
    } finally {
      forced.less = 0;
    }
  });
});

describe('gate: nothing secret in output', () => {
  it('prints no token, key or URL on pass or on failure', async () => {
    forced.less = 0;
    for (const fake of [feed(), feed({ count: { fault: 'server-error' } }), feed({ count: { json: { count: 9 } } })]) {
      const { out, err } = await run([KEY], fake);
      const text = [...out, ...err].join('\n');
      expect(text).not.toContain(KEY);
      expect(text).not.toContain(TOKEN);
    }
  });
});
