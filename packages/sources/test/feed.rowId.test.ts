// Does not cover bad id values (negative, fractional, empty text), the sample reads, or which rows the matcher keeps.
// The replies are built by hand with public-building values, because a live service cannot be made to drop its id column.
import { describe, expect, it } from 'vitest';
import { queryCandidates, rowIdOf } from '../src/feed.js';
import { detroitSpec, lookup } from '../src/index.js';
import { matchAddress } from '../src/lookup.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { candidateReply, missingIdReply, type Dialect } from './helpers/candidateReplies.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

const nys = specFor('nys') as SourceSpec;
const pittsburgh = specFor('pittsburgh') as SourceSpec;

// A fixed filter, so the expected request text does not depend on the filter builder.
const WHERE = '1=1';

const cases: { dialect: Dialect; spec: SourceSpec; url: string; row: Record<string, unknown>; id: string }[] = [
  {
    dialect: 'arcgis',
    spec: detroitSpec,
    url:
      `${detroitSpec.endpoint}/query?f=json&where=1=1` +
      '&outFields=PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL,OBJECTID' +
      '&returnGeometry=false&orderByFields=OBJECTID&resultRecordCount=6',
    row: { PROPERTYADDRESS: '2 WOODWARD AVE' },
    id: '1',
  },
  {
    dialect: 'socrata',
    spec: nys,
    url:
      'https://health.data.ny.gov/resource/j63k-4n92.json' +
      '?$select=:id,street_address,sl_category,current_public_side_sl,customer_sl_material,zip_code' +
      '&$where=1=1&$limit=6',
    row: { street_address: '2 WOODWARD AVE' },
    id: 'row-0000.0000~0000',
  },
  {
    dialect: 'ckan',
    spec: pittsburgh,
    url:
      'https://data.wprdc.org/api/3/action/datastore_search_sql?sql=' +
      'SELECT a."PROPERTYADDRESS", l."public_status", l."private_status", a."PROPERTYZIP", a."PROPERTYHOUSENUM", a."PROPERTYFRACTION", a."PROPERTYUNIT",' +
      ' l."_id" AS _id FROM "65855e14-549e-4992-b5be-d629afc676fa" a' +
      ' JOIN "2ddfd798-b71a-4f78-bc17-8c54c6a30511" l ON l."parcel_id" = a."PARID" WHERE 1=1 LIMIT 6',
    row: { PROPERTYADDRESS: 'FORBES AVE', PROPERTYHOUSENUM: '4400' },
    id: '1',
  },
];

describe.each(cases)('Row_Id in the $dialect dialect', ({ dialect, spec, url, row, id }) => {
  it('writes the id column into the exact candidate request text', async () => {
    const fake = createFakeFetch(() => candidateReply(dialect, [row]));
    await queryCandidates(spec, WHERE, { fetch: fake.fetch });
    expect(fake.urls).toHaveLength(1);
    expect(decodeURIComponent((fake.urls[0] as string).replaceAll('+', ' '))).toBe(url);
  });

  it('writes the id on a representative row', async () => {
    const fake = createFakeFetch(() => candidateReply(dialect, [row]));
    const outcome = await queryCandidates(spec, WHERE, { fetch: fake.fetch });
    expect(outcome.kind).toBe('rows');
    if (outcome.kind !== 'rows') return;
    expect(outcome.rows).toHaveLength(1);
    expect(rowIdOf(outcome.rows[0] as Record<string, unknown>)).toBe(id);
  });

  it('fails the candidate read when the id column is missing', async () => {
    const fake = createFakeFetch(() => missingIdReply(dialect, [row]));
    const outcome = await queryCandidates(spec, WHERE, { fetch: fake.fetch });
    expect(outcome).toEqual({ kind: 'failed', reason: 'bad-shape' });
  });
});

describe('a reply with the id column missing', () => {
  const geocoder = {
    result: {
      addressMatches: [
        {
          matchedAddress: '2 WOODWARD AVE, DETROIT, MI, 48226',
          coordinates: { x: -83.0447, y: 42.3299 },
          addressComponents: {
            fromAddress: '2',
            toAddress: '2',
            streetName: 'WOODWARD',
            suffixType: 'AVE',
            city: 'DETROIT',
            state: 'MI',
            zip: '48226',
          },
        },
      ],
    },
  };

  it('gives source-unavailable from matchAddress and lookup, never a match without an id', async () => {
    const fake = createFakeFetch((url) =>
      url.host === new URL(detroitSpec.endpoint).host
        ? missingIdReply('arcgis', [{ PROPERTYADDRESS: '2 WOODWARD AVE' }])
        : { json: geocoder },
    );
    const matched = await matchAddress(detroitSpec, '2 Woodward Ave, Detroit, MI, 48226', { fetch: fake.fetch });
    expect(matched).toEqual({ state: 'source-unavailable' });
    const answer = await lookup(detroitSpec, '2 Woodward Ave, Detroit, MI, 48226', { fetch: fake.fetch });
    expect(answer.state).toBe('source-unavailable');
    expect(fake.urls.some((u) => u.startsWith(detroitSpec.endpoint))).toBe(true);
  });
});
