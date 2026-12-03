// Covers fieldFingerprint as a pure function of a field list. Does not cover which fields a Spec reads,
// the live field-list read, the cache, or any comparison with a Spec's fieldsHash.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fieldFingerprint } from '../src/feed.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

interface Coded {
  code: string;
  label: string;
}

interface Entry {
  name: string;
  type: string;
  codes?: Coded[];
}

const nameChar = fc.constantFrom('a', 'B', '_', '0', 'é', '\uFF21');
const fieldName = fc.string({ unit: nameChar, minLength: 1, maxLength: 6 });
const typeName = fc.constantFrom('esriFieldTypeString', 'esriFieldTypeInteger', 'text', 'number');
const codedValue: fc.Arbitrary<Coded> = fc.record({
  code: fc.string({ unit: nameChar, minLength: 1, maxLength: 4 }),
  label: fc.string({ unit: nameChar, minLength: 0, maxLength: 5 }),
});
const codes = fc.option(fc.uniqueArray(codedValue, { selector: (c) => c.code, minLength: 1, maxLength: 6 }), {
  nil: undefined,
});

const entry: fc.Arbitrary<Entry> = fc
  .record({ name: fieldName, type: typeName, codes })
  .map((e) => (e.codes === undefined ? { name: e.name, type: e.type } : e));

const fieldList = fc.uniqueArray(entry, { selector: (e) => e.name, minLength: 0, maxLength: 20 });

function code(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// The set a list stands for: entries ordered by name, codes ordered within an entry.
function canonical(list: readonly Entry[]): string {
  const sorted = [...list]
    .sort((a, b) => code(a.name, b.name))
    .map((e) => [e.name, e.type, e.codes === undefined ? null : [...e.codes].sort((a, b) => code(a.code, b.code) || code(a.label, b.label)).map((c) => [c.code, c.label])]);
  return JSON.stringify(sorted);
}

// Feature: m8-fixes, Property 1: Fingerprint is order-independent and deterministic
describe('Property 1: the fingerprint is deterministic', () => {
  it('is 64 lowercase hex characters and repeats on the same input', () => {
    fc.assert(
      fc.property(fieldList, (list) => {
        const first = fieldFingerprint(list);
        expect(first).toMatch(/^[0-9a-f]{64}$/);
        expect(fieldFingerprint(list)).toBe(first);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

});

// Feature: m8-fixes-2, Property 4: fieldFingerprint is independent of field and code order
describe('Property 4: the fingerprint is independent of field and code order', () => {
  // **Validates: Requirements 2.4, 2.8**
  it('does not change when entries, or the code and label pairs inside an entry, are reordered', () => {
    fc.assert(
      fc.property(fieldList, fc.infiniteStream(fc.nat()), (list, rolls) => {
        const next = rolls[Symbol.iterator]();
        const shuffle = <T>(items: readonly T[]): T[] => {
          const out = [...items];
          for (let i = out.length - 1; i > 0; i--) {
            const j = (next.next().value as number) % (i + 1);
            [out[i], out[j]] = [out[j] as T, out[i] as T];
          }
          return out;
        };
        const reordered = shuffle(list).map((e) => (e.codes === undefined ? e : { ...e, codes: shuffle(e.codes) }));
        expect(fieldFingerprint(reordered)).toBe(fieldFingerprint(list));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// Feature: m8-fixes, Property 2: Fingerprint changes if and only if the field set changes
describe('Property 2: the fingerprint changes if and only if the field set changes', () => {
  // **Validates: Requirements 1.1, 1.6**
  it('two lists have the same fingerprint exactly when they hold the same set', () => {
    fc.assert(
      fc.property(fieldList, fieldList, (a, b) => {
        expect(fieldFingerprint(a) === fieldFingerprint(b)).toBe(canonical(a) === canonical(b));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('changes when one name, one type, one code or one entry is altered', () => {
    fc.assert(
      fc.property(
        fieldList.filter((l) => l.length > 0),
        fc.nat(),
        fc.constantFrom('rename', 'retype', 'recode', 'drop', 'add'),
        (list, at, kind) => {
          const i = at % list.length;
          const target = list[i] as Entry;
          const changed = list.map((e) => ({ ...e }));
          if (kind === 'rename') changed[i] = { ...target, name: `${target.name}_x` };
          else if (kind === 'retype') changed[i] = { ...target, type: `${target.type}_x` };
          else if (kind === 'recode') changed[i] = { ...target, codes: [...(target.codes ?? []), { code: 'zz-new-code', label: '' }] };
          else if (kind === 'drop') changed.splice(i, 1);
          else changed.push({ name: `${'q'.repeat(10)}_extra`, type: 'text' });
          expect(fieldFingerprint(changed)).not.toBe(fieldFingerprint(list));
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('treats a field with no codes differently from the same field with one code', () => {
    const plain = [{ name: 'MATERIAL', type: 'esriFieldTypeString' }];
    const coded = [{ name: 'MATERIAL', type: 'esriFieldTypeString', codes: [{ code: 'LEAD', label: 'Lead' }] }];
    expect(fieldFingerprint(plain)).not.toBe(fieldFingerprint(coded));
  });
});
