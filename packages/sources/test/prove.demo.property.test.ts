// Does not cover the nine source blocks, the live servers, the printed detail lines of an answer, the entry-point check or the compiled script.
// The demo homes may be family homes, so their replies are made in memory from the recorded Woodward ones and nothing for them is written to a file.
// Every address is built from its parts so no address-shaped literal appears here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEMO, buildingAddress } from '../scripts/buildings.js';
import { runDemo } from '../scripts/prove.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import type { Scripted } from './helpers/fakeFetch.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const ROOT = fileURLToPath(new URL('./fixtures/', import.meta.url));

type Json = any;

type Outcome = 'ok' | 'no-answer' | 'wrong-class' | 'throws';

const OUTCOMES: Outcome[] = ['ok', 'no-answer', 'wrong-class', 'throws'];

const CITY_CLASS: Record<string, string> = { lead: 'Lead', unknown: 'Lead Status Unknown' };
const OTHER_CLASS: Record<string, string> = { lead: 'Lead Status Unknown', unknown: 'Lead' };

function read(file: string): Json {
  return JSON.parse(readFileSync(`${ROOT}${file}`, 'utf8'));
}

function normalized(address: string): string {
  return address.toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ').trim();
}

function rowAddressOf(entry: (typeof DEMO)[number]): string {
  const words = entry.typedStreet.toUpperCase().split(' ');
  const named = words.slice(0, -1);
  const direction = named.length > 1 ? (named[0] ?? '') : '';
  return `${entry.number} ${[direction, entry.word].filter((w) => w !== '').join(' ')}`;
}

// One replay per plan: the plan says what each demo entry's lookup does.
function replay(plan: Outcome[]) {
  const woodward = read('geocode-2-woodward.json');
  const header = read('feed-candidates-2-woodward.json');
  const geocodes = new Map<string, Json>();
  const rows = new Map<string, Json>();
  const typed = new Map<string, Outcome>();
  DEMO.forEach((entry, index) => {
    const words = entry.typedStreet.toUpperCase().split(' ');
    const named = words.slice(0, -1);
    const direction = named.length > 1 ? (named[0] ?? '') : '';
    const zip = entry.tail.slice(-5);
    const rowAddress = rowAddressOf(entry);
    const body = structuredClone(woodward);
    const match = body.result.addressMatches[0];
    match.matchedAddress = `${entry.number} ${entry.typedStreet.toUpperCase()}, DETROIT, MI, ${zip}`;
    match.addressComponents = {
      ...match.addressComponents,
      zip,
      streetName: entry.word,
      preDirection: direction,
      suffixType: words.at(-1) ?? '',
      fromAddress: entry.number,
      toAddress: entry.number,
    };
    geocodes.set(normalized(buildingAddress(entry)), body);
    geocodes.set(normalized(`${rowAddress}, Detroit, MI ${zip}`), body);
    typed.set(normalized(buildingAddress(entry)), plan[index] ?? 'ok');
    const cityClass = (plan[index] === 'wrong-class' ? OTHER_CLASS : CITY_CLASS)[entry.expectedClass];
    rows.set(entry.word, {
      ...header,
      features: [
        {
          attributes: {
            OBJECTID: 900_000 + index,
            PROPERTYADDRESS: rowAddress,
            FEDERALCLASSIFICATION: cityClass,
            PUBLICMATERIAL: null,
            PRIVATEMATERIAL: null,
          },
        },
      ],
    });
  });

  return createFakeFetch((url): Scripted | undefined => {
    if (url.hostname === 'geocoding.geo.census.gov') {
      const input = normalized(url.searchParams.get('address') ?? '');
      const outcome = typed.get(input);
      if (outcome === 'no-answer') return { fault: 'server-error' };
      if (outcome === 'throws') return { fault: 'throw' };
      const found = geocodes.get(input);
      return found === undefined ? undefined : { json: found };
    }
    if (url.pathname.endsWith('/query') && url.searchParams.has('outFields')) {
      const where = url.searchParams.get('where') ?? '';
      for (const [word, body] of rows) if (where.includes(word)) return { json: body };
    }
    return undefined;
  });
}

const FIXED_KINDS = new Set(['no-spec', 'non-answer', 'wrong-class', 'unexpected']);

describe('Property 18: the demo block passes and fails exactly as the lookup outcomes dictate', () => {
  /** Validates: Requirements 15.2, 15.3, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10 */
  it('passes only when every entry answers with its expected class, runs every entry, and never throws', async () => {
    const planArb = fc.array(fc.constantFrom(...OUTCOMES), { minLength: DEMO.length, maxLength: DEMO.length });
    await fc.assert(
      fc.asyncProperty(planArb, async (plan) => {
        const fake = replay(plan);
        const out: string[] = [];
        const pass = await runDemo({ out: (l) => out.push(l), err: () => undefined }, { fetch: fake.fetch });

        const allOk = plan.every((p) => p === 'ok');
        expect(pass).toBe(allOk);
        expect(out.at(-1)).toBe(allOk ? 'demo: pass' : 'demo: fail');

        plan.forEach((outcome, index) => {
          const label = `demo ${index + 1}`;
          const failLines = out.filter((l) => l.startsWith(`${label}\tfail\t`));
          // Every entry is looked up, even after an earlier one failed.
          expect(out.some((l) => l.startsWith(`${label}\tstate\t`)) || outcome === 'throws').toBe(true);
          if (outcome === 'ok') {
            expect(failLines).toEqual([]);
            expect(out).toContain(`${label}\tstate\tanswer`);
            expect(out).toContain(`class\t${DEMO[index]?.expectedClass}`);
            expect(out).toContain(`source\t${label}`);
          } else {
            expect(failLines).toHaveLength(1);
            const kind = (failLines[0] ?? '').split('\t')[2] ?? '';
            expect(FIXED_KINDS.has(kind)).toBe(true);
            if (outcome === 'no-answer') expect(kind).toBe('non-answer');
            if (outcome === 'wrong-class') expect(kind).toBe('wrong-class');
          }
        });
      }),
      { numRuns: RUNS_HEAVY, examples: [[['ok', 'ok'] as Outcome[]]] },
    );
  }, 120_000);
});
