// Does not cover other raise-only values, side display classes, or any fetch or lookup path.
// Covers the base, the never-milder rule and the raise-only lead and galvanized rules in classifyRecord.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { classify, classifyRecord, engineKeyFor, SEVERITY_ORDER } from '../src/classify.js';
import { hedgedLead, namesGalvanized, namesLead } from '../src/leadWord.js';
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

// A raise-only value is also read by its words, whether or not its class map lists it. Official parts never are.
// A hedged lead name reads as unknown and adds no class.
function raiseClassesOf(row: Record<string, unknown>, parts: readonly Part[]): Class[] {
  const out: Class[] = [];
  for (const p of parts) {
    const raw = row[p.field];
    out.push(classify(raw, p.classMap));
    const key = engineKeyFor(raw);
    if (key === null || hedgedLead(key)) continue;
    if (namesLead(key)) out.push('lead');
    else if (namesGalvanized(key)) out.push('galvanized-requiring-replacement');
  }
  return out;
}

function isHedged(row: Record<string, unknown>, parts: readonly Part[]): boolean {
  return parts.some((p) => {
    const key = engineKeyFor(row[p.field]);
    return key !== null && hedgedLead(key);
  });
}

function raiseRule(base: Class, raise: readonly Class[], hedged: boolean): Class {
  if (raise.includes('lead')) return 'lead';
  if (base === 'unknown' && raise.includes('galvanized-requiring-replacement')) {
    return 'galvanized-requiring-replacement';
  }
  if (hedged && base === 'non-lead') return 'unknown';
  return base;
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
        const parts = raiseOnlyParts(spec);
        expect(result.overall).toBe(raiseRule(result.base, raiseClassesOf(row, parts), isHedged(row, parts)));
        if (result.base === 'unknown') {
          expect(rank(result.overall)).toBeLessThanOrEqual(rank('galvanized-requiring-replacement'));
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
        const changed = { ...row, [target.field]: value };
        const parts = raiseOnlyParts(spec);
        const expected = raiseRule(base, raiseClassesOf(changed, parts), isHedged(changed, parts));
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
        // A raise-only value outside its class map is also read by its words, so "PB" counts as lead here too.
        const raiseLead = raiseClassesOf(row, raiseOnlyParts(spec)).includes('lead');
        const hedged = isHedged(row, raiseOnlyParts(spec));

        const result = classifyRecord(row, spec);
        if (result.overall === 'non-lead') expect(bothNonLead).toBe(true);
        if (!bothNonLead) expect(result.overall).not.toBe('non-lead');
        if (bothNonLead && !raiseLead && !hedged) expect(result.overall).toBe('non-lead');
        if (bothNonLead && !raiseLead && hedged) expect(result.overall).toBe('unknown');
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
        const raiseClasses = raiseClassesOf(changed, raiseOnlyParts(spec));
        expect(after.base).toBe(mostSevere(officialClasses));
        expect(after.overall).toBe(raiseRule(after.base, raiseClasses, isHedged(changed, raiseOnlyParts(spec))));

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
