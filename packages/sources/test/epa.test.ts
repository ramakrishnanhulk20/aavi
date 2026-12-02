// Covers epaSystemsAt with replies built in the test. It does not cover the live EPA
// server, the shared fetch guard (see net tests), or how routes use the result.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EPA_WATER_BOUNDARY_URL, epaSystemsAt } from '../src/epa.js';

const POINT = { lon: -79.9959, lat: 40.4406 };

function feature(id: unknown, name: unknown): unknown {
  return { attributes: { PWSID: id, PWS_Name: name } };
}

function reply(body: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('epaSystemsAt', () => {
  it('sends the exact query string', async () => {
    const urls: string[] = [];
    const fetchSpy = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ features: [] }), { status: 200 });
    }) as unknown as typeof fetch;

    await epaSystemsAt(POINT, { fetch: fetchSpy });

    expect(urls).toEqual([
      `${EPA_WATER_BOUNDARY_URL}?geometry=-79.9959%2C40.4406&geometryType=esriGeometryPoint` +
        '&inSR=4326&spatialRel=intersects&outFields=PWSID%2CPWS_Name&returnGeometry=false&resultRecordCount=3&f=json',
    ]);
  });

  it('returns id and name for each system', async () => {
    const result = await epaSystemsAt(POINT, {
      fetch: reply({ features: [feature('PA5020039', 'Pittsburgh Water and Sewer Authority')] }),
    });
    expect(result).toEqual([{ id: 'PA5020039', name: 'Pittsburgh Water and Sewer Authority' }]);
  });

  it('returns an empty list when no system covers the point', async () => {
    expect(await epaSystemsAt(POINT, { fetch: reply({ features: [] }) })).toEqual([]);
  });

  it('keeps only the first 3 systems', async () => {
    const features = ['PA0000001', 'PA0000002', 'PA0000003', 'PA0000004', 'PA0000005'].map((id) =>
      feature(id, `System ${id}`),
    );
    const result = await epaSystemsAt(POINT, { fetch: reply({ features }) });
    expect(result?.map((s) => s.id)).toEqual(['PA0000001', 'PA0000002', 'PA0000003']);
  });

  it('strips control characters, trims, and cuts names to 80 characters', async () => {
    const long = 'A'.repeat(100);
    const result = await epaSystemsAt(POINT, {
      fetch: reply({
        features: [feature('PA0000001', '  Water\u0000\n Co\u2028 '), feature('PA0000002', long)],
      }),
    });
    expect(result?.[0]?.name).toBe('Water Co');
    expect(result?.[1]?.name).toBe('A'.repeat(80));
  });

  it.each(['pa5020039', 'PA502003', 'PA50200390', 'P15020039', 'PA502003X', ''])(
    'returns null for the invalid id %j',
    async (id) => {
      expect(await epaSystemsAt(POINT, { fetch: reply({ features: [feature(id, 'Name')] }) })).toBeNull();
    },
  );

  it.each([[''], ['   '], ['\u0000\n'], [42], [null]])('returns null for the invalid name %j', async (name) => {
    expect(await epaSystemsAt(POINT, { fetch: reply({ features: [feature('PA0000001', name)] }) })).toBeNull();
  });

  it('returns null when one entry is invalid among valid ones', async () => {
    const features = [feature('PA0000001', 'Good'), feature('bad', 'Bad')];
    expect(await epaSystemsAt(POINT, { fetch: reply({ features }) })).toBeNull();
  });

  it('returns null when a bad entry sits beyond the cap', async () => {
    const features = [
      feature('PA0000001', 'A'),
      feature('PA0000002', 'B'),
      feature('PA0000003', 'C'),
      feature('PA0000004', 42),
    ];
    expect(await epaSystemsAt(POINT, { fetch: reply({ features }) })).toBeNull();
  });

  it.each([
    ['not an object', 'text'],
    ['an array', []],
    ['null', null],
    ['no features', {}],
    ['features not a list', { features: {} }],
    ['an error body', { error: { code: 400 }, features: [] }],
    ['a feature that is not an object', { features: ['x'] }],
    ['a feature without attributes', { features: [{}] }],
    ['attributes that are an array', { features: [{ attributes: [] }] }],
  ])('returns null for a wrong shape: %s', async (_label, body) => {
    expect(await epaSystemsAt(POINT, { fetch: reply(body) })).toBeNull();
  });

  it('returns null for a non-JSON reply', async () => {
    const fetchText = (async () => new Response('<html>', { status: 200 })) as unknown as typeof fetch;
    expect(await epaSystemsAt(POINT, { fetch: fetchText })).toBeNull();
  });

  it('returns null for a failed call', async () => {
    const down = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    expect(await epaSystemsAt(POINT, { fetch: down })).toBeNull();

    const serverError = (async () => new Response('{}', { status: 500 })) as unknown as typeof fetch;
    expect(await epaSystemsAt(POINT, { fetch: serverError })).toBeNull();
  });

  it('returns null on timeout', async () => {
    vi.useFakeTimers();
    const hang = (() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    const pending = epaSystemsAt(POINT, { fetch: hang });
    await vi.advanceTimersByTimeAsync(8_001);
    expect(await pending).toBeNull();
  });

  it('returns null without calling out for a non-finite point', async () => {
    const calls: string[] = [];
    const spy = (async (url: string) => {
      calls.push(url);
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    expect(await epaSystemsAt({ lon: Number.NaN, lat: 40 }, { fetch: spy })).toBeNull();
    expect(await epaSystemsAt({ lon: -80, lat: Number.POSITIVE_INFINITY }, { fetch: spy })).toBeNull();
    expect(calls).toEqual([]);
  });
});
