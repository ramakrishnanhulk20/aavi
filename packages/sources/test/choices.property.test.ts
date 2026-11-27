// Does not cover picking a Choice, the Answer built from a match, or the class of any row.
// It checks the Choices_Result and the bare shape of every other Non_Answer. Addresses are built from parts at run time.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detroitSpec, lookup } from '../src/index.js';
import { sameLine } from '../src/address.js';
import { matchAddress } from '../src/lookup.js';
import { createFakeFetch, type FakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { choiceMatches, geocoderMatch, houseNumber, word, type GeneratedMatch } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;
const MAX_CHOICES = 10;

const typedAddress = fc.tuple(houseNumber, word).map(([n, w]) => `${n} ${w}`);
const manyMatches = choiceMatches.filter((ms) => ms.length >= 2);

function transport(reply: Scripted, feed: Scripted = { json: { features: [] } }): FakeFetch {
  return createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) return reply;
    if (url.host === FEED_HOST) return feed;
    return undefined;
  });
}

function dedupe(texts: readonly string[]): string[] {
  return [...new Set(texts)];
}

function requestsTo(urls: readonly string[], host: string): number {
  return urls.filter((u) => new URL(u).host === host).length;
}

describe('Choices_Result', () => {
  it('Property 6: two or more matches give deduplicated, capped choices and no candidate request', async () => {
    // Feature: address-match, Property 6: Two or more Geocoder matches give a deduplicated, capped Choices_Result and no candidate request, and every other Non_Answer stays a bare state
    // **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.11**
    await fc.assert(
      fc.asyncProperty(typedAddress, manyMatches, async (typed, matches) => {
        const unique = dedupe(matches.map((m) => m.matchedAddress));
        const net = transport({ json: { result: { addressMatches: matches } } });
        const result = await matchAddress(spec, typed, { fetch: net.fetch });

        expect(result.state).toBe('more-than-one-address');
        if (result.state !== 'more-than-one-address') return;
        expect(result.choices).toEqual(unique.slice(0, MAX_CHOICES));
        expect(result.choices.length).toBeLessThanOrEqual(MAX_CHOICES);
        expect(new Set(result.choices).size).toBe(result.choices.length);
        if (unique.length > MAX_CHOICES) {
          expect(result.choicesCut).toBe(true);
          expect(Object.keys(result).sort()).toEqual(['choices', 'choicesCut', 'state']);
        } else {
          expect('choicesCut' in result).toBe(false);
          expect(Object.keys(result).sort()).toEqual(['choices', 'state']);
        }

        expect(requestsTo(net.urls, GEOCODER_HOST)).toBe(1);
        expect(requestsTo(net.urls, FEED_HOST)).toBe(0);
        expect(net.urls.length).toBe(1);

        const viaLookup = transport({ json: { result: { addressMatches: matches } } });
        const looked = await lookup(spec, typed, { fetch: viaLookup.fetch });
        expect(looked).toEqual(result);
        expect(requestsTo(viaLookup.urls, FEED_HOST)).toBe(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 6: a list with an unusable matched text is a bare source-unavailable', async () => {
    // **Validates: Requirements 3.7, 3.8**
    const bad = fc.constantFrom<unknown>('', undefined, null, 7, {});
    await fc.assert(
      fc.asyncProperty(typedAddress, manyMatches, bad, fc.nat(), async (typed, matches, badText, at) => {
        const broken: unknown[] = matches.map((m) => ({ ...m }));
        const i = at % broken.length;
        broken[i] = { ...(broken[i] as GeneratedMatch), matchedAddress: badText };
        const net = transport({ json: { result: { addressMatches: broken } } });
        const result = await matchAddress(spec, typed, { fetch: net.fetch });
        expect(result).toEqual({ state: 'source-unavailable' });
        expect(Object.keys(result)).toEqual(['state']);
        expect(requestsTo(net.urls, FEED_HOST)).toBe(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 6: a single match on a different line is a confirm-address with that one line and no candidate request', async () => {
    // **Validates: Requirements 22.2**
    await fc.assert(
      fc.asyncProperty(typedAddress, geocoderMatch, async (typed, m) => {
        fc.pre(!sameLine(typed, m.matchedAddress));
        const net = transport({ json: { result: { addressMatches: [m] } } });
        const result = await matchAddress(spec, typed, { fetch: net.fetch });
        expect(result).toEqual({ state: 'confirm-address', choices: [m.matchedAddress] });
        expect(Object.keys(result).sort()).toEqual(['choices', 'state']);
        expect(requestsTo(net.urls, FEED_HOST)).toBe(0);
        const looked = await lookup(spec, typed, { fetch: transport({ json: { result: { addressMatches: [m] } } }).fetch });
        expect(looked).toEqual(result);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 6: every other non-answer has the one property state', async () => {
    // **Validates: Requirements 3.7**
    type Case = { typed: unknown; reply: Scripted; feed: Scripted };
    const one: fc.Arbitrary<GeneratedMatch> = geocoderMatch;
    const cases: fc.Arbitrary<Case> = fc.oneof(
      fc.tuple(typedAddress, one).map(([typed]): Case => ({
        typed,
        reply: { json: { result: { addressMatches: [] } } },
        feed: { json: { features: [] } },
      })),
      typedAddress.map((typed): Case => ({ typed, reply: { fault: 'server-error' }, feed: { json: { features: [] } } })),
      one.map((m): Case => ({
        typed: m.matchedAddress,
        reply: { json: { result: { addressMatches: [m] } } },
        feed: { json: { features: [] } },
      })),
      one.map((m): Case => ({
        typed: m.matchedAddress,
        reply: { json: { result: { addressMatches: [m] } } },
        feed: { fault: 'server-error' },
      })),
      fc.constantFrom<unknown>(undefined, null, 12, {}, '', '   ').map((typed): Case => ({
        typed,
        reply: { json: { result: { addressMatches: [] } } },
        feed: { json: { features: [] } },
      })),
    );
    await fc.assert(
      fc.asyncProperty(cases, async (c) => {
        const net = transport(c.reply, c.feed);
        const result = await matchAddress(spec, c.typed, { fetch: net.fetch });
        expect(result.state).not.toBe('matched');
        expect(result.state).not.toBe('more-than-one-address');
        expect(Object.keys(result)).toEqual(['state']);
        expect(Object.isFrozen(result)).toBe(true);
        const looked = await lookup(spec, c.typed, { fetch: transport(c.reply, c.feed).fetch });
        expect(looked).toEqual(result);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
