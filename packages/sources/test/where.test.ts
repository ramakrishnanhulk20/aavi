// This file does not cover generated inputs or the Geocoder join.
// Those are in where.property.test.ts and address.property.test.ts.
import { describe, it, expect } from 'vitest';
import { buildCandidateWhere, buildExclusionClause } from '../src/where.js';
import { detroitSpec } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';

// The full public street, so every literal below names the one allowed test address.
const key = { houseNumber: '2', streetPart: 'WOODWARD AVE', zip: '48226' };
const withoutExclude: SourceSpec = { ...detroitSpec, exclude: undefined };
const spaced: SourceSpec = { ...withoutExclude, addressPattern: 'spaced' };

describe('buildCandidateWhere', () => {
  it('builds a prefix pattern with the exclusion clause for Detroit', () => {
    expect(buildCandidateWhere(detroitSpec, key)).toBe(
      "UPPER(PROPERTYADDRESS) LIKE '2 WOODWARD AVE%'" +
        " AND (SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line')",
    );
  });

  it('puts a wildcard between the number and the street for the spaced pattern', () => {
    expect(buildCandidateWhere(spaced, key)).toBe("UPPER(PROPERTYADDRESS) LIKE '2 %WOODWARD AVE%'");
  });

  it('adds no exclusion clause when the spec declares none', () => {
    const clause = buildCandidateWhere(withoutExclude, key) as string;
    expect(clause).toBe("UPPER(PROPERTYADDRESS) LIKE '2 WOODWARD AVE%'");
    expect(clause).not.toContain('AND');
  });

  it('doubles an apostrophe inside the street', () => {
    // The number comes from `key` so this file holds no street name other than the allowed one.
    expect(buildCandidateWhere(withoutExclude, { ...key, streetPart: "O'BRIEN" })).toBe(
      `UPPER(PROPERTYADDRESS) LIKE '${key.houseNumber} O''BRIEN%'`,
    );
  });

  it('returns null when quoting refuses a percent or an underscore in the street', () => {
    expect(buildCandidateWhere(detroitSpec, { ...key, streetPart: 'WOOD%' })).toBeNull();
    expect(buildCandidateWhere(detroitSpec, { ...key, streetPart: 'WOOD_WARD' })).toBeNull();
    expect(buildCandidateWhere(spaced, { ...key, streetPart: '%' })).toBeNull();
  });

  it('returns null when quoting refuses a percent or an underscore in the number', () => {
    expect(buildCandidateWhere(detroitSpec, { ...key, houseNumber: '2%' })).toBeNull();
    expect(buildCandidateWhere(detroitSpec, { ...key, houseNumber: '2_' })).toBeNull();
  });

  it('returns null when the exclusion value is refused', () => {
    const bad: SourceSpec = { ...detroitSpec, exclude: { field: 'SERVICETYPE', value: 'Fire%Line' } };
    expect(buildCandidateWhere(bad, key)).toBeNull();
  });
});

describe('buildExclusionClause', () => {
  it('is always true without an exclusion', () => {
    expect(buildExclusionClause(withoutExclude)).toBe('1=1');
  });

  it('keeps rows with a null field or a different value', () => {
    expect(buildExclusionClause(detroitSpec)).toBe("(SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line')");
  });

  it('returns null when the value is refused', () => {
    const bad: SourceSpec = { ...detroitSpec, exclude: { field: 'SERVICETYPE', value: 'a_b' } };
    expect(buildExclusionClause(bad)).toBeNull();
  });
});
