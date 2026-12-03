// This file checks only that a label change alters fieldFingerprint. It does not cover how the labels are
// read from a live ArcGIS domain, the field-list validation, the stored-row check, or the scheme name.

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { fieldFingerprint } from '../src/feed.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

interface CodedValue {
  code: string;
  label: string;
}

interface CodedField {
  name: string;
  type: string;
  codes: CodedValue[];
}

const text = fc.string({ maxLength: 12 });

const codedField = fc.record({
  name: fc.string({ minLength: 1, maxLength: 12 }),
  type: fc.constantFrom('esriFieldTypeString', 'esriFieldTypeInteger'),
  codes: fc.uniqueArray(fc.record({ code: text, label: text }), {
    minLength: 1,
    maxLength: 6,
    selector: (c) => c.code,
  }),
});

const scenario = fc
  .record({
    fields: fc.uniqueArray(codedField, { minLength: 1, maxLength: 4, selector: (f) => f.name }),
    fieldAt: fc.nat(),
    codeAt: fc.nat(),
    newLabel: text,
  })
  .filter((s) => {
    const field = s.fields[s.fieldAt % s.fields.length] as CodedField;
    return (field.codes[s.codeAt % field.codes.length] as CodedValue).label !== s.newLabel;
  });

describe('a coded value label is part of the fingerprint', () => {
  // Feature: m8-fixes-2, Property 3: A coded value's label is part of its fingerprint
  // **Validates: Requirements 2.3, 2.4, 2.7**
  it('gives a different fingerprint when one label changes and every code stays the same', () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const fi = s.fieldAt % s.fields.length;
        const ci = s.codeAt % (s.fields[fi] as CodedField).codes.length;
        const changed = s.fields.map((f, i) =>
          i === fi ? { ...f, codes: f.codes.map((c, j) => (j === ci ? { ...c, label: s.newLabel } : c)) } : f,
        );
        expect(fieldFingerprint(changed)).not.toBe(fieldFingerprint(s.fields));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
