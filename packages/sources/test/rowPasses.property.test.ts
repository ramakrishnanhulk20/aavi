// Does not cover checkTown, checkZip, rowQuery or runPool on their own, the Geocoder reply shapes, or the real network.
// The Geocoder is a local stand-in that gives one fixed answer, so every combination of checks and outcome is reached.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HomeKey } from '../src/address.js';
import { GeocoderFailed, rowPasses, toConfirmResult, type RowVerdict } from '../src/confirm.js';
import type { FeedRow } from '../src/feed.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { frozenConfirmCandidates } from './helpers/frozenConfirm.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const baseSpec: SourceSpec = {
  key: 'example',
  name: 'Example',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
  fieldsHash: '0'.repeat(64),
  publisherPage: 'https://example.org/',
  dialect: 'arcgis',
  endpoint: 'https://example.org/FeatureServer/0',
  locality: { city: 'Detroit', state: 'MI', stateFips: '26', placeGeoids: ['2622000'] },
  addressField: 'ADDR',
  addressPattern: 'prefix',
  asOf: { kind: 'none' },
};

const TARGET = ['2', 'WOODWARD', 'AVE,', 'DETROIT,', 'MI,', '48226'].join(' ');
const OTHER = ['4', 'WOODWARD', 'AVE,', 'DETROIT,', 'MI,', '48226'].join(' ');
const HOME: HomeKey = { houseNumber: '2', suffix: null, streetPart: 'WOODWARD', zip: '48226', town: 'DETROIT' };

type Reply = 'fail' | 'none' | 'same' | 'other' | 'two';
type Value = 'same' | 'differs' | 'blank' | 'missing';

const replies: Reply[] = ['fail', 'none', 'same', 'other', 'two'];
const values: Value[] = ['same', 'differs', 'blank', 'missing'];

function geocoderFor(reply: Reply): Deps {
  const fetchStub = (async (): Promise<Response> => {
    if (reply === 'fail') return new Response('{}', { status: 500 });
    const found: Record<Exclude<Reply, 'fail'>, string[]> = {
      none: [],
      same: [TARGET],
      other: [OTHER],
      two: [TARGET, OTHER],
    };
    const matches = found[reply].map((matchedAddress) => ({ matchedAddress, addressComponents: {} }));
    return new Response(JSON.stringify({ result: { addressMatches: matches } }), { status: 200 });
  }) as typeof fetch;
  return { fetch: fetchStub };
}

function valueFor(kind: Value, same: string, differs: string): unknown {
  if (kind === 'same') return same;
  if (kind === 'differs') return differs;
  if (kind === 'blank') return '  ';
  return null;
}

describe('rowPasses', () => {
  // **Validates: Requirements 6.1**
  it('Property 8: gives the per-row decision of the 0.7.0 confirmCandidates', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(...values),
        fc.constantFrom(...values),
        fc.boolean(),
        fc.constantFrom(...replies),
        async (declareTown, declareZip, town, zip, usableAddress, reply) => {
          const spec: SourceSpec = {
            ...baseSpec,
            ...(declareTown ? { cityField: 'TOWN' } : {}),
            ...(declareZip ? { zipField: 'ZIPCODE' } : {}),
          };
          const row = {
            ADDR: usableAddress ? '2 Woodward Ave' : '',
            TOWN: valueFor(town, 'Detroit', 'Dearborn'),
            ZIPCODE: valueFor(zip, '48226', '48201'),
          } as FeedRow;

          const frozen = await frozenConfirmCandidates(spec, HOME, TARGET, [row], geocoderFor(reply));
          let now: 'keep' | 'unconfirmed' | 'drop' | 'failed';
          try {
            now = toConfirmResult(await rowPasses(spec, row, HOME, TARGET, geocoderFor(reply)));
          } catch (error) {
            if (!(error instanceof GeocoderFailed)) throw error;
            now = 'failed';
          }

          let expected: 'keep' | 'unconfirmed' | 'drop' | 'failed';
          if (frozen === 'failed') expected = 'failed';
          else if (frozen.kept.length === 1) expected = 'keep';
          else if (frozen.unconfirmed.length === 1) expected = 'unconfirmed';
          else expected = 'drop';
          expect(now).toBe(expected);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // **Validates: Requirements 6.1, 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 24.7, 24.8, 24.9, 24.10**
  it('Property 13: names the one verdict word that applies and maps down to the 0.7.0 decision', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(...values),
        fc.constantFrom(...values),
        fc.boolean(),
        fc.constantFrom(...replies),
        async (declareTown, declareZip, town, zip, usableAddress, reply) => {
          const spec: SourceSpec = {
            ...baseSpec,
            ...(declareTown ? { cityField: 'TOWN' } : {}),
            ...(declareZip ? { zipField: 'ZIPCODE' } : {}),
          };
          const row = {
            ADDR: usableAddress ? '2 Woodward Ave' : '',
            TOWN: valueFor(town, 'Detroit', 'Dearborn'),
            ZIPCODE: valueFor(zip, '48226', '48201'),
          } as FeedRow;

          const townDiffers = declareTown && town === 'differs';
          const zipDiffers = declareZip && zip === 'differs';
          const townUnusable = declareTown && (town === 'blank' || town === 'missing');
          const zipUnusable = declareZip && (zip === 'blank' || zip === 'missing');

          let expected: RowVerdict | 'failed';
          if (townDiffers) expected = 'drop-town-differs';
          else if (zipDiffers) expected = 'drop-zip-differs';
          else if (townUnusable) expected = 'unconfirmed-town-unusable';
          else if (zipUnusable) expected = 'unconfirmed-zip-unusable';
          else if (!usableAddress) expected = 'unconfirmed-address-unusable';
          else if (reply === 'fail') expected = 'failed';
          else if (reply === 'none' || reply === 'two') expected = 'unconfirmed-geocoder-matches-not-one';
          else if (reply === 'other') expected = 'drop-geocodes-elsewhere';
          else expected = 'keep';

          let word: RowVerdict | 'failed';
          try {
            word = await rowPasses(spec, row, HOME, TARGET, geocoderFor(reply));
          } catch (error) {
            if (!(error instanceof GeocoderFailed)) throw error;
            word = 'failed';
          }
          expect(word).toBe(expected);

          const frozen = await frozenConfirmCandidates(spec, HOME, TARGET, [row], geocoderFor(reply));
          if (word === 'failed') {
            expect(frozen).toBe('failed');
          } else {
            expect(frozen).not.toBe('failed');
            if (frozen === 'failed') return;
            const decision = toConfirmResult(word);
            expect(frozen.kept.length).toBe(decision === 'keep' ? 1 : 0);
            expect(frozen.unconfirmed.length).toBe(decision === 'unconfirmed' ? 1 : 0);
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
