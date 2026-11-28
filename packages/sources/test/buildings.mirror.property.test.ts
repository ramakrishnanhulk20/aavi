// Does not cover the DEMO table, buildingAddress, or what the recorder does with a building.
// It reads the real registry, so it cannot show how BUILDINGS behaves for a spec that is not registered.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { specs } from '../src/index.js';
import { BUILDINGS } from '../scripts/buildings.js';

describe('BUILDINGS mirrors the registry', () => {
  it('has exactly one entry per registered key', () => {
    expect(Object.keys(BUILDINGS).sort()).toEqual([...specs.keys()].sort());
  });

  it('**Feature: city-as-data, Property 11: BUILDINGS mirrors the registry exactly** **Validates: Requirements 6.1, 6.5, 6.6**', () => {
    fc.assert(
      fc.property(fc.constantFrom(...specs.keys()), (key) => {
        const { number, typedStreet, word, tail } = specs.get(key)!.testBuilding;
        expect(BUILDINGS[key]).toEqual({ number, typedStreet, word, tail });
        expect(Object.keys(BUILDINGS[key]!).sort()).toEqual(['number', 'tail', 'typedStreet', 'word']);
        expect(Object.isFrozen(BUILDINGS[key])).toBe(true);
      }),
    );
  });
});
