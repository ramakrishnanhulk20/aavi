// Does not cover https, locality or text-field checks, parseSpec, or the shipped Detroit file.
// Those are in spec.test.ts.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assertValidSpec, SpecError } from '../src/spec.js';
import { sourceSpec, word } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const PARTS = ['wholeLine', 'utilitySide', 'homeSide'] as const;
type PartName = (typeof PARTS)[number];

const REMOVED = ['wholeLineField', 'utilitySideField', 'homeSideField', 'classMap'] as const;

/** The shared generator allows field names that start with a digit. The validator wants a leading letter. */
const validSpec = sourceSpec.map((s) => {
  const fix = (n: string): string => `f${n}`;
  const out: Record<string, unknown> = { ...s, addressField: fix(s.addressField) };
  for (const name of PARTS) {
    const p = s[name];
    if (p) out[name] = { field: fix(p.field), classMap: { ...p.classMap } };
  }
  return out;
});

type Kind =
  | { kind: 'field-bad'; value: unknown }
  | { kind: 'map-bad'; value: unknown }
  | { kind: 'class-bad'; key: string; value: unknown }
  | { kind: 'extra-key'; key: string }
  | { kind: 'part-not-object'; value: unknown }
  | { kind: 'missing-whole-line' }
  | { kind: 'removed-field'; name: (typeof REMOVED)[number] };

const nonObject = fc.constantFrom<unknown>(null, undefined, 0, 7, true, 'text', '', []);

const kinds: fc.Arbitrary<Kind> = fc.oneof(
  fc
    .constantFrom<unknown>(
      undefined,
      null,
      3,
      ['a'],
      {},
      '',
      'a'.repeat(2049),
      '1abc',
      '_abc',
      "a' OR '1'='1",
      'a b',
      'a-b',
    )
    .map((value): Kind => ({ kind: 'field-bad', value })),
  nonObject.map((value): Kind => ({ kind: 'map-bad', value })),
  fc
    .tuple(
      word.map((w) => `k${w}`),
      fc.constantFrom<unknown>('Lead', 'safe', '', 'NON-LEAD', 'Unknown', 1, null, undefined, ['lead'], {}),
    )
    .map(([key, value]): Kind => ({ kind: 'class-bad', key, value })),
  fc
    .oneof(
      word.map((w) => `x${w}`),
      fc.constantFrom('Field', 'classmap', 'class', 'rawValue', ''),
    )
    .map((key): Kind => ({ kind: 'extra-key', key })),
  nonObject.map((value): Kind => ({ kind: 'part-not-object', value })),
  fc.constant<Kind>({ kind: 'missing-whole-line' }),
  fc.constantFrom(...REMOVED).map((name): Kind => ({ kind: 'removed-field', name })),
);

/** Returns the broken spec and the Part name the error must start with. */
function breakOne(spec: Record<string, unknown>, target: PartName, how: Kind): { broken: Record<string, unknown>; label: string; key?: string } {
  const broken: Record<string, unknown> = { ...spec };
  const current = (spec[target] as { field: string; classMap: Record<string, unknown> } | undefined) ?? {
    field: 'fplain',
    classMap: {},
  };
  const copy = (): Record<string, unknown> => ({ field: current.field, classMap: { ...current.classMap } });

  switch (how.kind) {
    case 'field-bad': {
      broken[target] = { ...copy(), field: how.value };
      return { broken, label: `${target}.field` };
    }
    case 'map-bad': {
      broken[target] = { ...copy(), classMap: how.value };
      return { broken, label: `${target}.classMap` };
    }
    case 'class-bad': {
      const p = copy();
      p.classMap = { ...(p.classMap as object), [how.key]: how.value };
      broken[target] = p;
      return { broken, label: `${target}.classMap.${how.key}`, key: how.key };
    }
    case 'extra-key': {
      broken[target] = { ...copy(), [how.key]: 'x' };
      return { broken, label: `${target}.${how.key}`, key: how.key };
    }
    case 'part-not-object': {
      broken[target] = how.value;
      return { broken, label: target };
    }
    case 'missing-whole-line': {
      delete broken.wholeLine;
      return { broken, label: 'wholeLine' };
    }
    case 'removed-field': {
      broken[how.name] = how.name === 'classMap' ? {} : 'FIELD';
      return { broken, label: how.name };
    }
  }
}

function thrown(spec: unknown): unknown {
  try {
    assertValidSpec(spec);
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('Property 15: the spec validator accepts every valid shape and rejects each broken Part', () => {
  /**
   * **Validates: Requirements 1.10**
   */
  it('accepts a valid spec with none, one or both sides', () => {
    fc.assert(
      fc.property(validSpec, (spec) => {
        expect(thrown(spec)).toBeUndefined();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  /**
   * **Validates: Requirements 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9**
   */
  it('rejects a spec with one Part broken in one named way, and names that Part', () => {
    fc.assert(
      fc.property(validSpec, fc.constantFrom(...PARTS), kinds, (spec, target, how) => {
        const { broken, label, key } = breakOne(spec, target, how);
        const error = thrown(broken);
        expect(error).toBeInstanceOf(SpecError);
        const field = (error as SpecError).field;
        expect(field).toBe(label);
        expect(field.startsWith(key === undefined ? label : target)).toBe(true);
        if (key !== undefined) expect(field.endsWith(key)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
