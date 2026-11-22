// Does not cover the random inputs, which where.property.test.ts holds.
// Does not cover how a live server reads the filter.
import { describe, expect, it } from 'vitest';
import { MATCH_ALL, buildCandidateWhere, buildSampleWhere } from '../src/where.js';
import { detroitSpec, specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';

const denver = specFor('denver') as SourceSpec;
const akron = specFor('akron') as SourceSpec;
const nys = specFor('nys') as SourceSpec;

const withExclusion: SourceSpec = {
  ...denver,
  exclude: { field: 'SERVICETYPE', value: 'Fire Line' },
};

describe('buildCandidateWhere without cityField', () => {
  it('ignores the town and builds the same text', () => {
    const key = { houseNumber: '2', streetPart: 'WOODWARD AVE', zip: '48226' };
    const expected =
      "UPPER(PROPERTYADDRESS) LIKE '2 WOODWARD AVE%' AND (SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line')";
    expect(buildCandidateWhere(detroitSpec, { ...key, town: '' })).toBe(expected);
    expect(buildCandidateWhere(detroitSpec, { ...key, town: 'DETROIT' })).toBe(expected);
  });
});

describe('buildCandidateWhere with cityField', () => {
  const key = { houseNumber: '1', streetPart: 'BROADWAY', zip: '80203', town: 'DENVER' };
  // Joined here so the file holds no address-shaped text.
  const like = [key.houseNumber, key.streetPart].join(' ');

  it('adds an upper-cased equality on the city field', () => {
    expect(buildCandidateWhere(denver, key)).toBe(`UPPER(prem_full_addr) LIKE '${like}%' AND UPPER(PREM_CITY) = 'DENVER'`);
  });

  it('puts the exclusion before the city clause', () => {
    expect(buildCandidateWhere(withExclusion, key)).toBe(
      `UPPER(prem_full_addr) LIKE '${like}%' AND (SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line') AND UPPER(PREM_CITY) = 'DENVER'`,
    );
  });

  it('doubles an apostrophe in the town', () => {
    expect(buildCandidateWhere(akron, { ...key, town: "O'NEIL" })).toBe(
      `UPPER(Address) LIKE '${like}%' AND UPPER(City) = 'O''NEIL'`,
    );
  });

  it('gives null for a missing town', () => {
    expect(buildCandidateWhere(denver, { ...key, town: '' })).toBeNull();
  });

  it.each(['%', '_', '[', '\\', "' OR 1=1", '\u2019'])('gives null for a town with %j', (bad) => {
    expect(buildCandidateWhere(denver, { ...key, town: `DEN${bad}VER` })).toBeNull();
  });
});

describe('buildSampleWhere', () => {
  it('Denver shaped spec: always-true exclusion and the city', () => {
    expect(buildSampleWhere(denver)).toBe("1=1 AND UPPER(PREM_CITY) = 'DENVER'");
  });

  it('Akron shaped spec: always-true exclusion and the city', () => {
    expect(buildSampleWhere(akron)).toBe("1=1 AND UPPER(City) = 'AKRON'");
  });

  it('keeps the exclusion when a city field is declared', () => {
    expect(buildSampleWhere(withExclusion)).toBe(
      "(SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line') AND UPPER(PREM_CITY) = 'DENVER'",
    );
  });

  it('has no city clause without cityField', () => {
    expect(buildSampleWhere(detroitSpec)).toBe("(SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line')");
  });

  it('gives null when the city is refused', () => {
    expect(buildSampleWhere({ ...denver, locality: { city: 'Den%ver', state: 'CO' } })).toBeNull();
  });
});

describe('buildCandidateWhere with zipField', () => {
  // Public building: Buffalo City Hall. Joined here so the file holds no address-shaped text.
  const key = { houseNumber: '65', streetPart: 'NIAGARA', zip: '14202', town: '' };
  const like = [key.houseNumber, key.streetPart].join(' ');

  it('adds the ZIP as a quoted equality, last', () => {
    expect(buildCandidateWhere(nys, key)).toBe(`UPPER(street_address) LIKE '${like}%' AND zip_code = '14202'`);
  });

  it.each(["1' OR 1=1", '142%2', '14_02', '\u2019'])('gives null for the ZIP %j', (bad) => {
    expect(buildCandidateWhere(nys, { ...key, zip: bad })).toBeNull();
  });
});

describe('MATCH_ALL', () => {
  it('is the always-true text', () => {
    expect(MATCH_ALL).toBe('1=1');
  });
});

describe('buildSampleWhere without a city', () => {
  it('gives null when cityField is declared and the spec has no city', () => {
    const { city: _city, ...noCity } = denver.locality;
    expect(buildSampleWhere({ ...denver, locality: noCity })).toBeNull();
  });
});