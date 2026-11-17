import { guardedJson, type FailReason } from './net.js';
import type { Deps, GeocoderMatch } from './types.js';

export const GEOCODER_URL = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';

export type GeocodeOutcome =
  | { ok: true; matches: GeocoderMatch[] }
  | { ok: false; reason: FailReason | 'bad-shape' };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The typed text goes in only as a URLSearchParams value, so it is always encoded
// and can never add a parameter or change the host (C20, C40).
export async function geocode(address: string, deps: Deps = {}): Promise<GeocodeOutcome> {
  const query = new URLSearchParams({
    address,
    benchmark: 'Public_AR_Current',
    format: 'json',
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
    matches.push({ matchedAddress: item.matchedAddress, addressComponents: item.addressComponents });
  }
  return { ok: true, matches };
}
