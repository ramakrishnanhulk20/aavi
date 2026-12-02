// Does not cover other raise-only values, side display classes, or any fetch or lookup path.
// Covers the base, the never-milder rule and the raise-only lead and galvanized rules in classifyRecord.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classify, classifyRecord, SEVERITY_ORDER } from '../src/classify.js';
import type { Class, Part, SourceSpec } from '../src/types.js';
import { feedRow, sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const rank = (c: Class): number => SEVERITY_ORDER.indexOf(c);

function officialParts(spec: SourceSpec): Part[] {
  return [spec.wholeLine, spec.utilitySide?.official, spec.homeSide?.official].filter(
    (p): p is Part => p !== undefined,
  );
}

const specAndRow = sourceSpec.chain((spec) => feedRow(spec).map((row) => ({ spec, row })));

describe('base and never-milder rule', () => {
  // Feature: source-shapes, Property 1: Base is the most severe official class and the answer is never milder
  // **Validates: Requirements 3.1, 3.6, 12.1**
  it('Property 1: Base is the most severe official class and the answer is never milder', () => {
    fc.assert(
      fc.property(specAndRow, ({ spec, row }) => {
        const officials = officialParts(spec);
        expect(officials.length).toBeGreaterThan(0);

        const classes = officials.map((p) => classify(row[p.field], p.classMap));
        const expectedBase = SEVERITY_ORDER.find((c) => classes.includes(c));

        const result = classifyRecord(row, spec);
        expect(result.base).toBe(expectedBase);
        for (const c of classes) {
          expect(rank(result.overall)).toBeLessThanOrEqual(rank(c));
        }
        expect(rank(result.overall)).toBeLessThanOrEqual(rank(result.base));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

function raiseOnlyParts(spec: SourceSpec): Part[] {
  return [...(spec.utilitySide?.raiseOnly ?? []), ...(spec.homeSide?.raiseOnly ?? [])];
}

describe('raise-only lead', () => {
  // Feature: source-shapes, Property 2: A raise-only lead makes the answer lead
  // **Validates: Requirements 3.2, 12.2**
  it('Property 2: A raise-only lead makes the answer lead', () => {
    const withRaise = sourceSpec.filter((s) => raiseOnlyParts(s).length > 0);
    const input = withRaise.chain((spec) =>
      fc.tuple(feedRow(spec), fc.nat(), fc.boolean()).map(([row, pick, extra]) => {
        const target = raiseOnlyParts(spec)[pick % raiseOnlyParts(spec).length]!;
        const fixed: SourceSpec = JSON.parse(JSON.stringify(spec));
        for (const side of [fixed.utilitySide, fixed.homeSide]) {
          for (const p of side?.raiseOnly ?? []) {
            // The JSON copy is mutable even though Part types its map as read-only.
            if (p.field === target.field) (p.classMap as Record<string, Class>)['LEADKEY'] = 'lead';
          }
        }
        return { spec: fixed, row: { ...row, [target.field]: extra ? ' LEADKEY\n' : 'LEADKEY' } };
      }),
    );
    fc.assert(
      fc.property(input, ({ spec, row }) => {
        const result = classifyRecord(row, spec);
        expect(result.overall).toBe('lead');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('raise-only galvanized', () => {
  // Feature: source-shapes, Property 3: A raise-only galvanized value raises only an unknown base
  // **Validates: Requirements 3.3, 3.4, 12.3**
  it('Property 3: A raise-only galvanized value raises only an unknown base', () => {
    const withRaise = sourceSpec.filter((s) => raiseOnlyParts(s).length > 0);
    const input = withRaise.chain((spec) =>
      fc.tuple(feedRow(spec), fc.nat(), fc.boolean()).map(([row, pick, extra]) => {
        const target = raiseOnlyParts(spec)[pick % raiseOnlyParts(spec).length]!;
        const fixed: SourceSpec = JSON.parse(JSON.stringify(spec));
        for (const side of [fixed.utilitySide, fixed.homeSide]) {
          for (const p of side?.raiseOnly ?? []) {
            const map = p.classMap as Record<string, Class>;
            for (const key of Object.keys(map)) {
              if (map[key] === 'lead') delete map[key];
            }
            if (p.field === target.field) map['GALVKEY'] = 'galvanized-requiring-replacement';
          }
        }
        return { spec: fixed, row: { ...row, [target.field]: extra ? ' GALVKEY\n' : 'GALVKEY' } };
      }),
    );
    fc.assert(
      fc.property(input, ({ spec, row }) => {
        for (const p of raiseOnlyParts(spec)) {
          expect(classify(row[p.field], p.classMap)).not.toBe('lead');
        }
        const result = classifyRecord(row, spec);
        if (result.base === 'unknown') {
          expect(result.overall).toBe('galvanized-requiring-replacement');
        } else {
          expect(result.overall).toBe(result.base);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('other raise-only values', () => {
  // Feature: source-shapes, Property 4: Other raise-only values change nothing
  // **Validates: Requirements 3.5, 12.4**
  it('Property 4: Other raise-only values change nothing', () => {
    const withRaise = sourceSpec.filter((s) => raiseOnlyParts(s).length > 0);
    const input = withRaise.chain((spec) =>
      fc.tuple(feedRow(spec), fc.nat()).chain(([row, pick]) => {
        const parts = raiseOnlyParts(spec);
        const target = parts[pick % parts.length]!;
        const listed = Object.entries(target.classMap)
          .filter(([, c]) => c === 'non-lead' || c === 'unknown')
          .map(([k]) => k);
        const candidates: fc.Arbitrary<unknown>[] = [
          fc.constantFrom('', ' ', '\t', 'Err:508', '#REF!', 'un?known', 'NaN', 'constructor', '__proto__'),
          fc.string({ maxLength: 20 }),
          fc.integer(),
          fc.double(),
          fc.constantFrom(null, true, false, -0),
        ];
        if (listed.length > 0) candidates.push(fc.constantFrom(...listed));
        const replacement = fc
          .oneof(...candidates)
          .filter((v) => {
            const c = classify(v, target.classMap);
            return c !== 'lead' && c !== 'galvanized-requiring-replacement';
          });
        return replacement.map((value) => ({ spec, row, target, value }));
      }),
    );
    fc.assert(
      fc.property(input, ({ spec, row, target, value }) => {
        const officialClasses = officialParts(spec).map((p) => classify(row[p.field], p.classMap));
        const base = SEVERITY_ORDER.find((c) => officialClasses.includes(c))!;
        const others = raiseOnlyParts(spec)
          .filter((p) => p.field !== target.field)
          .map((p) => classify(row[p.field], p.classMap));
        let expected: Class = base;
        if (others.includes('lead')) expected = 'lead';
        else if (base === 'unknown' && others.includes('galvanized-requiring-replacement')) {
          expected = 'galvanized-requiring-replacement';
        }

        const changed = { ...row, [target.field]: value };
        expect(classifyRecord(changed, spec).overall).toBe(expected);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('specs without a whole-line class', () => {
  // Feature: source-shapes, Property 5: Without a whole-line class, non-lead needs both side officials non-lead
  // **Validates: Requirements 3.7, 12.5**
  it('Property 5: Without a whole-line class, non-lead needs both side officials non-lead', () => {
    const noWhole = sourceSpec.filter((s) => s.wholeLine === undefined);
    const pickValue = (p: Part): fc.Arbitrary<unknown> => {
      const keys = Object.keys(p.classMap);
      return keys.length > 0 ? fc.oneof(fc.constantFrom(...keys), fc.string({ maxLength: 8 })) : fc.string({ maxLength: 8 });
    };
    const input = noWhole.chain((spec) =>
      feedRow(spec).chain((row) => {
        const parts = [...officialParts(spec), ...raiseOnlyParts(spec)];
        return fc.tuple(...parts.map(pickValue)).map((values) => {
          const filled: Record<string, unknown> = { ...row };
          parts.forEach((p, i) => {
            filled[p.field] = values[i];
          });
          return { spec, row: filled };
        });
      }),
    );
    fc.assert(
      fc.property(input, ({ spec, row }) => {
        const officials = officialParts(spec);
        expect(officials.length).toBe(2);
        const bothNonLead = officials.every((p) => classify(row[p.field], p.classMap) === 'non-lead');
        const raiseLead = raiseOnlyParts(spec).some((p) => classify(row[p.field], p.classMap) === 'lead');

        const result = classifyRecord(row, spec);
        if (result.overall === 'non-lead') expect(bothNonLead).toBe(true);
        if (!bothNonLead) expect(result.overall).not.toBe('non-lead');
        if (bothNonLead && !raiseLead) expect(result.overall).toBe('non-lead');
        if (bothNonLead && raiseLead) expect(result.overall).toBe('lead');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('side display classes and undeclared sides', () => {
  const rawAny: fc.Arbitrary<unknown> = fc.oneof(
    fc.string({ maxLength: 12 }),
    fc.integer(),
    fc.constantFrom(null, true, -0, 'Err:508', '#REF!', ''),
  );
  const mostSevere = (cs: Class[]): Class => SEVERITY_ORDER.find((c) => cs.includes(c))!;
  const raiseRule = (base: Class, raise: Class[]): Class => {
    if (raise.includes('lead')) return 'lead';
    if (base === 'unknown' && raise.includes('galvanized-requiring-replacement')) {
      return 'galvanized-requiring-replacement';
    }
    return base;
  };

  // Feature: source-shapes, Property 6: Side display classes never feed the base, and an undeclared side is not counted
  // **Validates: Requirements 3.8, 4.7, 4.8**
  it('Property 6: Side display classes never feed the base, and an undeclared side is not counted', () => {
    const input = specAndRow.chain(({ spec, row }) => {
      const sideOf = [spec.utilitySide, spec.homeSide];
      const raiseOnlySides = sideOf.filter((s) => s && !s.official && (s.raiseOnly?.length ?? 0) > 0);
      const edited = raiseOnlySides.flatMap((s) => s!.raiseOnly!);
      return fc
        .array(rawAny, { minLength: edited.length, maxLength: edited.length })
        .map((values) => ({ spec, row, edited, values }));
    });
    fc.assert(
      fc.property(input, ({ spec, row, edited, values }) => {
        const changed: Record<string, unknown> = { ...row };
        edited.forEach((p, i) => {
          changed[p.field] = values[i];
        });

        const before = classifyRecord(row, spec);
        const after = classifyRecord(changed, spec);
        expect(after.base).toBe(before.base);

        const officialClasses = officialParts(spec).map((p) => classify(changed[p.field], p.classMap));
        const raiseClasses = raiseOnlyParts(spec).map((p) => classify(changed[p.field], p.classMap));
        expect(after.base).toBe(mostSevere(officialClasses));
        expect(after.overall).toBe(raiseRule(after.base, raiseClasses));

        const sides: [typeof spec.utilitySide, typeof after.utilitySide][] = [
          [spec.utilitySide, after.utilitySide],
          [spec.homeSide, after.homeSide],
        ];
        for (const [declared, result] of sides) {
          const hasParts = declared && (declared.official || (declared.raiseOnly?.length ?? 0) > 0);
          if (!hasParts) {
            expect(result).toBe('not-published');
            continue;
          }
          expect(result).not.toBe('not-published');
          if (declared.official === undefined && typeof result === 'object') {
            // A side with no official part has no class of its own. Its raise-only values stay in parts.
            expect(result.class).toBeNull();
            expect(result.parts.map((p) => p.field)).toEqual((declared.raiseOnly ?? []).map((p) => p.field));
          }
        }

        if (spec.wholeLine) {
          const wholeClass = classify(changed[spec.wholeLine.field], spec.wholeLine.classMap);
          const others = [spec.utilitySide, spec.homeSide].flatMap((s) => (s?.official ? [s.official] : []));
          const expectedBase = mostSevere([wholeClass, ...others.map((p) => classify(changed[p.field], p.classMap))]);
          expect(after.base).toBe(expectedBase);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
