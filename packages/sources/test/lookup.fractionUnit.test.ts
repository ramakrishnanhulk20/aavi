// Does not cover the shipped Pittsburgh file, a CKAN server, or the class of the answer. It uses
// one synthetic split-pattern Spec and a scripted Geocoder that tells "414" from "414 1/2".
import { describe, expect, it } from 'vitest';
import { matchAtGeocoded } from '../src/lookup.js';
import type { GeocoderMatch, SourceSpec } from '../src/types.js';
import { arcgisCandidateReply } from './helpers/candidateReplies.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

const spec: SourceSpec = {
  key: 'testville',
  name: 'Testville parcels',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, PA 15000' },
  publisherPage: 'https://data.example.org/parcels',
  dialect: 'arcgis',
  endpoint: 'https://gis.example.org/arcgis/rest/services/Parcels/FeatureServer/0',
  locality: { city: 'Testville', state: 'PA', stateFips: '42', placeGeoids: ['4260000'] },
  addressField: 'STREET',
  houseNumberField: 'HOUSE',
  fractionField: 'FRAC',
  unitField: 'UNIT',
  addressPattern: 'split',
  cityField: 'TOWN',
  zipField: 'ZIPCODE',
  asOf: { kind: 'layer-edit' },
  fieldsHash: '0'.repeat(64),
  utilitySide: { official: { field: 'PUB', classMap: { LEAD: 'lead', COPPER: 'non-lead' } } },
} as SourceSpec;

const TARGET = '414 GRANT ST, TESTVILLE, PA, 15000';
const HALF = ['414', ['1', '2'].join('/'), 'GRANT ST, TESTVILLE, PA, 15000'].join(' ');

const visitor: GeocoderMatch = {
  matchedAddress: TARGET,
  addressComponents: { streetName: 'GRANT', zip: '15000', city: 'TESTVILLE' },
} as GeocoderMatch;

const parcel = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  HOUSE: '414',
  STREET: 'GRANT ST',
  FRAC: null,
  UNIT: null,
  TOWN: 'Testville',
  ZIPCODE: '15000',
  PUB: 'COPPER',
  ...over,
});

// The Geocoder reads the row address it is sent. A fraction in the text gives the half address,
// so only code that sends the fraction can tell the two homes apart.
function transport(rows: Record<string, unknown>[]): typeof fetch {
  return createFakeFetch((url) => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      const asked = url.searchParams.get('address') ?? '';
      const matchedAddress = asked.includes('1/2') ? HALF : TARGET;
      return { json: { result: { addressMatches: [{ matchedAddress, addressComponents: {} }] } } };
    }
    return arcgisCandidateReply(rows);
  }).fetch;
}

describe('a fraction or a unit on the feed row', () => {
  it('a 414 1/2 parcel never answers for 414', async () => {
    const result = await matchAtGeocoded(spec, visitor, { fetch: transport([parcel({ FRAC: '1/2' })]) });
    expect(result.state).not.toBe('matched');
  });

  it('with a 414 and a 414 1/2 parcel, only the 414 parcel is kept', async () => {
    const plain = parcel();
    const half = parcel({ FRAC: '1/2', PUB: 'LEAD' });
    const result = await matchAtGeocoded(spec, visitor, { fetch: transport([half, plain]) });
    expect(result.state).toBe('matched');
    if (result.state === 'matched') expect(result.kept).toHaveLength(1);
  });

  it('a row with a unit never answers', async () => {
    const result = await matchAtGeocoded(spec, visitor, { fetch: transport([parcel({ UNIT: 'B' })]) });
    expect(result.state).not.toBe('matched');
  });

  it('a row with a unit is left unconfirmed beside a kept plain row', async () => {
    const result = await matchAtGeocoded(spec, visitor, {
      fetch: transport([parcel({ UNIT: '2A', PUB: 'LEAD' }), parcel()]),
    });
    expect(result.state).not.toBe('matched');
  });
});
