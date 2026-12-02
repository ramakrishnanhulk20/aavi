// Does not cover raise-only parts or specs without a whole-line class. overall.property.test.ts covers those.
// Every spec here has a whole-line part and official side parts only.
import fc from 'fast-check';
import { describe, it, expect } from 'vitest';
import { classify, classifyRecord } from '../src/classify.js';
import type { Class, Part, SideResult, SourceSpec } from '../src/types.js';
import { classValue, fieldNames, rawValue } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

type Spec = Pick<SourceSpec, 'wholeLine' | 'utilitySide' | 'homeSide'>;

/** A whole-line part and up to one official part per side, all with distinct field names. */
interface OfficialFields {
  wholeLine: Part;
  utility?: Part;
  home?: Part;
}

const officialFields: fc.Arbitrary<OfficialFields> = fieldNames
  .filter((f) => f.wholeLine !== undefined)
  .map((f) => {
    const out: OfficialFields = { wholeLine: f.wholeLine as Part };
    if (f.utilitySide?.official) out.utility = f.utilitySide.official;
    if (f.homeSide?.official) out.home = f.homeSide.official;
    return out;
  });

function toSpec(f: OfficialFields): Spec {
  const spec: Spec = { wholeLine: f.wholeLine };
  if (f.utility) spec.utilitySide = { official: f.utility };
  if (f.home) spec.homeSide = { official: f.home };
  return spec;
}

// Every side built here has an official part, so a null class is a bug in the classifier.
function officialClass(side: Exclude<SideResult, 'not-published'>): Class {
  if (side.class === null) throw new Error('a side with an official part must have a class');
  return side.class;
}
function sideClass(side: SideResult): Class | 'not-published' {
  return side === 'not-published' ? side : officialClass(side);
}

interface Case {
  spec: Spec;
  row: Record<string, unknown>;
  /** The class each declared part must read, worked out from the generator's choices and not from the classifier. */
  expected: Class[];
}

const KEY = 'MAPPED';
// Rows here are built with plain assignment, which cannot make an own property named __proto__.
const RESERVED_NAMES = new Set(['__proto__', 'constructor']);
const plainFieldNames = officialFields.filter(
  (f) => ![f.wholeLine.field, f.utility?.field, f.home?.field].some((n) => n !== undefined && RESERVED_NAMES.has(n)),
);

/** One part's choice: the class its map gives to KEY, and whether the row holds KEY or a value the map does not list. */
const choice = fc.record({
  cls: fc.oneof({ weight: 3, arbitrary: fc.constant<Class>('non-lead') }, { weight: 2, arbitrary: classValue }),
  listed: fc.oneof({ weight: 5, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
});

const cases: fc.Arbitrary<Case> = fc.tuple(plainFieldNames, choice, choice, choice).map(([f, w, u, h]) => {
  const row: Record<string, unknown> = {};
  const expected: Class[] = [];
  const build = (field: string, c: { cls: Class; listed: boolean }): Part => {
    row[field] = c.listed ? KEY : 'NOT-IN-THE-MAP';
    expected.push(c.listed ? c.cls : 'unknown');
    return { field, classMap: { [KEY]: c.cls } };
  };
  const spec: Spec = { wholeLine: build(f.wholeLine.field, w) };
  if (f.utility) spec.utilitySide = { official: build(f.utility.field, u) };
  if (f.home) spec.homeSide = { official: build(f.home.field, h) };
  return { spec, row, expected };
});

describe('classifyRecord overall non-lead', () => {
  it('Property 1: overall is non-lead if and only if every declared part is non-lead', () => {
    // **Validates: Requirements 5.2, 5.6, 5.7, 11.1**
    fc.assert(
      fc.property(cases, ({ spec, row, expected }) => {
        const r = classifyRecord(row, spec);
        const read: Class[] = [];
        if (r.wholeLine !== 'not-published') read.push(r.wholeLine.class);
        if (r.utilitySide !== 'not-published') read.push(officialClass(r.utilitySide));
        if (r.homeSide !== 'not-published') read.push(officialClass(r.homeSide));

        expect(read).toEqual(expected);
        expect(r.utilitySide === 'not-published').toBe(spec.utilitySide === undefined);
        expect(r.homeSide === 'not-published').toBe(spec.homeSide === undefined);
        expect(r.overall === 'non-lead').toBe(expected.every((c) => c === 'non-lead'));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

/** Most severe first, written out here so the test does not lean on the classifier's own list. */
const MOST_SEVERE_FIRST: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];
const rank = (c: Class): number => MOST_SEVERE_FIRST.indexOf(c);

describe('classifyRecord overall severity', () => {
  it('Property 2: overall is the most severe declared part', () => {
    // **Validates: Requirements 4.7, 4.8, 4.9, 5.1, 5.3, 5.4, 5.5, 5.9**
    fc.assert(
      fc.property(cases, ({ spec, row, expected }) => {
        const r = classifyRecord(row, spec);
        const wholeLine = expected[0] as Class;
        const worst = MOST_SEVERE_FIRST.find((c) => expected.includes(c));

        expect(r.wholeLine !== 'not-published' && r.wholeLine.class).toBe(wholeLine);
        expect(r.overall).toBe(worst);
        expect(rank(r.overall)).toBeLessThanOrEqual(rank(wholeLine));
        if (expected.includes('unknown') && !expected.some((c) => c === 'lead' || c === 'galvanized-requiring-replacement')) {
          expect(r.overall).toBe('unknown');
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

/** A part that is not the lead side: any class, and a row value that is listed, unlisted or missing. */
const otherPart = fc.record({
  cls: classValue,
  how: fc.constantFrom('listed', 'unlisted', 'missing'),
});

const leadCases = fc
  .tuple(plainFieldNames, fc.constantFrom('utilitySide', 'homeSide'), fc.boolean(), otherPart, otherPart, otherPart)
  .map(([f, leadKey, otherDeclared, whole, utility, home]) => {
    const row: Record<string, unknown> = {};
    const fill = (field: string, p: { cls: Class; how: string }): Part => {
      if (p.how === 'listed') row[field] = KEY;
      else if (p.how === 'unlisted') row[field] = 'NOT-IN-THE-MAP';
      return { field, classMap: { [KEY]: p.cls } };
    };
    const spec: Spec = { wholeLine: fill(f.wholeLine.field, whole) };
    // A side the generator left undeclared gets a fresh name that cannot collide with the other fields.
    const names = {
      utilitySide: f.utility?.field ?? `u_${f.wholeLine.field}`,
      homeSide: f.home?.field ?? `h_${f.wholeLine.field}`,
    };
    const otherKey = leadKey === 'utilitySide' ? 'homeSide' : 'utilitySide';
    row[names[leadKey]] = KEY;
    spec[leadKey] = { official: { field: names[leadKey], classMap: { [KEY]: 'lead' } } };
    if (otherDeclared) {
      spec[otherKey] = { official: fill(names[otherKey], otherKey === 'utilitySide' ? utility : home) };
    }
    return { spec, row, leadKey };
  });

describe('classifyRecord lead on any side', () => {
  it('Property 3: a side that reads lead makes overall lead, whatever the other parts hold', () => {
    // **Validates: Requirements 5.3, 11.2**
    fc.assert(
      fc.property(leadCases, ({ spec, row, leadKey }) => {
        const r = classifyRecord(row, spec);
        expect(sideClass(r[leadKey])).toBe('lead');
        expect(r.overall).toBe('lead');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

const RESERVED = new Set(['__proto__', 'constructor']);
/** For one part: a row value that is a listed key, any raw value, or no own property at all. */
const slot = (p: Part): fc.Arbitrary<{ present: boolean; value: unknown }> => {
  const keys = Object.keys(p.classMap);
  const value: fc.Arbitrary<unknown> =
    keys.length === 0 ? rawValue : fc.oneof({ weight: 3, arbitrary: fc.constantFrom(...keys) }, { weight: 2, arbitrary: rawValue });
  return fc.oneof(
    { weight: 4, arbitrary: value.map((v) => ({ present: true, value: v })) },
    { weight: 1, arbitrary: fc.constant({ present: false, value: undefined as unknown }) },
  );
};
const recordCases = officialFields
  .filter((f) => ![f.wholeLine.field, f.utility?.field, f.home?.field].some((n) => n !== undefined && RESERVED.has(n)))
  .chain((f) =>
    fc.tuple(slot(f.wholeLine), slot(f.utility ?? f.wholeLine), slot(f.home ?? f.wholeLine), fc.jsonValue()).map(([w, u, h, extra]) => {
      const row: Record<string, unknown> = {};
      const put = (field: string, s: { present: boolean; value: unknown }) => {
        if (s.present) row[field] = s.value;
      };
      put(f.wholeLine.field, w);
      if (f.utility) put(f.utility.field, u);
      if (f.home) put(f.home.field, h);
      return { fields: f, spec: toSpec(f), row, extra };
    }),
  );
describe('classifyRecord parts', () => {
  it('Property 8: each part is reported from its own map and the row', () => {
    // **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.10**
    fc.assert(
      fc.property(recordCases, ({ fields, spec, row, extra }) => {
        const r = classifyRecord(row, spec);
        const expectedPart = (part: Part) => {
          const own = Object.hasOwn(row, part.field);
          const raw = own ? row[part.field] : null;
          const cls = classify(raw, part.classMap);
          if (!own) expect(cls).toBe('unknown');
          return { field: part.field, role: 'official', raw, class: cls };
        };
        const checkSide = (part: Part | undefined, got: SideResult) => {
          if (part === undefined) {
            expect(got).toBe('not-published');
            return;
          }
          const p = expectedPart(part);
          expect(got).toEqual({ class: p.class, parts: [p] });
        };
        expect(r.wholeLine).toEqual(expectedPart(fields.wholeLine));
        checkSide(fields.utility, r.utilitySide);
        checkSide(fields.home, r.homeSide);

        const viaDefine: Record<string, unknown> = { ...row };
        Object.defineProperty(viaDefine, '__proto__', { value: extra, enumerable: true, configurable: true, writable: true });
        Object.defineProperty(viaDefine, 'constructor', { value: extra, enumerable: true, configurable: true, writable: true });
        expect(classifyRecord(viaDefine, spec)).toEqual(r);

        const viaJson = JSON.parse(JSON.stringify(row).slice(0, -1) + (Object.keys(row).length ? ',' : '') +
          `"__proto__":${JSON.stringify(extra)},"constructor":${JSON.stringify(extra)}}`) as Record<string, unknown>;
        expect(Object.hasOwn(viaJson, '__proto__')).toBe(true);
        expect(classifyRecord(viaJson, spec)).toEqual(r);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

const notAnObject: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.array(fc.anything()),
  fc.string(),
  fc.double(),
  fc.integer(),
  fc.boolean(),
  fc.bigInt(),
  fc.string().map((d) => Symbol(d)),
);

describe('classifyRecord rows that are not objects', () => {
  it('Property 9: a row that is not an object has no class', () => {
    // **Validates: Requirements 4.11**
    fc.assert(
      fc.property(officialFields, notAnObject, (f, row) => {
        const spec = toSpec(f);

        let result: unknown = 'not-called';
        let thrown: unknown;
        try {
          result = classifyRecord(row as Record<string, unknown>, spec);
        } catch (e) {
          thrown = e;
        }
        expect(thrown).toBeInstanceOf(TypeError);
        expect(result).toBe('not-called');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
