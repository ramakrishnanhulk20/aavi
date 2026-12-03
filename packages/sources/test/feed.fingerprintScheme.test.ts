// Pins what fieldFingerprint hashes to the scheme name. It does not cover field-list reading, covered names
// or any live server. The list below stands for a Dallas-shaped layer and holds no real city record.
//
// If this test fails, the inputs to fieldFingerprint changed. Change FINGERPRINT_SCHEME in the same version,
// then store the new hash here. Changing the stored hash alone, or the scheme alone, defeats the test.
import { describe, expect, it } from 'vitest';
import { FINGERPRINT_SCHEME, fieldFingerprint, type FieldInfo } from '../src/feed.js';

const SAMPLE = [
  {
    name: 'utilstatus',
    type: 'esriFieldTypeInteger',
    codes: [
      { code: '0', label: 'Unknown' },
      { code: '1', label: 'Lead' },
      { code: '2', label: 'Non-Lead' },
      { code: '3', label: 'Galvanized Requiring Replacement' },
    ],
  },
  { name: 'address', type: 'esriFieldTypeString' },
  { name: 'OBJECTID', type: 'esriFieldTypeOID' },
] as unknown as FieldInfo[];

// Produced by a one-off node script from the documented shape in the m8-fixes-2 design, before
// fieldFingerprint was changed: sha256 of JSON.stringify([[name, type, codes|null], ...]) with entries sorted
// by name and each coded value written as [code, label]. Task 12.4 must make fieldFingerprint reproduce it.
const SCHEME_AND_HASH = {
  scheme: 'fields-v2',
  hash: '9dc1bfc88f37c9317a0c9030937f7203c9f3fcc0305e04fafd3cb6557af111a5',
};

describe('the fingerprint scheme', () => {
  it('is named fields-v2', () => {
    expect(FINGERPRINT_SCHEME).toBe('fields-v2');
  });

  it('pairs the stored sample hash with the scheme name', () => {
    expect(FINGERPRINT_SCHEME).toBe(SCHEME_AND_HASH.scheme);
    expect(fieldFingerprint(SAMPLE)).toBe(SCHEME_AND_HASH.hash);
  });

  it('gives the same sample hash in any entry order', () => {
    expect(fieldFingerprint([...SAMPLE].reverse())).toBe(SCHEME_AND_HASH.hash);
  });
});
