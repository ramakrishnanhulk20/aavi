// Does not cover how the reader parses each form on its own (address.readSuffix.property.test.ts does), the town,
// ZIP and unit checks, the other row verdicts, the dialect filters, or the real network. The Geocoder is a local
// stand-in that always confirms the visitor's address, so only the local suffix comparison can drop a row.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { splitMatched } from '../src/address.js';
import { confirmCandidates } from '../src/confirm.js';
import type { FeedRow } from '../src/feed.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const spec: SourceSpec = {
  key: 'example',
  name: 'Example',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
  fieldsHash: '0'.repeat(64),
  publisherPage: 'https://example.org/',
  dialect: 'arcgis',
  endpoint: 'https://example.org/FeatureServer/0',
  locality: { city: 'Detroit', state: 'MI', stateFips: '26', placeGeoids: ['2622000'] },
  addressField: 'STREET',
  houseNumberField: 'HOUSE',
  fractionField: 'FRAC',
  addressPattern: 'split',
  cityField: 'TOWN',
  zipField: 'ZIPCODE',
  asOf: { kind: 'none' },
};

// The Geocoder confirms the visitor's address for every row, as it would when it corrects "123 1/2" to "123".
function confirmingGeocoder(matchedAddress: string): Deps {
  const fetchStub = (async (): Promise<Response> =>
    new Response(JSON.stringify({ result: { addressMatches: [{ matchedAddress, addressComponents: {} }] } }), {
      status: 200,
    })) as typeof fetch;
  return { fetch: fetchStub };
}

// What the reader must say for a form. 'none' is no suffix, 'unreadable' is text it cannot read, any other value is
// the suffix itself. Every reading below is written by hand from the rules in Requirement 19, never taken from
// readSuffix.
type Reading = 'none' | 'unreadable' | string;

interface HomeForm {
  line: string;
  reading: Reading;
}
interface RowForm {
  house: string;
  column: string | null;
  street: string;
  reading: Reading;
}

const TAIL = ', DETROIT, MI, 48226';
// The house number and the street are joined here so no line of this file reads as one address.
const at = (number: string, street: string): string => [number, street].join(' ') + TAIL;
const homeForms: HomeForm[] = [
  { line: at('123', 'WOODWARD AVE'), reading: 'none' },
  { line: at('123A', 'WOODWARD AVE'), reading: 'A' },
  { line: `123-A WOODWARD AVE${TAIL}`, reading: 'A' },
  { line: at('123', 'A WOODWARD AVE'), reading: 'A' },
  { line: at('123 1/2', 'WOODWARD AVE'), reading: '1/2' },
  { line: at('123', 'N WOODWARD AVE'), reading: 'none' },
  { line: at('123', 'SW WOODWARD AVE'), reading: 'none' },
  { line: at('123', 'REAR ST'), reading: 'none' },
  { line: at('1500', 'K ST NW'), reading: 'K' },
  { line: at('1500', '14TH ST NW'), reading: 'none' },
  { line: at('123', '2ND ST'), reading: 'none' },
  { line: at('123', '2' + 'B ST'), reading: 'unreadable' },
  { line: `123 14-TH ST${TAIL}`, reading: 'unreadable' },
  { line: `414-1/2 WOODWARD AVE${TAIL}`, reading: 'unreadable' },
  { line: `123-307 WOODWARD AVE${TAIL}`, reading: 'unreadable' },
];

const rowForms: RowForm[] = [
  { house: '123', column: null, street: 'Woodward Ave', reading: 'none' },
  { house: '123', column: '', street: 'Woodward Ave', reading: 'none' },
  { house: '123', column: '  ', street: 'Woodward Ave', reading: 'none' },
  { house: '123', column: 'A', street: 'Woodward Ave', reading: 'A' },
  { house: '123', column: ' a ', street: 'Woodward Ave', reading: 'A' },
  { house: '123', column: 'AB', street: 'Woodward Ave', reading: 'AB' },
  { house: '123A', column: null, street: 'Woodward Ave', reading: 'A' },
  { house: '123-A', column: null, street: 'Woodward Ave', reading: 'A' },
  { house: '123', column: null, street: ['1/2', 'Woodward Ave'].join(' '), reading: '1/2' },
  { house: '123', column: null, street: 'N Woodward Ave', reading: 'none' },
  { house: '123', column: null, street: 'REAR St', reading: 'none' },
  { house: '1500', column: null, street: 'K St NW', reading: 'K' },
  { house: '1500', column: null, street: '14TH St NW', reading: 'none' },
  { house: '123', column: null, street: '2ND St', reading: 'none' },
  { house: '123', column: 'E', street: 'Woodward Ave', reading: 'unreadable' },
  { house: '123', column: 'N', street: 'Woodward Ave', reading: 'unreadable' },
  { house: '123', column: 'REAR', street: 'Woodward Ave', reading: 'unreadable' },
  { house: '123', column: '-307', street: 'Woodward Ave', reading: 'unreadable' },
  { house: '123', column: 'A-B', street: 'Woodward Ave', reading: 'unreadable' },
  { house: '123', column: '\u00bd', street: 'Woodward Ave', reading: 'unreadable' },
  { house: '123', column: '1/2A', street: 'Woodward Ave', reading: 'unreadable' },
  { house: '123', column: null, street: ['2B', 'St'].join(' '), reading: 'unreadable' },
  { house: '123', column: null, street: '14-TH St', reading: 'unreadable' },
  { house: '414-1/2', column: null, street: 'Woodward Ave', reading: 'unreadable' },
  { house: '123-307', column: null, street: 'Woodward Ave', reading: 'unreadable' },
];

function toFeedRow(form: RowForm): FeedRow {
  return { HOUSE: form.house, STREET: form.street, TOWN: 'Detroit', ZIPCODE: '48226', FRAC: form.column } as FeedRow;
}

async function keptRows(home: HomeForm, rows: readonly RowForm[]): Promise<FeedRow[]> {
  const key = splitMatched({
    matchedAddress: home.line,
    addressComponents: { streetName: 'WOODWARD', zip: '48226', city: 'DETROIT' },
  } as Parameters<typeof splitMatched>[0]);
  expect(key).not.toBeNull();
  if (key === null) return [];
  const result = await confirmCandidates(spec, key, home.line, rows.map(toFeedRow), confirmingGeocoder(home.line));
  expect(result).not.toBe('failed');
  return result === 'failed' ? [] : result.kept;
}

const isUnreadable = (r: Reading): boolean => r === 'unreadable';

describe('a kept row has the matched address suffix', () => {
  // Feature: m8-fixes-2, Property 7: A kept row's fraction or suffix always matches the matched address's
  // **Validates: Requirements 5.5, 19.2, 19.3, 19.4, 19.6, 19.11**
  it('C7: keeps exactly the rows that read the same readable suffix as the matched address, and none equal to none is dropped', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...homeForms),
        fc.array(fc.constantFrom(...rowForms), { minLength: 1, maxLength: 8 }),
        async (home, rows) => {
          const kept = await keptRows(home, rows);
          const expected = rows
            .filter((r) => !isUnreadable(r.reading) && !isUnreadable(home.reading) && r.reading === home.reading)
            .map(toFeedRow);
          expect(kept).toEqual(expected);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Feature: m8-fixes-2, Property 17: Unreadable text is never kept
  // **Validates: Requirements 19.2, 19.3, 19.4, 19.6, 19.13**
  it('C7: never keeps a row that reads unreadable, or any row against an unreadable matched address, even both unreadable', async () => {
    const unreadableHomes = homeForms.filter((h) => isUnreadable(h.reading));
    const unreadableRows = rowForms.filter((r) => isUnreadable(r.reading));
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...homeForms),
        fc.array(fc.constantFrom(...rowForms), { minLength: 1, maxLength: 8 }),
        async (home, rows) => {
          const kept = await keptRows(home, rows);
          const keptCount = kept.length;
          const readableKeepable = rows.filter(
            (r) => !isUnreadable(home.reading) && !isUnreadable(r.reading) && r.reading === home.reading,
          ).length;
          // Anything kept beyond the readable, equal pairs would be an unreadable value let through.
          expect(keptCount).toBe(readableKeepable);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
    // Both sides unreadable: every pair is dropped.
    for (const home of unreadableHomes) {
      expect(await keptRows(home, unreadableRows)).toEqual([]);
    }
  });
});
