// Pins the `order` and `testBuilding` values in the nine spec files and one example per
// rejection path. It does not cover generated inputs (the property tests do), the registry,
// the generator, or how the values are used downstream.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SpecError, assertValidSpec, parseSpec } from '../src/spec.js';

const sourcesDir = fileURLToPath(new URL('../sources/', import.meta.url));

function readSpecFile(key: string): string {
  return readFileSync(`${sourcesDir}${key}.json`, 'utf8');
}

// Values read from the nine JSON files. They match the literal table in scripts/buildings.ts.
const EXPECTED: Record<string, { order: number; testBuilding: Record<string, string> }> = {
  detroit: {
    order: 1,
    testBuilding: { number: '2', typedStreet: 'Woodward Ave', word: 'WOODWARD', tail: 'Detroit, MI 48226' },
  },
  denver: {
    order: 2,
    testBuilding: { number: '10', typedStreet: 'W 14th Ave Pkwy', word: '14TH', tail: 'Denver, CO 80204' },
  },
  philadelphia: {
    order: 3,
    testBuilding: {
      number: '1400',
      typedStreet: 'John F Kennedy Blvd',
      word: 'JOHN',
      tail: 'Philadelphia, PA 19107',
    },
  },
  dallas: {
    order: 4,
    testBuilding: { number: '1500', typedStreet: 'Marilla St', word: 'MARILLA', tail: 'Dallas, TX 75201' },
  },
  stlouis: {
    order: 5,
    testBuilding: { number: '1200', typedStreet: 'Market St', word: 'MARKET', tail: 'St. Louis, MO 63103' },
  },
  dc: {
    order: 6,
    testBuilding: { number: '2000', typedStreet: '14th St NW', word: '14TH', tail: 'Washington, DC 20009' },
  },
  akron: {
    order: 7,
    testBuilding: { number: '166', typedStreet: 'S High St', word: 'HIGH', tail: 'Akron, OH 44308' },
  },
  nys: {
    order: 8,
    testBuilding: { number: '65', typedStreet: 'Niagara Sq', word: 'NIAGARA', tail: 'Buffalo, NY 14202' },
  },
  pittsburgh: {
    order: 9,
    testBuilding: { number: '414', typedStreet: 'Grant St', word: 'GRANT', tail: 'Pittsburgh, PA 15219' },
  },
};

function failure(run: () => unknown): SpecError {
  try {
    run();
  } catch (e) {
    if (e instanceof SpecError) return e;
    throw e;
  }
  throw new Error('expected a SpecError');
}

const base = (): Record<string, unknown> => JSON.parse(readSpecFile('detroit')) as Record<string, unknown>;
const withBuilding = (patch: Record<string, unknown>): Record<string, unknown> => ({
  ...base(),
  testBuilding: { ...EXPECTED.detroit.testBuilding, ...patch },
});

describe('the nine spec files', () => {
  for (const [key, expected] of Object.entries(EXPECTED)) {
    it(`${key} holds its pinned order and test building`, () => {
      const spec = parseSpec(readSpecFile(key));
      expect(spec.key).toBe(key);
      expect(spec.order).toBe(expected.order);
      expect(spec.testBuilding).toEqual(expected.testBuilding);
    });
  }

  it('uses each order from 1 to 9 exactly once', () => {
    const orders = Object.keys(EXPECTED).map((key) => parseSpec(readSpecFile(key)).order);
    expect([...orders].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});

describe('order bounds', () => {
  it.each([1, 9999])('accepts %i', (order) => {
    expect(() => assertValidSpec({ ...base(), order })).not.toThrow();
  });

  it.each([0, 10000])('rejects %i', (order) => {
    expect(failure(() => assertValidSpec({ ...base(), order })).field).toBe('order');
  });

  it('rejects a fraction, text and a missing order, all on path order', () => {
    expect(failure(() => assertValidSpec({ ...base(), order: 1.5 })).field).toBe('order');
    expect(failure(() => assertValidSpec({ ...base(), order: '3' })).field).toBe('order');
    const { order: _order, ...without } = base();
    expect(failure(() => assertValidSpec(without)).field).toBe('order');
  });
});

describe('testBuilding rejection paths', () => {
  it('accepts a valid building', () => {
    expect(() => assertValidSpec(withBuilding({}))).not.toThrow();
  });

  it('rejects a missing object on path testBuilding', () => {
    const { testBuilding: _t, ...without } = base();
    expect(failure(() => assertValidSpec(without)).field).toBe('testBuilding');
  });

  it('rejects a non-object on path testBuilding', () => {
    expect(failure(() => assertValidSpec({ ...base(), testBuilding: 'x' })).field).toBe('testBuilding');
  });

  it('rejects an extra field, naming it in the path', () => {
    expect(failure(() => assertValidSpec(withBuilding({ extra: 'x' }))).field).toBe('testBuilding.extra');
  });

  it('rejects a missing field on its own path', () => {
    const { tail: _tail, ...three } = EXPECTED.detroit.testBuilding;
    expect(failure(() => assertValidSpec({ ...base(), testBuilding: three })).field).toBe('testBuilding.tail');
  });

  it('rejects non-text on its own path', () => {
    expect(failure(() => assertValidSpec(withBuilding({ word: 5 }))).field).toBe('testBuilding.word');
  });

  it('rejects empty text on its own path', () => {
    expect(failure(() => assertValidSpec(withBuilding({ typedStreet: '' }))).field).toBe(
      'testBuilding.typedStreet',
    );
  });

  it('rejects text over 64 characters, and accepts exactly 64', () => {
    expect(failure(() => assertValidSpec(withBuilding({ tail: 'a'.repeat(65) }))).field).toBe('testBuilding.tail');
    expect(() => assertValidSpec(withBuilding({ tail: 'a'.repeat(64) }))).not.toThrow();
  });

  it('rejects a line break and a non-ASCII character', () => {
    expect(failure(() => assertValidSpec(withBuilding({ word: 'A\nB' }))).field).toBe('testBuilding.word');
    expect(failure(() => assertValidSpec(withBuilding({ word: 'CAF\u00C9' }))).field).toBe('testBuilding.word');
  });

  it.each(['"', '\\', '<', '>', '{', '}'])('rejects the forbidden character %s', (ch) => {
    expect(failure(() => assertValidSpec(withBuilding({ typedStreet: `Main${ch}St` }))).field).toBe(
      'testBuilding.typedStreet',
    );
  });

  it.each(['12a', '1234567', '-5', '1 2'])('rejects the number %s', (number) => {
    expect(failure(() => assertValidSpec(withBuilding({ number }))).field).toBe('testBuilding.number');
  });

  it('accepts a number of one and of six digits', () => {
    expect(() => assertValidSpec(withBuilding({ number: '1' }))).not.toThrow();
    expect(() => assertValidSpec(withBuilding({ number: '123456' }))).not.toThrow();
  });
});
