// Does not cover the behaviour of the exported functions. Other test files do that.
// It checks only that the single entry point exports the public value names and the new types.
import { describe, expect, it } from 'vitest';
import * as entry from '../src/index.js';
import type { ClassifiedRecord, Part, PartResult, SideResult } from '../src/index.js';

// Compile-time check: these type exports must resolve from the entry point.
export type NewTypeExports = [Part, PartResult, SideResult, ClassifiedRecord];

describe('entry point', () => {
  it('all six value names are exported and defined', () => {
    expect(entry.classify).toBeDefined();
    expect(entry.census).toBeDefined();
    expect(entry.lookup).toBeDefined();
    expect(entry.quoteLiteral).toBeDefined();
    expect(entry.detroitSpec).toBeDefined();
    expect(entry.classifyRecord).toBeDefined();

    expect(typeof entry.classify).toBe('function');
    expect(typeof entry.classifyRecord).toBe('function');
    expect(typeof entry.census).toBe('function');
    expect(typeof entry.lookup).toBe('function');
    expect(typeof entry.quoteLiteral).toBe('function');
    expect(typeof entry.detroitSpec).toBe('object');
    expect(entry.detroitSpec).not.toBeNull();
  });

  it('exports specs and specFor with all nine source keys', () => {
    const keys = [
      'detroit',
      'denver',
      'philadelphia',
      'dallas',
      'stlouis',
      'dc',
      'akron',
      'nys',
      'pittsburgh',
    ];
    expect(typeof entry.specFor).toBe('function');
    expect(entry.specs).toBeInstanceOf(Map);
    expect([...entry.specs.keys()].sort()).toEqual([...keys].sort());
    for (const key of keys) {
      expect(entry.specFor(key)?.key).toBe(key);
    }
    expect(entry.specFor('constructor')).toBeUndefined();
    expect(entry.specFor('nowhere')).toBeUndefined();
  });
});
