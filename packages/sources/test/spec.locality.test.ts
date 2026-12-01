// Covers the locality rules of assertValidSpec and the codes in the ten bundled specs.
// It does not cover candidate routing, Census matching, or any network call.
import { describe, expect, it } from 'vitest';
import { SpecError, assertValidSpec } from '../src/spec.js';
import { specFor, specs } from '../src/specs.js';

type Loose = Record<string, unknown> & { locality: Record<string, unknown> };

// Detroit has place codes and neither cityField nor zipField, so each test changes one thing.
function base(): Loose {
  return structuredClone(specFor('detroit')) as unknown as Loose;
}

function refusedAt(spec: unknown): string {
  try {
    assertValidSpec(spec);
  } catch (error) {
    expect(error).toBeInstanceOf(SpecError);
    return (error as SpecError).field;
  }
  throw new Error('the spec was accepted');
}

describe('locality.stateFips (3.1)', () => {
  it('accepts the unchanged base spec', () => {
    expect(() => assertValidSpec(base())).not.toThrow();
  });

  it.each([
    ['missing', undefined],
    ['one digit', '2'],
    ['three digits', '260'],
    ['letters', 'MI'],
    ['a number', 26],
    ['padded', ' 26'],
  ])('refuses stateFips that is %s', (_name, value) => {
    const spec = base();
    if (value === undefined) delete spec.locality.stateFips;
    else spec.locality.stateFips = value;
    expect(refusedAt(spec)).toBe('locality.stateFips');
  });
});

describe('locality.placeGeoids (3.2)', () => {
  it.each([
    ['an empty list', []],
    ['a six-digit code', ['262200']],
    ['an eight-digit code', ['26220000']],
    ['a code with letters', ['26A2200']],
    ['a code for another state', ['4260000']],
    ['a number', [2622000]],
  ])('refuses %s', (_name, list) => {
    const spec = base();
    spec.locality.placeGeoids = list;
    expect(refusedAt(spec)).toMatch(/^locality\.placeGeoids/);
  });

  it('refuses a list that is not an array', () => {
    const spec = base();
    spec.locality.placeGeoids = '2622000';
    expect(refusedAt(spec)).toBe('locality.placeGeoids');
  });

  it('names the bad entry by index', () => {
    const spec = base();
    spec.locality.placeGeoids = ['2622000', '4260000'];
    expect(refusedAt(spec)).toBe('locality.placeGeoids[1]');
  });
});

describe('locality.countyGeoids (3.3)', () => {
  function withCounty(list: unknown): Loose {
    const spec = base();
    delete spec.locality.placeGeoids;
    spec.locality.countyGeoids = list;
    spec.zipField = 'ZIP';
    return spec;
  }

  it('accepts a five-digit county code that starts with stateFips', () => {
    expect(() => assertValidSpec(withCounty(['26163']))).not.toThrow();
  });

  it.each([
    ['an empty list', []],
    ['a four-digit code', ['2616']],
    ['a seven-digit code', ['2622000']],
    ['a code for another state', ['42003']],
  ])('refuses %s', (_name, list) => {
    expect(refusedAt(withCounty(list))).toMatch(/^locality\.countyGeoids/);
  });
});

describe('placeGeoids and countyGeoids together (3.4)', () => {
  it('refuses a locality that holds both lists', () => {
    const spec = base();
    spec.locality.countyGeoids = ['26163'];
    expect(refusedAt(spec)).toBe('locality');
  });
});

describe('a wide locality (3.5, 29.15)', () => {
  it('refuses no placeGeoids with neither cityField nor zipField', () => {
    const spec = base();
    delete spec.locality.placeGeoids;
    expect(spec.cityField).toBeUndefined();
    expect(spec.zipField).toBeUndefined();
    expect(refusedAt(spec)).toBe('locality.placeGeoids');
  });

  it('refuses a county list with neither cityField nor zipField', () => {
    const spec = base();
    delete spec.locality.placeGeoids;
    spec.locality.countyGeoids = ['26163'];
    expect(refusedAt(spec)).toBe('locality.placeGeoids');
  });

  it('accepts a wide locality when zipField is declared', () => {
    const spec = base();
    delete spec.locality.placeGeoids;
    spec.zipField = 'ZIP';
    expect(() => assertValidSpec(spec)).not.toThrow();
  });

  it('accepts a wide locality when cityField is declared', () => {
    const spec = base();
    delete spec.locality.placeGeoids;
    spec.cityField = 'CITY';
    expect(() => assertValidSpec(spec)).not.toThrow();
  });
});

describe('bundled specs (3.6, 3.7, 29.17)', () => {
  const expected: Record<string, { stateFips: string; places?: string[]; counties?: string[] }> = {
    akron: { stateFips: '39', places: ['3901000'] },
    dallas: { stateFips: '48', places: ['4819000'] },
    dc: { stateFips: '11', places: ['1150000'] },
    denver: { stateFips: '08', places: ['0820000'] },
    detroit: { stateFips: '26', places: ['2622000'] },
    norfolk: { stateFips: '51', places: ['5157000'] },
    nys: { stateFips: '36' },
    philadelphia: { stateFips: '42', places: ['4260000'] },
    pittsburgh: { stateFips: '42', counties: ['42003'] },
    stlouis: { stateFips: '29', places: ['2965000'] },
  };

  it('registers exactly the ten cities', () => {
    expect([...specs.keys()].sort()).toEqual(Object.keys(expected).sort());
  });

  it.each(Object.entries(expected))('%s carries its Census codes', (key, codes) => {
    const locality = specFor(key)?.locality as unknown as Record<string, unknown>;
    expect(locality.stateFips).toBe(codes.stateFips);
    expect(locality.placeGeoids).toEqual(codes.places);
    expect(locality.countyGeoids).toEqual(codes.counties);
  });

  it.each(['nys', 'pittsburgh'])('%s declares zipField', (key) => {
    const zip = (specFor(key) as unknown as Record<string, unknown>).zipField;
    expect(typeof zip).toBe('string');
    expect(zip).not.toBe('');
  });

  it.each([...specs.keys()])('%s passes the validator', (key) => {
    expect(() => assertValidSpec(specFor(key))).not.toThrow();
  });
});
