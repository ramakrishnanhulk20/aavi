// Does not cover the live Census service, the other parts of the geocoder reply (address components, bad shapes, failures),
// or the full routing and combining steps. It reads the recorded replies and edits them in memory only.
// Requirements 1.1 to 1.9, 3.6, 29.17, 31.8, 31.9.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  GEOCODER_BENCHMARK,
  GEOCODER_FORMAT,
  GEOCODER_LAYERS,
  GEOCODER_URL,
  GEOCODER_VINTAGE,
  geocode,
} from '../src/geocode.js';
import { candidatesFor } from '../src/route.js';
import { specs as registry, specFor } from '../src/specs.js';
import type { GeocoderMatch, SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

function fixture(path: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url)), 'utf8'));
}

const all = [...registry.values()];

const RECORDED: Record<string, string> = {
  akron: 'akron/geocode.json',
  dallas: 'dallas/geocode.json',
  dc: 'dc/geocode.json',
  denver: 'denver/geocode.json',
  detroit: 'geocode-2-woodward.json',
  norfolk: 'norfolk/geocode.json',
  nys: 'nys/geocode.json',
  philadelphia: 'philadelphia/geocode.json',
  pittsburgh: 'pittsburgh/geocode.json',
  stlouis: 'stlouis/geocode.json',
};

async function read(reply: unknown, typed = 'typed text'): Promise<GeocoderMatch[]> {
  const fake = createFakeFetch(() => ({ json: reply }));
  const out = await geocode(typed, { fetch: fake.fetch });
  if (!out.ok) throw new Error(`geocode failed: ${out.reason}`);
  return out.matches;
}

// Built from parts so no whole address sits in this source.
function planted(number: string, ...words: string[]): string {
  return [number, ...words].join(' ');
}

describe('recorded replies of the ten cities', () => {
  it('has a recording for every spec in the registry', () => {
    expect(Object.keys(RECORDED).sort()).toEqual([...registry.keys()].sort());
  });

  describe.each(Object.keys(RECORDED))('%s', (key) => {
    const spec = specFor(key) as SourceSpec;
    const recorded = fixture(RECORDED[key] as string);

    it('reads geo and point, and the codes equal the spec locality', async () => {
      const matches = await read(recorded);
      expect(matches.length).toBeGreaterThan(0);
      const match = matches[0] as GeocoderMatch;
      expect(match.geo).not.toBeNull();
      expect(match.point).not.toBeNull();
      expect(Number.isFinite(match.point?.lat)).toBe(true);
      expect(Number.isFinite(match.point?.lon)).toBe(true);

      const geo = match.geo!;
      expect(geo.stateFips).toBe(spec.locality.stateFips);
      if (spec.locality.placeGeoids !== undefined) {
        expect(spec.locality.placeGeoids).toContain(geo.placeGeoid);
      }
      if (spec.locality.countyGeoids !== undefined) {
        expect(spec.locality.countyGeoids).toContain(geo.countyGeoid);
      }
      if (key === 'nys') {
        expect(spec.locality.placeGeoids).toBeUndefined();
        expect(spec.locality.countyGeoids).toBeUndefined();
      }
    });

    it('lists the own spec among the candidates', async () => {
      const match = (await read(recorded))[0] as GeocoderMatch;
      expect(candidatesFor(match.geo, all).map((s) => s.key)).toContain(key);
    });

    it('returns only the plain shape, with no raw Census object', async () => {
      const match = (await read(recorded))[0] as GeocoderMatch;
      expect(Object.keys(match).sort()).toEqual(['addressComponents', 'geo', 'matchedAddress', 'point']);
      expect(Object.keys(match.geo!).sort()).toEqual(['countyGeoid', 'placeGeoid', 'stateFips']);
      expect(Object.keys(match.point!).sort()).toEqual(['lat', 'lon']);
      expect(JSON.stringify(match)).not.toContain('geographies');
      expect(JSON.stringify(match)).not.toContain('tigerLine');
    });
  });
});

describe('edited replies', () => {
  const base = fixture(RECORDED['pittsburgh'] as string);

  async function geoAfter(edit: (match: any) => void): Promise<GeocoderMatch> {
    const reply = structuredClone(base);
    edit(reply.result.addressMatches[0]);
    return (await read(reply))[0] as GeocoderMatch;
  }

  it('reads the unedited reply as a full set of codes', async () => {
    const match = await geoAfter(() => undefined);
    expect(match.geo?.placeGeoid).not.toBeNull();
  });

  it.each(['States', 'Counties'])('gives geo null when %s is missing', async (layer) => {
    const match = await geoAfter((m) => delete m.geographies[layer]);
    expect(match.geo).toBeNull();
  });

  it.each(['States', 'Counties'])('gives geo null when %s is empty', async (layer) => {
    const match = await geoAfter((m) => (m.geographies[layer] = []));
    expect(match.geo).toBeNull();
  });

  it.each(['States', 'Counties'])('gives geo null when %s has two entries', async (layer) => {
    const match = await geoAfter((m) => (m.geographies[layer] = [m.geographies[layer][0], m.geographies[layer][0]]));
    expect(match.geo).toBeNull();
  });

  it('gives geo null when there is no geographies object at all', async () => {
    const match = await geoAfter((m) => delete m.geographies);
    expect(match.geo).toBeNull();
  });

  it.each([
    ['state', (m: any) => (m.geographies.States[0].STATE = '4')],
    ['state of three digits', (m: any) => (m.geographies.States[0].STATE = '421')],
    ['state with a letter', (m: any) => (m.geographies.States[0].STATE = '4a')],
    ['county', (m: any) => (m.geographies.Counties[0].GEOID = '4200')],
    ['county as a number', (m: any) => (m.geographies.Counties[0].GEOID = 42003)],
    ['place', (m: any) => (m.geographies['Incorporated Places'][0].GEOID = '42000')],
  ])('gives geo null for a %s code of the wrong form', async (_name, edit) => {
    const match = await geoAfter(edit);
    expect(match.geo).toBeNull();
  });

  it('gives placeGeoid null for an empty Incorporated Places, and keeps state and county', async () => {
    const match = await geoAfter((m) => (m.geographies['Incorporated Places'] = []));
    expect(match.geo).not.toBeNull();
    expect(match.geo?.placeGeoid).toBeNull();
    expect(match.geo?.stateFips).toBe('42');
  });

  it('gives placeGeoid null when Incorporated Places is absent', async () => {
    const match = await geoAfter((m) => delete m.geographies['Incorporated Places']);
    expect(match.geo?.placeGeoid).toBeNull();
  });

  it('claims no place-based source from a null place code', async () => {
    const reply = structuredClone(fixture(RECORDED['detroit'] as string));
    reply.result.addressMatches[0].geographies['Incorporated Places'] = [];
    const match = (await read(reply))[0] as GeocoderMatch;
    expect(candidatesFor(match.geo, all).map((s) => s.key)).not.toContain('detroit');
  });

  // JSON has no way to write NaN or Infinity, so these arrive as strings, nulls or missing values.
  it.each([
    ['x as text', (m: any) => (m.coordinates.x = 'NaN')],
    ['y as text', (m: any) => (m.coordinates.y = '40.4')],
    ['x null', (m: any) => (m.coordinates.x = null)],
    ['y missing', (m: any) => delete m.coordinates.y],
    ['no coordinates', (m: any) => delete m.coordinates],
  ])('gives point null for %s', async (_name, edit) => {
    const match = await geoAfter(edit);
    expect(match.point).toBeNull();
    expect(match.geo).not.toBeNull();
  });

  it.each([
    ['x', 1e999],
    ['y', -1e999],
  ])('gives point null for a non-finite %s', async (axis, value) => {
    // 1e999 is Infinity in JavaScript. The reply is built as text, then parsed, as the real fetch would give it.
    const text = JSON.stringify(base).replace(
      /"coordinates":\{"x":[^,]+,"y":[^}]+\}/,
      axis === 'x' ? `"coordinates":{"x":${value > 0 ? '1e999' : '-1e999'},"y":40.4}` : `"coordinates":{"x":-80.0,"y":-1e999}`,
    );
    const fake = createFakeFetch(() => ({ body: text }));
    const out = await geocode('typed text', { fetch: fake.fetch });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.matches[0]?.point).toBeNull();
      expect(out.matches[0]?.geo).not.toBeNull();
    }
  });
});

describe('the request', () => {
  it('sends the visitor text only as the address value, and the rest as constants', async () => {
    const hostile = `${planted('12', 'Test', 'St')}&layers=Census Blocks&benchmark=x#frag`;
    const fake = createFakeFetch(() => ({ json: fixture(RECORDED['nys'] as string) }));
    await geocode(hostile, { fetch: fake.fetch });

    expect(fake.urls).toHaveLength(1);
    const url = new URL(fake.urls[0] as string);
    expect(`${url.origin}${url.pathname}`).toBe(GEOCODER_URL);
    expect([...url.searchParams.keys()].sort()).toEqual(['address', 'benchmark', 'format', 'layers', 'vintage']);
    expect(url.searchParams.get('address')).toBe(hostile);
    expect(url.searchParams.get('benchmark')).toBe(GEOCODER_BENCHMARK);
    expect(url.searchParams.get('vintage')).toBe(GEOCODER_VINTAGE);
    expect(url.searchParams.get('format')).toBe(GEOCODER_FORMAT);
    expect(url.searchParams.get('layers')).toBe(GEOCODER_LAYERS);
    expect(url.hash).toBe('');
  });

  it('asks for the three geography layers and nothing else', () => {
    expect(GEOCODER_LAYERS.split(',')).toEqual(['States', 'Counties', 'Incorporated Places']);
  });
});
