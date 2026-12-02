// Covers the query string epaSystemsAt sends. It does not cover reply parsing (see
// epa.test.ts) or the live EPA server.
import { describe, expect, it } from 'vitest';
import { EPA_WATER_BOUNDARY_URL, epaSystemsAt } from '../src/epa.js';

describe('epaSystemsAt query', () => {
  it('asks the server for at most 3 rows', async () => {
    const urls: string[] = [];
    const fetchSpy = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ features: [] }), { status: 200 });
    }) as unknown as typeof fetch;

    await epaSystemsAt({ lon: -79.9959, lat: 40.4406 }, { fetch: fetchSpy });

    expect(urls).toEqual([
      `${EPA_WATER_BOUNDARY_URL}?geometry=-79.9959%2C40.4406&geometryType=esriGeometryPoint` +
        '&inSR=4326&spatialRel=intersects&outFields=PWSID%2CPWS_Name&returnGeometry=false' +
        '&resultRecordCount=3&f=json',
    ]);
    expect(new URL(urls[0] as string).searchParams.get('resultRecordCount')).toBe('3');
  });
});
