// Does not cover the ArcGIS or Socrata dialects, the class of an answer, or a live CKAN server.
// The scripted CKAN datastore holds one public building and answers only the shapes the dialect writes.
import { describe, expect, it } from 'vitest';
import * as ckan from '../src/dialects/ckan.js';
import { matchAtGeocoded } from '../src/lookup.js';
import { specFor } from '../src/specs.js';
import type { GeocoderMatch, SourceSpec } from '../src/types.js';
import { MATCH_ALL } from '../src/where.js';
import { createCkanServer } from './helpers/ckanServer.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { sqlOf } from './helpers/sqlReader.js';

const pittsburgh = specFor('pittsburgh') as SourceSpec;
const LEAD = '2ddfd798-b71a-4f78-bc17-8c54c6a30511';
const ADDRESS = '65855e14-549e-4992-b5be-d629afc676fa';
const MATCHED = '414 GRANT ST, PITTSBURGH, PA, 15219';
const HALF = ['414', ['1', '2'].join('/'), 'GRANT ST, PITTSBURGH, PA, 15219'].join(' ');

const visitor: GeocoderMatch = {
  matchedAddress: MATCHED,
  addressComponents: { streetName: 'GRANT', zip: '15219', city: 'PITTSBURGH' },
} as GeocoderMatch;

const addressRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  PARID: 'P1',
  PROPERTYHOUSENUM: '414',
  PROPERTYADDRESS: 'GRANT ST',
  PROPERTYFRACTION: null,
  PROPERTYUNIT: null,
  PROPERTYZIP: '15219',
  ...over,
});

const leadRow = { _id: 1, parcel_id: 'P1', public_status: 'NOT LEAD', private_status: 'NOT LEAD' };

function transport(address: Record<string, unknown>) {
  const server = createCkanServer({
    leadResource: LEAD,
    leadRows: [leadRow],
    address: { resource: ADDRESS, rows: [address], leadKey: 'parcel_id', key: 'PARID' },
  });
  // The Geocoder reads the row address it is sent, so only a request that carries the fraction
  // can tell the half address from the whole one.
  const fake = createFakeFetch((url, call) => {
    if (url.hostname !== 'geocoding.geo.census.gov') return server.route(url, call);
    const asked = url.searchParams.get('address') ?? '';
    const matchedAddress = asked.includes('1/2') ? HALF : MATCHED;
    return { json: { result: { addressMatches: [{ matchedAddress, addressComponents: {} }] } } };
  });
  return { server, fetch: fake.fetch };
}

describe('the fraction and unit columns in CKAN requests', () => {
  it('the sample row request selects both from the address table', () => {
    const sql = sqlOf(ckan.addressAtUrl(pittsburgh, 7, MATCH_ALL)) as string;
    expect(sql).toContain('a."PROPERTYFRACTION"');
    expect(sql).toContain('a."PROPERTYUNIT"');
  });

  it('the candidate request selects both from the address table, never the lead table', () => {
    const fields = ['PROPERTYADDRESS', 'PROPERTYHOUSENUM', 'PROPERTYFRACTION', 'PROPERTYUNIT'];
    const sql = sqlOf(ckan.candidateUrl(pittsburgh, MATCH_ALL, fields, 6)) as string;
    expect(sql).toContain('a."PROPERTYFRACTION"');
    expect(sql).toContain('a."PROPERTYUNIT"');
    expect(sql).not.toContain('l."PROPERTYFRACTION"');
    expect(sql).not.toContain('l."PROPERTYUNIT"');
  });
});

describe('a row with a unit or a fraction through the CKAN path', () => {
  it('a plain row still answers', async () => {
    const { fetch } = transport(addressRow());
    const result = await matchAtGeocoded(pittsburgh, visitor, { fetch });
    expect(result.state).toBe('matched');
  });

  it('a row with a unit never answers', async () => {
    const { fetch } = transport(addressRow({ PROPERTYUNIT: 'B' }));
    const result = await matchAtGeocoded(pittsburgh, visitor, { fetch });
    // A named non-answer from the unit check, not a failed request.
    expect(result.state).toBe('could-not-confirm-unique-match');
  });

  it('a row with a fraction never answers for the whole number', async () => {
    const { fetch } = transport(addressRow({ PROPERTYFRACTION: '1/2' }));
    const result = await matchAtGeocoded(pittsburgh, visitor, { fetch });
    expect(result.state).toBe('no-exact-match');
  });
});
