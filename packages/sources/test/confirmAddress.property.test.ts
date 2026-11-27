// Does not cover the shape of the Confirm_Result beyond its one choice, the accuracy command,
// the proof command, or sameLine's folding rules. Replies are scripted through the fake transport
// because a live Geocoder cannot be made to return another line on cue. Addresses are built from
// parts, because the privacy scan rejects address-shaped literals.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { sameLine } from '../src/address.js';
import { GEOCODER_URL } from '../src/geocode.js';
import { detroitSpec } from '../src/index.js';
import { matchAddress } from '../src/lookup.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { houseNumber, word, zipCode } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec = detroitSpec;
const GEOCODER_HOST = new URL(GEOCODER_URL).host;
const FEED_HOST = new URL(spec.endpoint).host;

interface Line {
  number: string;
  street: string;
  zip: string;
}

const line: fc.Arbitrary<Line> = fc.record({ number: houseNumber, street: word, zip: zipCode });

function matchOf(l: Line) {
  return {
    matchedAddress: `${l.number} ${l.street}, DETROIT, MI, ${l.zip}`,
    addressComponents: { streetName: l.street, zip: l.zip, city: 'DETROIT' },
  };
}

// The same line as the match, differing in case, commas and spacing only.
function foldedCopy(l: Line, upper: boolean): string {
  const text = `${l.number} ${l.street}, DETROIT  MI ${l.zip}`;
  return upper ? text : text.toLowerCase();
}

function otherNumber(l: Line): Line {
  return { ...l, number: String(Number(l.number) + 1) };
}

// Every Geocoder query gets the reply `replyFor` picks. Any feed request gets no rows and is counted.
function transport(replyFor: (asked: string) => Line) {
  const asked: string[] = [];
  const fake = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const text = url.searchParams.get('address') ?? '';
      asked.push(text);
      return { json: { result: { addressMatches: [matchOf(replyFor(text))] } } };
    }
    if (url.host === FEED_HOST) return { json: { features: [] } };
    return undefined;
  });
  const feedCalls = () => fake.urls.filter((u) => u.startsWith(spec.endpoint)).length;
  return { fake, asked, feedCalls };
}

describe('single-match branch of matchAddress', () => {
  // **Validates: Requirements 18.4, 18.7, 18.8**
  it('a false sameLine confirms the Geocoder line and sends no candidate request', async () => {
    await fc.assert(
      fc.asyncProperty(line, async (l) => {
        const typed = foldedCopy(otherNumber(l), false);
        const matched = matchOf(l).matchedAddress;
        expect(sameLine(typed, matched)).toBe(false);
        const t = transport(() => l);

        const result = await matchAddress(spec, typed, { fetch: t.fake.fetch });

        expect(result).toEqual({ state: 'confirm-address', choices: [matched] });
        expect(t.feedCalls()).toBe(0);
        expect(t.fake.calls()).toBe(1);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a true sameLine goes on to the candidate request', async () => {
    await fc.assert(
      fc.asyncProperty(line, fc.boolean(), async (l, upper) => {
        const typed = foldedCopy(l, upper);
        expect(sameLine(typed, matchOf(l).matchedAddress)).toBe(true);
        const t = transport(() => l);

        const result = await matchAddress(spec, typed, { fetch: t.fake.fetch });

        expect(result.state).not.toBe('confirm-address');
        expect(t.feedCalls()).toBeGreaterThan(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('typing the confirmed line back proceeds instead of confirming again', async () => {
    await fc.assert(
      fc.asyncProperty(line, async (l) => {
        const typed = foldedCopy(otherNumber(l), false);
        const first = await matchAddress(spec, typed, { fetch: transport(() => l).fake.fetch });
        if (first.state !== 'confirm-address') throw new Error('expected a Confirm_Result');
        const choice = first.choices[0];

        const t = transport(() => l);
        const back = await matchAddress(spec, choice, { fetch: t.fake.fetch });

        expect(back.state).not.toBe('confirm-address');
        expect(t.asked).toEqual([choice]);
        expect(t.feedCalls()).toBeGreaterThan(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('a confirmed line that geocodes to another single line gives a new Confirm_Result with that line', async () => {
    await fc.assert(
      fc.asyncProperty(line, async (l) => {
        const original = matchOf(l).matchedAddress;
        const changed = otherNumber(l);
        const t = transport(() => changed);

        const result = await matchAddress(spec, original, { fetch: t.fake.fetch });

        expect(result).toEqual({ state: 'confirm-address', choices: [matchOf(changed).matchedAddress] });
        expect(result).not.toEqual({ state: 'confirm-address', choices: [original] });
        expect(t.feedCalls()).toBe(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
