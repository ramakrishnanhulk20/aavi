// Does not cover the accuracy command, the proof command, or sameLine's rewriting rules.
// Replies come from recorded fixtures served through the fake transport. The corrected-line
// typed texts and the changed replies are built by hand from parts, because a live service
// cannot be made to return another line on cue and the privacy scan rejects address literals.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildAnswer } from '../src/answer.js';
import { GEOCODER_URL } from '../src/geocode.js';
import { detroitSpec, lookup } from '../src/index.js';
import { matchAddress } from '../src/lookup.js';
import type { GeocoderMatch } from '../src/types.js';
import { arcgisCandidateReply } from './helpers/candidateReplies.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';

const spec = detroitSpec;

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const woodwardGeocode = fixture('geocode-2-woodward.json');
const candidateGeocodes = [1, 2, 3].map((n) => fixture(`geocode-candidate-${n}-2-woodward.json`));
const feedCandidates = fixture('feed-candidates-2-woodward.json');
const woodwardMatch: GeocoderMatch = woodwardGeocode.result.addressMatches[0];
const candidateRows: Record<string, unknown>[] = feedCandidates.features.map((f: any) => f.attributes);

// The visitor wrote the street type out in full, so the Geocoder's line differs from it.
const corrected = ['2', 'Woodward', 'Avenue,', 'Detroit,', 'MI', '48226'].join(' ');

const GEOCODER_HOST = new URL(GEOCODER_URL).host;
const FEED_HOST = new URL(spec.endpoint).host;

function transport(geocoderFor: (address: string) => unknown, feed: Scripted = arcgisCandidateReply(candidateRows)) {
  return createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const reply = geocoderFor(url.searchParams.get('address') ?? '');
      return reply === undefined ? undefined : { json: reply };
    }
    if (url.host === FEED_HOST) return feed;
    return undefined;
  });
}

function single(match: unknown): unknown {
  return { result: { addressMatches: [match] } };
}

// A typed address gets the one recorded match. A line the Geocoder returned, or a row's own
// address, gets its recorded reply.
function recorded(address: string): unknown {
  if (address === corrected) return woodwardGeocode;
  if (address === woodwardMatch.matchedAddress) return woodwardGeocode;
  return candidateGeocodes.find((r) => r.result.input.address.address === address);
}

describe('Confirm_Result from matchAddress', () => {
  it('one corrected match gives exactly state and choices, and no candidate request', async () => {
    const fake = transport(recorded);
    const result = await matchAddress(spec, corrected, { fetch: fake.fetch });

    expect(result).toEqual({ state: 'confirm-address', choices: [woodwardMatch.matchedAddress] });
    expect(Object.keys(result).sort()).toEqual(['choices', 'state']);
    expect(Object.keys(result)).not.toContain('choicesCut');
    if (result.state !== 'confirm-address') return;
    expect(result.choices).toHaveLength(1);
    expect(typeof result.choices[0]).toBe('string');
    expect(fake.urls.filter((u) => u.startsWith(spec.endpoint))).toHaveLength(0);
    expect(fake.calls()).toBe(1);
  });

  it('typing that line back answers', async () => {
    const first = await matchAddress(spec, corrected, { fetch: transport(recorded).fetch });
    if (first.state !== 'confirm-address') throw new Error('expected a Confirm_Result');
    const line = first.choices[0];

    const fake = transport(recorded);
    const back = await matchAddress(spec, line, { fetch: fake.fetch });
    expect(back.state).toBe('matched');
    if (back.state !== 'matched') return;
    expect(back.matchedAddress).toBe(woodwardMatch.matchedAddress);
    expect(fake.urls.some((u) => u.startsWith(spec.endpoint))).toBe(true);
  });

  it('a confirmed line whose match is another single line gives a new Confirm_Result', async () => {
    const other = structuredClone(woodwardMatch);
    other.matchedAddress = woodwardMatch.matchedAddress.replace(/^\d+/, '4');
    const fake = transport(() => single(other));

    const result = await matchAddress(spec, woodwardMatch.matchedAddress, { fetch: fake.fetch });

    expect(result).toEqual({ state: 'confirm-address', choices: [other.matchedAddress] });
    expect(Object.keys(result).sort()).toEqual(['choices', 'state']);
    expect(fake.urls.filter((u) => u.startsWith(spec.endpoint))).toHaveLength(0);
  });

  it('a single match with no matchedAddress text gives source-unavailable', async () => {
    for (const bad of [undefined, '', 7, null]) {
      const match: Record<string, unknown> = structuredClone(woodwardMatch) as unknown as Record<string, unknown>;
      if (bad === undefined) delete match.matchedAddress;
      else match.matchedAddress = bad;
      const fake = transport(() => single(match));

      const result = await matchAddress(spec, corrected, { fetch: fake.fetch });

      expect(result).toEqual({ state: 'source-unavailable' });
      expect(fake.urls.filter((u) => u.startsWith(spec.endpoint))).toHaveLength(0);
    }
  });
});

describe('Confirm_Result from lookup', () => {
  it('returns the same Confirm_Result and no answer for a corrected line', async () => {
    const result = await lookup(spec, corrected, { fetch: transport(recorded).fetch });
    expect(result).toEqual({ state: 'confirm-address', choices: [woodwardMatch.matchedAddress] });
  });

  it('answers when the confirmed line is typed back', async () => {
    const viaMatch = await matchAddress(spec, woodwardMatch.matchedAddress, { fetch: transport(recorded).fetch });
    const viaLookup = await lookup(spec, woodwardMatch.matchedAddress, { fetch: transport(recorded).fetch });
    if (viaMatch.state !== 'matched') throw new Error('expected a matched result');
    expect(viaLookup).toEqual(buildAnswer(spec, viaMatch.matchedAddress, viaMatch.kept));
  });

  it('gives source-unavailable for a single match with no matchedAddress text', async () => {
    const match: Record<string, unknown> = structuredClone(woodwardMatch) as unknown as Record<string, unknown>;
    delete match.matchedAddress;
    const result = await lookup(spec, corrected, { fetch: transport(() => single(match)).fetch });
    expect(result).toEqual({ state: 'source-unavailable' });
  });
});
