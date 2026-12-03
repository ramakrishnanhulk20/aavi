// Does not cover answers with a kept row, Feed errors or the transport limits.
// Every address here is generated at run time. No street address is stored in this file.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detroitSpec, matchAddress } from '../src/index.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, type GeneratedMatch } from './helpers/generators.js';
import { homeIsReadable, rowLineAt, lettersFor } from './helpers/homeRows.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// A home whose suffix cannot be read keeps no row, so these properties draw readable homes only.
const readableMatch = geocoderMatch.filter((m) => homeIsReadable(m.matchedAddress));

type Kind = 'other' | 'null' | 'empty' | 'zero' | 'two';

const spec = detroitSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;
const UNCONFIRMED: readonly Kind[] = ['null', 'empty', 'zero', 'two'];

// No row here is ever kept: a kept row needs the Geocoder to return the visitor's own line.
async function run(visitor: GeneratedMatch, kinds: Kind[]) {
  const typed = visitor.matchedAddress;
  const addresses = kinds.map((kind, i) => (kind === 'null' ? null : kind === 'empty' ? '' : rowLineAt(visitor.matchedAddress, i)));
  const kindByInput = new Map<string, Kind>();
  addresses.forEach((address, i) => {
    if (address) {
      kindByInput.set(`${address}, ${spec.locality.city}, ${spec.locality.state} ${visitor.addressComponents.zip}`, kinds[i]!);
    }
  });

  const fake = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const asked = url.searchParams.get('address') ?? '';
      if (asked === typed) return { json: { result: { addressMatches: [visitor] } } };
      const kind = kindByInput.get(asked);
      if (kind === undefined) return undefined;
      const other: GeneratedMatch = { ...visitor, matchedAddress: `${visitor.matchedAddress}X` };
      const matches = kind === 'other' ? [other] : kind === 'two' ? [visitor, visitor] : [];
      return { json: { result: { addressMatches: matches } } };
    }
    if (url.host === FEED_HOST) {
      const features = kinds.map((_, i) => ({
        attributes: { OBJECTID: i + 1, [spec.addressField]: addresses[i] },
      }));
      return { json: { features } };
    }
    return undefined;
  });

  return matchAddress(spec, typed, { fetch: fake.fetch });
}

describe('no row kept', () => {
  it('Property 16: no kept row gives could-not-confirm when any candidate is unconfirmed, else no-exact-match', async () => {
    // Feature: m8-fixes, Property 16: No kept row with an unconfirmed candidate gives "could not confirm," never "no match"
    // **Validates: Requirements 5.1, 5.2, 5.4**
    await fc.assert(
      fc.asyncProperty(
        readableMatch,
        fc.array(fc.constantFrom<Kind>('other', 'null', 'empty', 'zero', 'two'), { minLength: 1, maxLength: 5 }),
        async (visitor, kinds) => {
          const result = await run(visitor, kinds);
          const expected = kinds.some((k) => UNCONFIRMED.includes(k))
            ? 'could-not-confirm-unique-match'
            : 'no-exact-match';
          expect(result).toEqual({ state: expected });
          expect(Object.keys(result)).toEqual(['state']);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('only an unconfirmed row ends in could-not-confirm-unique-match', async () => {
    const visitor = (await fc.sample(readableMatch, 1))[0]!;
    expect(await run(visitor, ['zero'])).toEqual({ state: 'could-not-confirm-unique-match' });
  });

  it('only a row that geocodes elsewhere ends in no-exact-match', async () => {
    const visitor = (await fc.sample(readableMatch, 1))[0]!;
    expect(await run(visitor, ['other'])).toEqual({ state: 'no-exact-match' });
  });
});
