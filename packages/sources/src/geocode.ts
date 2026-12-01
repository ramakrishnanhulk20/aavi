import { guardedJson, type FailReason } from './net.js';
import type { Deps, GeoCodes, GeocoderMatch, Point } from './types.js';

export const GEOCODER_URL = 'https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress';
export const GEOCODER_BENCHMARK = 'Public_AR_Current';
export const GEOCODER_VINTAGE = 'Current_Current';
export const GEOCODER_FORMAT = 'json';
// Only the layers readGeo uses. Without this the reply carries many more layers
// (legislative districts, census blocks) that add bytes and can look like addresses to the privacy scan.
export const GEOCODER_LAYERS = 'States,Counties,Incorporated Places';

export type GeocodeOutcome =
  | { ok: true; matches: GeocoderMatch[] }
  | { ok: false; reason: FailReason | 'bad-shape' };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function onlyEntry(layer: unknown): Record<string, unknown> | null {
  if (!Array.isArray(layer) || layer.length !== 1) return null;
  const entry: unknown = layer[0];
  return isObject(entry) ? entry : null;
}

function digits(value: unknown, length: number): string | null {
  return typeof value === 'string' && value.length === length && /^[0-9]+$/.test(value) ? value : null;
}

// Any doubt about state or county gives null, so the engine cannot pick a city source by guess (C42).
function readGeo(geographies: unknown): GeoCodes | null {
  if (!isObject(geographies)) return null;
  const state = onlyEntry(geographies['States']);
  const county = onlyEntry(geographies['Counties']);
  if (state === null || county === null) return null;
  const stateFips = digits(state.STATE, 2);
  const countyGeoid = digits(county.GEOID, 5);
  if (stateFips === null || countyGeoid === null) return null;

  let placeGeoid: string | null = null;
  const places = geographies['Incorporated Places'];
  if (Array.isArray(places) && places.length > 0) {
    const first: unknown = places[0];
    if (!isObject(first)) return null;
    if (first.GEOID !== undefined && first.GEOID !== null) {
      placeGeoid = digits(first.GEOID, 7);
      if (placeGeoid === null) return null;
    }
  }
  return { stateFips, countyGeoid, placeGeoid };
}

function readPoint(coordinates: unknown): Point | null {
  if (!isObject(coordinates)) return null;
  const { x, y } = coordinates;
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { lon: x, lat: y };
}

// The typed text goes in only as a URLSearchParams value, so it is always encoded
// and can never add a parameter or change the host (C20, C40).
export async function geocode(address: string, deps: Deps = {}): Promise<GeocodeOutcome> {
  const query = new URLSearchParams({
    address,
    benchmark: GEOCODER_BENCHMARK,
    vintage: GEOCODER_VINTAGE,
    format: GEOCODER_FORMAT,
    layers: GEOCODER_LAYERS,
  });
  const reply = await guardedJson(`${GEOCODER_URL}?${query.toString()}`, deps);
  if (!reply.ok) return { ok: false, reason: reply.reason };

  // Any shape we do not recognise is a failure, never an empty match list.
  if (!isObject(reply.value) || !isObject(reply.value.result)) return { ok: false, reason: 'bad-shape' };
  const raw = reply.value.result.addressMatches;
  if (!Array.isArray(raw)) return { ok: false, reason: 'bad-shape' };

  const matches: GeocoderMatch[] = [];
  for (const item of raw as unknown[]) {
    if (!isObject(item)) return { ok: false, reason: 'bad-shape' };
    if (typeof item.matchedAddress !== 'string') return { ok: false, reason: 'bad-shape' };
    if (!isObject(item.addressComponents)) return { ok: false, reason: 'bad-shape' };
    matches.push({
      matchedAddress: item.matchedAddress,
      addressComponents: item.addressComponents,
      geo: readGeo(item.geographies),
      point: readPoint(item.coordinates),
    });
  }
  return { ok: true, matches };
}
