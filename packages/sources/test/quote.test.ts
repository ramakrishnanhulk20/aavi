// Does not cover network behaviour or the LIKE semantics of a live server.
// It checks only the text this package builds, not how a server reads it.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { quoteLiteral, quoteRowId } from '../src/quote.js';
import { buildCandidateWhere } from '../src/where.js';
import { detroitSpec } from '../src/specs.js';
import { wholeWordClause } from './helpers/likeOracle.js';

const houseNumber = fc.integer({ min: 1, max: 99999 }).map(String);

const refused: Array<[string, string]> = [
  ['percent', '%'],
  ['underscore', '_'],
  ['open bracket', '['],
  ['close bracket', ']'],
  ['caret', '^'],
  ['backslash', '\\'],
  ['control character', '\u0007'],
  ['quote injection', "' OR 1=1"],
  ['U+2018', '\u2018'],
  ['U+2019', '\u2019'],
  ['U+201C', '\u201C'],
  ['U+201D', '\u201D'],
];

describe('quoteLiteral exact literals', () => {
  it('doubles an apostrophe in street text', () => {
    expect(quoteLiteral("ST JOHN'S")).toBe("'ST JOHN''S'");
  });

  it('keeps a double hyphen as plain text inside the quotes', () => {
    expect(quoteLiteral('MAIN -- ST')).toBe("'MAIN -- ST'");
  });

  it('quotes the empty string', () => {
    expect(quoteLiteral('')).toBe("''");
  });
});

describe('buildCandidateWhere exact clauses', () => {
  const exclusion = " AND (SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line')";

  it('doubles the apostrophe in the street part', () => {
    fc.assert(
      fc.property(houseNumber, (n) => {
        const where = buildCandidateWhere(detroitSpec, { houseNumber: n, suffix: null, streetPart: "ST JOHN'S", zip: '48226', town: '' });
        expect(where).toBe(wholeWordClause('PROPERTYADDRESS', `${n} `, "JOHN''S") + exclusion);
      }),
      { numRuns: 25 },
    );
  });

  it('keeps -- as plain text in the street part', () => {
    fc.assert(
      fc.property(houseNumber, (n) => {
        const where = buildCandidateWhere(detroitSpec, { houseNumber: n, suffix: null, streetPart: 'MAIN -- ST', zip: '48226', town: '' });
        expect(where).toBe(wholeWordClause('PROPERTYADDRESS', `${n} `, 'MAIN') + exclusion);
      }),
      { numRuns: 25 },
    );
  });

  it('upper-cases the key and asks for the core word as a whole word', () => {
    fc.assert(
      fc.property(houseNumber, (n) => {
        const where = buildCandidateWhere(detroitSpec, { houseNumber: n, suffix: null, streetPart: 'e main st', zip: '48226', town: '' });
        expect(where).toBe(wholeWordClause('PROPERTYADDRESS', `${n} `, 'MAIN') + exclusion);
      }),
      { numRuns: 25 },
    );
  });
});

describe('refused characters', () => {
  it.each(refused)('quoteLiteral returns null for %s', (_name, text) => {
    expect(quoteLiteral(text)).toBeNull();
    expect(quoteLiteral(`MAIN ${text} ST`)).toBeNull();
  });

  it.each(refused)('buildCandidateWhere returns null for %s', (_name, text) => {
    fc.assert(
      fc.property(houseNumber, (n) => {
        expect(buildCandidateWhere(detroitSpec, { houseNumber: n, suffix: null, streetPart: `MAIN ${text} ST`, zip: '48226', town: '' })).toBeNull();
        expect(buildCandidateWhere(detroitSpec, { houseNumber: `${n}${text}`, suffix: null, streetPart: 'MAIN ST', zip: '48226', town: '' })).toBeNull();
      }),
      { numRuns: 5 },
    );
  });
});

describe('quoteRowId', () => {
  it('accepts the live id shapes, tilde included, and wraps them in single quotes', () => {
    for (const id of ['row-ab12.cd34_ef56', 'row-ab12-cd34.ef56', 'row-ab12.cd34-ef56', 'row-vb2d~38qr-t9zs']) {
      expect(quoteRowId(id)).toBe(`'${id}'`);
    }
  });

  it('refuses a quote, a space, a percent, upper case, a fifth group, a missing prefix and empty text', () => {
    const bad = [
      `row-ab12.cd34_ef5'`,
      'row-ab12.cd34_ef56 ',
      'row-ab12.cd34_ef%6',
      'row-AB12.cd34_ef56',
      'row-ab12.cd34_ef56.gh78',
      'ab12.cd34_ef56',
      'row-ab12.cd34',
      'row-ab12.cd34_ef56\n',
      '',
    ];
    for (const id of bad) expect(quoteRowId(id), id).toBeNull();
  });

  it('refuses a value that is not text', () => {
    expect(quoteRowId(null as unknown as string)).toBeNull();
    expect(quoteRowId(5 as unknown as string)).toBeNull();
  });
});
