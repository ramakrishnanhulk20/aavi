// Does not cover whether a stored fieldsHash matches the live server. Only `npm run fingerprint` knows that.
// It checks that no registered spec carries the hash of an empty field list, which a structure check
// that covered no field would produce.
import { describe, expect, it } from 'vitest';
import { fieldFingerprint } from '../src/feed.js';
import { specs } from '../src/specs.js';

const EMPTY_LIST_HASH = fieldFingerprint([]);

describe('registered specs', () => {
  it('holds ten specs to scan', () => {
    expect(specs.size).toBeGreaterThanOrEqual(10);
  });

  it.each([...specs.values()].map((s) => [s.key, s.fieldsHash] as const))(
    '%s: fieldsHash is not the hash of an empty field list',
    (_key, fieldsHash) => {
      expect(fieldsHash).toMatch(/^[0-9a-f]{64}$/);
      expect(fieldsHash).not.toBe(EMPTY_LIST_HASH);
    },
  );
});
