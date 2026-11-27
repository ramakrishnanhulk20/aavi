// Does not cover the layer date read, the answer's class, or any failure state of matchAddress.
// Replies come from recorded fixtures served through the fake transport. The two-match reply
// is built by hand, because one recorded reply cannot be made to hold exactly the case needed.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildAnswer } from '../src/answer.js';
import { rowIdOf } from '../src/feed.js';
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

const typed: string = woodwardGeocode.result.input.address.address;
const woodwardMatch: GeocoderMatch = woodwardGeocode.result.addressMatches[0];

const GEOCODER_HOST = new URL(GEOCODER_URL).host;
const FEED_HOST = new URL(spec.endpoint).host;

// The recorded rows, re-sent through the candidate helper so each carries a well-formed id.
const candidateRows: Record<string, unknown>[] = feedCandidates.features.map((f: any) => f.attributes);

function transport(geocoderFor: (address: string) => unknown, feed: Scripted) {
  return createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const reply = geocoderFor(url.searchParams.get('address') ?? '');
      return reply === undefined ? undefined : { json: reply };
    }
    if (url.host === FEED_HOST) return feed;
    return undefined;
  });
}

function recordedReplies(address: string): unknown {
  if (address === typed) return woodwardGeocode;
  return candidateGeocodes.find((r) => r.result.input.address.address === address);
}

describe('matchAddress', () => {
  it('gives a Matched_Result whose kept rows carry ids', async () => {
    const fake = transport(recordedReplies, arcgisCandidateReply(candidateRows));
    const result = await matchAddress(spec, typed, { fetch: fake.fetch });
    expect(result.state).toBe('matched');
    if (result.state !== 'matched') return;
    expect(result.matchedAddress).toBe(woodwardMatch.matchedAddress);
    expect(result.kept).toHaveLength(candidateRows.length);
    for (const row of result.kept) expect(rowIdOf(row)).not.toBeNull();
    expect(new Set(result.kept.map((row) => rowIdOf(row))).size).toBe(candidateRows.length);
  });

  it('lookup delegates to it and builds the answer from the matched result', async () => {
    const feed = arcgisCandidateReply(candidateRows);
    const viaMatch = await matchAddress(spec, typed, { fetch: transport(recordedReplies, feed).fetch });
    const viaLookup = await lookup(spec, typed, { fetch: transport(recordedReplies, feed).fetch });
    if (viaMatch.state !== 'matched') throw new Error('expected a matched result');
    expect(viaLookup).toEqual(buildAnswer(spec, viaMatch.matchedAddress, viaMatch.kept));
  });
});

describe('Choices_Result', () => {
  it('a two-match reply gives the exact choices and sends no candidate request', async () => {
    const second = structuredClone(woodwardMatch);
    second.matchedAddress = woodwardMatch.matchedAddress.replace(/^\d+/, String(Number.parseInt(woodwardMatch.matchedAddress, 10) + 7));
    const reply = { result: { addressMatches: [woodwardMatch, second] } };
    const fake = transport(() => reply, arcgisCandidateReply(candidateRows));

    const result = await matchAddress(spec, typed, { fetch: fake.fetch });

    expect(result).toEqual({
      state: 'more-than-one-address',
      choices: [woodwardMatch.matchedAddress, second.matchedAddress],
    });
    expect(Object.keys(result)).not.toContain('choicesCut');
    expect(fake.urls.filter((u) => u.startsWith(spec.endpoint))).toHaveLength(0);
    expect(fake.urls).toHaveLength(1);
  });
});
