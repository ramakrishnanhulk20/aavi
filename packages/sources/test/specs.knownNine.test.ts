// Does not cover extra cities, spec validation, or the order values inside each spec.
// This is the only test that may hold a fixed list of city keys.
import { describe, expect, it } from 'vitest';
import { specs } from '../src/specs.js';

const KNOWN_NINE = ['detroit', 'denver', 'philadelphia', 'dallas', 'stlouis', 'dc', 'akron', 'nys', 'pittsburgh'];

describe('the nine known cities', () => {
  it('are registered', () => {
    for (const key of KNOWN_NINE) expect(specs.has(key)).toBe(true);
  });

  it('are the first nine keys of the registry, in order', () => {
    expect([...specs.keys()].slice(0, 9)).toEqual(KNOWN_NINE);
  });

  it('carry the orders 1 to 9 in that sequence', () => {
    expect(KNOWN_NINE.map((key) => specs.get(key)?.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});
