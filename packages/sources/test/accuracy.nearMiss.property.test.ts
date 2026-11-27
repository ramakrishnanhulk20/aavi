// Does not cover the shape of each form, the verdict rule, the report text, the visitor's pick, the file
// writing, or any real network call: the Feed draw and the matcher are scripted. The form builder and
// runAccuracy are the real code. Every address is joined from parts at run time, so no home address is written here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

const script = vi.hoisted(() => ({
  matchAddress: vi.fn(),
  querySampleSpace: vi.fn(),
  queryRowAt: vi.fn(),
  queryRowById: vi.fn(),
}));

vi.mock('../src/lookup.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lookup.js')>()),
  matchAddress: script.matchAddress,
}));
vi.mock('../src/feed.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/feed.js')>()),
  querySampleSpace: script.querySampleSpace,
  queryRowAt: script.queryRowAt,
  queryRowById: script.queryRowById,
}));

import { buildNearMissForms, runAccuracy } from '../scripts/accuracy.js';
import { rowAddress } from '../src/address.js';
import { ROW_ID_PROPERTY, rowIdOf, type FeedRow } from '../src/feed.js';
import { detroitSpec } from '../src/index.js';
import type { GeocoderMatch } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

function fixture(name: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));
}

const recorded: GeocoderMatch = fixture('geocode-2-woodward.json').result.addressMatches[0];
const recordedRow: Record<string, unknown> = fixture('feed-candidates-2-woodward.json').features[0].attributes;

const STREETS = ['Alder', 'Birch', 'Cedar', 'Dune', 'Elm', 'Fir', 'Gum', 'Holly', 'Ivy', 'Juniper', 'Kelp', 'Larch', 'Maple', 'Nut'];
const FORM_REPLY = ['hit', 'nothing', 'other-id', 'choices', 'confirm'] as const;
type FormReply = (typeof FORM_REPLY)[number];

type RowPlan = {
  number: number;
  directional: string | null;
  suffix: string | null;
  same: boolean;
  replies: FormReply[];
};

const rowPlan: fc.Arbitrary<RowPlan> = fc.record({
  number: fc.integer({ min: 1, max: 9999 }),
  directional: fc.constantFrom<string | null>(null, 'N', 'S', 'E', 'W'),
  suffix: fc.constantFrom<string | null>(null, 'St', 'Ave', 'Rd'),
  same: fc.boolean(),
  replies: fc.array(fc.constantFrom(...FORM_REPLY), { minLength: 5, maxLength: 5 }),
});

const plans = fc.array(rowPlan, { minLength: 1, maxLength: 14 });

const addressOf = (plan: RowPlan, index: number): string =>
  [String(plan.number), plan.directional, STREETS[index], plan.suffix].filter((p): p is string => p !== null).join(' ');

const matched = (kept: FeedRow[]) => ({
  state: 'matched',
  matchedAddress: recorded.matchedAddress,
  kept,
  diagnostics: {
    candidateCount: kept.length,
    keptCount: kept.length,
    unconfirmedCount: 0,
    candidates: kept.map((row) => ({ rowId: rowIdOf(row) ?? '', verdict: 'keep', addressText: rowAddress(detroitSpec, row) ?? '' })),
  },
});

async function play(list: RowPlan[]) {
  const rows: FeedRow[] = list.map((plan, i) => ({
    ...recordedRow,
    PROPERTYADDRESS: addressOf(plan, i),
    [ROW_ID_PROPERTY]: String(100 + i),
  }));
  const strangers: FeedRow[] = rows.map((row, i) => ({ ...row, [ROW_ID_PROPERTY]: String(900 + i) }));

  // Every typed text the matcher may be asked for, keyed by its address part, with the reply it gets.
  const byText = new Map<string, { index: number; form: number | null }>();
  list.forEach((plan, i) => {
    byText.set(addressOf(plan, i), { index: i, form: null });
    buildNearMissForms(addressOf(plan, i)).forEach((form, f) => byText.set(form, { index: i, form: f }));
  });

  const looked: string[] = [];
  const drawOrder: number[] = [];
  script.matchAddress.mockReset();
  script.querySampleSpace.mockReset();
  script.queryRowAt.mockReset();
  script.queryRowById.mockReset();
  script.queryRowById.mockResolvedValue({ kind: 'none' });
  script.querySampleSpace.mockResolvedValue({ kind: 'space', size: list.length, first: 0 });
  script.queryRowAt.mockImplementation(async (_spec: unknown, index: number) => {
    drawOrder.push(index);
    return { kind: 'row', row: rows[index] };
  });
  script.matchAddress.mockImplementation(async (_spec: unknown, typed: string) => {
    const key = typed.split(',')[0] as string;
    looked.push(key);
    const hit = byText.get(key);
    if (hit === undefined) throw new Error('the matcher was asked for a text the test never built');
    const plan = list[hit.index] as RowPlan;
    if (hit.form === null) return matched([(plan.same ? rows : strangers)[hit.index] as FeedRow]);
    const reply = plan.replies[hit.form] as FormReply;
    if (reply === 'hit') return matched([rows[hit.index] as FeedRow]);
    if (reply === 'other-id') return matched([strangers[hit.index] as FeedRow]);
    if (reply === 'confirm') return { state: 'confirm-address', choices: [key] };
    if (reply === 'choices') return { state: 'more-than-one-address', choices: [key, key] };
    return { state: 'address-not-found' };
  });

  const lines: string[] = [];
  const counts = await runAccuracy(detroitSpec, list.length, { randomInt: () => 0 }, undefined, (l) => lines.push(l));
  return { counts, looked, drawOrder, list, lines };
}

// **Validates: Requirements 7.1, 7.2, 7.4, 7.5, 7.6, 7.7**
describe('Property 11: near-miss lookups are tried, capped, and counted only on a true re-match', () => {
  it('checks only the first ten Same_Record rows, tries each built form, and counts only a form that holds the sampled id', async () => {
    await fc.assert(
      fc.asyncProperty(plans, async (list) => {
        const { counts, looked, drawOrder, lines } = await play(list);
        expect(lines).toHaveLength(counts.wrongRecord);

        const checked = drawOrder.filter((i) => (list[i] as RowPlan).same).slice(0, 10);
        let tried = 0;
        let hits = 0;
        let shown = 0;
        const expectedForms: string[] = [];
        for (const i of checked) {
          const plan = list[i] as RowPlan;
          const forms = buildNearMissForms(addressOf(plan, i));
          expect(forms.length).toBeLessThanOrEqual(5);
          tried += forms.length;
          forms.forEach((form, f) => {
            expectedForms.push(form);
            if (plan.replies[f] === 'hit') hits += 1;
            if (plan.replies[f] === 'choices' || plan.replies[f] === 'confirm') shown += 1;
          });
        }

        expect(counts.sameRecord).toBe(list.filter((p) => p.same).length);
        expect(counts.nearMissTried).toBe(tried);
        expect(counts.nearMissMatched).toBe(hits);
        expect(counts.nearMissShownForConfirmation).toBe(shown);
        expect(counts.nearMissMatched + counts.nearMissShownForConfirmation).toBeLessThanOrEqual(counts.nearMissTried);

        // The forms looked up are exactly the forms of the checked rows, and none is a row's own address.
        const ownTexts = new Set(list.map((p, i) => addressOf(p, i)));
        const formLookups = looked.filter((text) => !ownTexts.has(text));
        expect([...formLookups].sort()).toEqual([...expectedForms].sort());
        expect(looked.length).toBe(list.length + tried);
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
