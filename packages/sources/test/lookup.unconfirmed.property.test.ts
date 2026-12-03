// Does not cover Feed error handling or the transport limits.
// Every address here is generated at run time. No street address is stored in this file.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detroitSpec, lookup } from '../src/index.js';
import { classifyRecord, SEVERITY_ORDER } from '../src/classify.js';
import { unconfirmedIsMoreSevere } from '../src/confirm.js';
import type { Class, Part } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, type GeneratedMatch } from './helpers/generators.js';
import { homeIsReadable, rowLineAt, lettersFor } from './helpers/homeRows.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// A home whose suffix cannot be read keeps no row, so these properties draw readable homes only.
const readableMatch = geocoderMatch.filter((m) => homeIsReadable(m.matchedAddress));

type Kind = 'kept' | 'other' | 'null' | 'empty' | 'zero' | 'two';
type Row = Record<string, unknown>;

interface RowPlan {
  kind: Kind;
  whole: Class;
  utility: Class;
  home: Class;
  pick: number;
}

const spec = detroitSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;
const UNCONFIRMED: readonly Kind[] = ['null', 'empty', 'zero', 'two'];

// Detroit publishes each side as one raise-only part.
const sideParts = (): [Part, Part] => {
  const utility = spec.utilitySide?.raiseOnly?.[0];
  const home = spec.homeSide?.raiseOnly?.[0];
  if (!utility || !home) throw new Error('the Detroit spec declares both sides');
  return [utility, home];
};

const wholePart = (): Part => {
  if (!spec.wholeLine) throw new Error('the Detroit spec declares a whole-line part');
  return spec.wholeLine;
};

// A class with no key in the part's map is written as an unlisted marker, which reads unknown.
const rawFor = (part: Part, cls: Class, pick: number, marker: string): string => {
  const keys = Object.keys(part.classMap).filter((k) => part.classMap[k] === cls);
  return keys.length === 0 ? marker : keys[pick % keys.length]!;
};

const rowFor = (plan: RowPlan, index: number): Row => {
  const [utility, home] = sideParts();
  // Kept rows share one marker so dropping other rows does not change a kept row's text.
  const tag = plan.kind === 'kept' ? 'MARK-kept' : `MARK-${index}`;
  return {
    [wholePart().field]: rawFor(wholePart(), plan.whole, plan.pick, `${tag}-whole`),
    [utility.field]: rawFor(utility, plan.utility, plan.pick, `${tag}-utility`),
    [home.field]: rawFor(home, plan.home, plan.pick, `${tag}-home`),
  };
};

const rank = (cls: Class): number => SEVERITY_ORDER.indexOf(cls);
// The whole-line class is the base. A side can only raise it: lead always, galvanized only over unknown.
const overallOf = (plan: RowPlan): Class => {
  const sides = [plan.utility, plan.home];
  if (plan.whole === 'lead' || sides.includes('lead')) return 'lead';
  if (plan.whole === 'unknown' && sides.includes('galvanized-requiring-replacement')) {
    return 'galvanized-requiring-replacement';
  }
  return plan.whole;
};

const anyClass = fc.constantFrom<Class>(...SEVERITY_ORDER);
const pickIndex = fc.nat({ max: 20 });

const rowPlan: fc.Arbitrary<RowPlan> = fc.record({
  kind: fc.constantFrom<Kind>('kept', 'kept', 'other', 'null', 'empty', 'zero', 'two'),
  whole: anyClass,
  utility: anyClass,
  home: anyClass,
  pick: pickIndex,
});

async function run(visitor: GeneratedMatch, typed: string, rows: RowPlan[]) {
  const addresses = rows.map((row, i) =>
    row.kind === 'null' ? null : row.kind === 'empty' ? '' : rowLineAt(visitor.matchedAddress, i),
  );
  const kindByInput = new Map<string, Kind>();
  addresses.forEach((address, i) => {
    if (address) {
      kindByInput.set(
        `${address}, ${spec.locality.city}, ${spec.locality.state} ${visitor.addressComponents.zip}`,
        rows[i]!.kind,
      );
    }
  });

  const fake = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const asked = url.searchParams.get('address') ?? '';
      if (asked === typed) return { json: { result: { addressMatches: [visitor] } } };
      const kind = kindByInput.get(asked);
      if (kind === undefined) return undefined;
      const other: GeneratedMatch = { ...visitor, matchedAddress: `${visitor.matchedAddress}X` };
      const matches =
        kind === 'kept' ? [visitor] : kind === 'other' ? [other] : kind === 'two' ? [visitor, visitor] : [];
      return { json: { result: { addressMatches: matches } } };
    }
    if (url.host === FEED_HOST) {
      const features = rows.map((row, i) => ({
        attributes: { OBJECTID: i + 1, [spec.addressField]: addresses[i], ...rowFor(row, i) },
      }));
      return { json: { features } };
    }
    return undefined;
  });

  return lookup(spec, typed, { fetch: fake.fetch });
}

describe('lookup with unconfirmed candidates', () => {
  it('a more severe unconfirmed candidate gives could-not-confirm-unique-match', async () => {
    // Feature: core-slice, Property 22: A more severe unconfirmed candidate prevents an answer
    // **Validates: Requirements 8.9, 8.10, 15.11**
    await fc.assert(
      fc.asyncProperty(
        readableMatch,
        fc.array(rowPlan, { minLength: 1, maxLength: 5 }),
        async (visitor, rows) => {
          // The visitor types the Geocoder's own line, so the candidate step runs.
          const typed = visitor.matchedAddress;
          const kept = rows.filter((r) => r.kind === 'kept');
          const unconfirmed = rows.filter((r) => UNCONFIRMED.includes(r.kind));
          const result = await run(visitor, typed, rows);

          if (kept.length === 0) {
            // A row that could not be confirmed stops a no-match, because that row may be the home.
            expect(result).toEqual({
              state: unconfirmed.length > 0 ? 'could-not-confirm-unique-match' : 'no-exact-match',
            });
            return;
          }

          const worstKept = Math.min(...kept.map((r) => rank(overallOf(r))));
          const worstUnconfirmed = Math.min(...unconfirmed.map((r) => rank(overallOf(r))));
          if (unconfirmed.length > 0 && worstUnconfirmed < worstKept) {
            expect(result).toEqual({ state: 'could-not-confirm-unique-match' });
            expect(Object.keys(result)).toEqual(['state']);
            return;
          }

          expect(result.state).toBe('answer');
          if (result.state !== 'answer') return;
          expect(result.recordCount).toBe(kept.length);
          expect(result.class).toBe(SEVERITY_ORDER[worstKept]);

          const without = await run(
            visitor,
            typed,
            rows.filter((r) => !UNCONFIRMED.includes(r.kind)),
          );
          expect(result).toEqual(without);

          const text = JSON.stringify(result);
          rows.forEach((row, i) => {
            if (row.kind !== 'kept') expect(text).not.toContain(`MARK-${i}-`);
          });
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);

  it('Property 11: unconfirmedIsMoreSevere is true iff both lists are non-empty and the unconfirmed worst is strictly more severe', () => {
    // Feature: classifier, Property 11: An unconfirmed row that is more severe blocks the answer
    // **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 11.8**
    const plans = fc.array(fc.record({ whole: anyClass, utility: anyClass, home: anyClass, pick: pickIndex }), {
      maxLength: 6,
    });
    fc.assert(
      fc.property(plans, plans, (keptPlans, unconfirmedPlans) => {
        const toRows = (list: typeof keptPlans, offset: number): Row[] =>
          list.map((p, i) => rowFor({ kind: 'kept', ...p }, offset + i));
        const kept = toRows(keptPlans, 0);
        const unconfirmed = toRows(unconfirmedPlans, 100);
        const worst = (list: Row[]): number => Math.min(...list.map((r) => rank(classifyRecord(r, spec).overall)));

        const expected = kept.length > 0 && unconfirmed.length > 0 && worst(unconfirmed) < worst(kept);
        expect(unconfirmedIsMoreSevere(spec, { kept, unconfirmed, verdicts: [] })).toBe(expected);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 11: an unconfirmed row with home side PB beside an all non-lead confirmed row gives no class', async () => {
    // Feature: classifier, Property 11: An unconfirmed row that is more severe blocks the answer
    // **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 11.8**
    const unconfirmedKind = fc.constantFrom<Kind>(...UNCONFIRMED);
    await fc.assert(
      fc.asyncProperty(
        readableMatch,
        unconfirmedKind,
        anyClass,
        anyClass,
        pickIndex,
        fc.boolean(),
        async (visitor, kind, whole, utility, pick, unconfirmedFirst) => {
          // The visitor types the Geocoder's own line, so the candidate step runs.
          const typed = visitor.matchedAddress;
          const homePb = spec.homeSide?.raiseOnly?.[0]?.classMap['PB'];
          expect(homePb).toBe('lead');
          // pick 0 selects the first lead key, which is PB in the Detroit map.
          const blocked: RowPlan = { kind, whole, utility, home: 'lead', pick: 0 };
          const confirmed: RowPlan = {
            kind: 'kept',
            whole: 'non-lead',
            utility: 'non-lead',
            home: 'non-lead',
            pick,
          };
          const rows = unconfirmedFirst ? [blocked, confirmed] : [confirmed, blocked];
          expect(rowFor(blocked, 0)[sideParts()[1].field]).toBe('PB');

          const result = await run(visitor, typed, rows);
          expect(result).toEqual({ state: 'could-not-confirm-unique-match' });
          expect(result).not.toHaveProperty('class');
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
