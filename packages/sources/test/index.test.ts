// Does not cover the behaviour of the exported functions. Other test files do that.
// It checks only that the single entry point exports the five public names.
import { describe, expect, it } from 'vitest';
import * as entry from '../src/index.js';

describe('entry point', () => {
  it('all five names are exported and defined', () => {
    expect(entry.classify).toBeDefined();
    expect(entry.census).toBeDefined();
    expect(entry.lookup).toBeDefined();
    expect(entry.quoteLiteral).toBeDefined();
    expect(entry.detroitSpec).toBeDefined();

    expect(typeof entry.classify).toBe('function');
    expect(typeof entry.census).toBe('function');
    expect(typeof entry.lookup).toBe('function');
    expect(typeof entry.quoteLiteral).toBe('function');
    expect(typeof entry.detroitSpec).toBe('object');
    expect(entry.detroitSpec).not.toBeNull();
  });
});
