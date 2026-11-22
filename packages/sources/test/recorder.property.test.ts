// Does not cover the live services, the real Geocoder wording or any city other than Denver and New York State.
// Does not cover transport failures or file contents other than the reduced nys layer.json. recorder.test.ts covers the happy path.
import fc from 'fast-check';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addressCheck, recordFixtures } from '../scripts/record-fixtures.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// Number and street are joined at run time, so this file holds no address-shaped text.
const at = (number: string, street: string): string => [number, street].join(' ');
const GOOD = [at('10', 'W 14TH AVE PKWY'), at('10', '14TH AVE PKWY'), at('10', 'w 14th ave pkwy'), at('10', 'S 14TH-ST')];
const NYS_GOOD = [at('65', 'NIAGARA SQ'), at('65', 'NIAGARA SQUARE'), at('65', 'n niagara sq'), at('65', 'niagara sq')];
const NYS_BAD = [at('650', 'NIAGARA SQ'), at('6', 'NIAGARA SQ'), at('65', 'NIAGARAS SQ'), at('65', 'NW NIAGARA SQ'), at('65', 'MAIN ST'), at('75', 'NIAGARA SQ'), ''];
// Each one is a different way to miss the building: number, street word, direction or word edge.
const BAD = [
  at('110', 'W 14TH AVE'),
  at('1', '10 W 14TH AVE'),
  at('10', 'W 14THS AVE'),
  at('10', 'W 140TH AVE'),
  at('10', 'NW 14TH AVE'),
  at('10', 'WALNUT ST'),
  '',
];

const NYS_VIEW_KEPT = { id: 'j63k-4n92', name: 'Lead Service Line Inventory', rowsUpdatedAt: 1_700_000_000 };
const NYS_VIEW = { ...NYS_VIEW_KEPT, columns: [{ cachedContents: { top: [{ item: 'column sample text' }] } }] };

type City = 'denver' | 'nys';

interface Plan {
  city: City;
  allGood: boolean;
  initialGood: boolean;
  rows: { addressGood: boolean; matchesGood: boolean[] }[];
}

const plan: fc.Arbitrary<Plan> = fc.record({
  city: fc.constantFrom<City>('denver', 'nys'),
  allGood: fc.boolean(),
  initialGood: fc.boolean(),
  rows: fc.array(
    fc.record({
      addressGood: fc.boolean(),
      matchesGood: fc.array(fc.boolean(), { maxLength: 2 }),
    }),
    { minLength: 1, maxLength: 4 },
  ),
});

const choices = fc.record({
  initial: fc.nat(),
  rowAddress: fc.array(fc.nat(), { minLength: 4, maxLength: 4 }),
  match: fc.array(fc.nat(), { minLength: 8, maxLength: 8 }),
});

function matchBody(address: string, city: City): unknown {
  if (city === 'nys') {
    return {
      tigerLine: { side: 'R', tigerLineId: '1' },
      coordinates: { x: -78.87, y: 42.89 },
      addressComponents: {
        zip: '14202',
        streetName: 'NIAGARA',
        preType: '',
        city: 'BUFFALO',
        preDirection: '',
        suffixDirection: '',
        fromAddress: '1',
        state: 'NY',
        suffixType: 'SQ',
        toAddress: '99',
        suffixQualifier: '',
        preQualifier: '',
      },
      matchedAddress: address,
    };
  }
  return {
    tigerLine: { side: 'R', tigerLineId: '1' },
    coordinates: { x: -104.99, y: 39.74 },
    addressComponents: {
      zip: '80204',
      streetName: '14TH',
      preType: '',
      city: 'DENVER',
      preDirection: 'W',
      suffixDirection: '',
      fromAddress: '1',
      state: 'CO',
      suffixType: 'AVE',
      toAddress: '99',
      suffixQualifier: '',
      preQualifier: '',
    },
    matchedAddress: address,
  };
}

const geocoderReply = (addresses: string[], city: City): Scripted => ({
  json: { result: { addressMatches: addresses.map((a) => matchBody(a, city)) } },
});

function script(p: Plan, c: { initial: number; rowAddress: number[]; match: number[] }) {
  const good = (flag: boolean): boolean => p.allGood || flag;
  const list = (flag: boolean, n: number): string => {
    const options = p.city === 'nys' ? (flag ? NYS_GOOD : NYS_BAD) : flag ? GOOD : BAD;
    return options[n % options.length] as string;
  };
  const rowAddresses = p.rows.map((row, i) => list(good(row.addressGood), c.rowAddress[i] as number));
  const matchLists = p.rows.map((row, i) =>
    row.matchesGood.map((flag, j) => list(good(flag), c.match[(i * 2 + j) % 8] as number)),
  );
  let geocoderCalls = 0;
  return createFakeFetch((url) => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      const call = geocoderCalls++;
      if (call === 0) return geocoderReply([list(good(p.initialGood), c.initial)], p.city);
      return geocoderReply(matchLists[call - 1] ?? [], p.city);
    }
    if (p.city === 'nys') {
      if (url.pathname.startsWith('/api/views/')) return { json: NYS_VIEW };
      if (url.searchParams.has('$group')) return { json: [{ sl_category: 'Unknown', n: '3' }] };
      if (url.searchParams.get('$select') === 'count(*) as n') return { json: [{ n: '3' }] };
      return {
        json: rowAddresses.map((address) => ({ street_address: address, zip_code: '14202' })),
      };
    }
    if (url.searchParams.has('groupByFieldsForStatistics')) {
      return { json: { features: [{ attributes: { lsli_final_lead_cat: 'Unknown', n: 3 } }] } };
    }
    if (url.searchParams.has('returnCountOnly')) return { json: { count: 3 } };
    return {
      json: {
        features: rowAddresses.map((address) => ({
          attributes: { prem_full_addr: address, PREM_CITY: 'DENVER', Published_Date: 1_700_000_000_000 },
        })),
      },
    };
  });
}

function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true }).map(String);
}

describe('addressCheck spacing', () => {
  it('accepts runs of plain spaces for St. Louis', () => {
    expect(addressCheck('stlouis')('1200  MARKET ST')).toBe(true);
    expect(addressCheck('stlouis')('1200 MARKET ST')).toBe(true);
  });

  it.each([at('1200', 'MARKETPLACE'), at('12000', 'MARKET ST'), '1200\tMARKET ST', at('1200', ' N  MAIN ST')])('rejects %j', (text) => {
    expect(addressCheck('stlouis')(text)).toBe(false);
  });
});

describe('recorder abort', () => {
  // Feature: arcgis-cities, Property 15: The recorder writes only public-building addresses
  // **Validates: Requirements 9.4, 9.8, 15.6, 15.7**
  it('writes files only when every address passes the building check, and never a manifest otherwise', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'aavi-recorder-'));
    let run = 0;
    try {
      await fc.assert(
        fc.asyncProperty(plan, choices, async (p, c) => {
          const out = join(parent, `run-${run++}`);
          const fake = script(p, c);
          const everyGood = p.allGood || (p.initialGood && p.rows.every((r) => r.addressGood && r.matchesGood.every(Boolean)));
          const result = await recordFixtures(p.city, fake.fetch, out, () => new Date('2025-01-02T00:00:00Z'));
          const written = filesUnder(out);
          if (everyGood) {
            expect(result.ok).toBe(true);
            expect(written).toContain('manifest.json');
            expect(written).toContain('geocode.json');
            if (p.city === 'nys') {
              expect(JSON.parse(readFileSync(join(out, 'layer.json'), 'utf8'))).toEqual(NYS_VIEW_KEPT);
            }
          } else {
            expect(result.ok).toBe(false);
            expect(written).toEqual([]);
            expect(existsSync(join(out, 'manifest.json'))).toBe(false);
          }
        }),
        { numRuns: RUNS_HEAVY },
      );
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
    expect(existsSync(parent)).toBe(false);
    // 1000 runs each write and delete a temp folder, which takes about 5 seconds on Windows.
  }, 120_000);
});
