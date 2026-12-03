// Does not cover the ZIP clause in the query text (see where.zip.property.test.ts), the
// Geocoder returning no ZIP, or the date read. Every address, town and ZIP is generated at run time.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { asciiUpper } from '../src/address.js';
import { checkZip, rowQuery } from '../src/confirm.js';
import { lookup, specFor } from '../src/index.js';
import type { Class, Part, SourceSpec } from '../src/types.js';
import { wellFormedId } from './helpers/candidateReplies.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, word, type GeneratedMatch } from './helpers/generators.js';
import { homeIsReadable, rowLine, rowLineAt } from './helpers/homeRows.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// A home whose suffix cannot be read keeps no row, so these properties draw readable homes only.
const readableMatch = geocoderMatch.filter((m) => homeIsReadable(m.matchedAddress));

const nys = specFor('nys') as SourceSpec;
const ZIP_FIELD = nys.zipField as string;
const TOWN_FIELD = 'town_name';
const zipOnly: SourceSpec = nys;
const zipAndTown: SourceSpec = { ...nys, cityField: TOWN_FIELD, locality: { city: 'Buffalo', state: nys.locality.state, stateFips: nys.locality.stateFips } };
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(nys.endpoint).host;

type Row = Record<string, unknown>;
type Kind = 'same' | 'differs' | 'unusable';

const padding = fc.string({ unit: fc.constantFrom(' ', '\t', '\r', '\n'), maxLength: 4 });
const kindArb = fc.constantFrom<Kind>('same', 'differs', 'unusable');

const sameZip = (zip: string): fc.Arbitrary<string> =>
  fc.tuple(padding, padding).map(([head, tail]) => head + zip + tail);

// Near misses that a substring or loose compare would accept. Padding that is not one of
// the four trimmed characters counts as a different value.
const otherZip = (zip: string): fc.Arbitrary<string> =>
  fc
    .tuple(
      fc.oneof(
        fc.stringMatching(/^[0-9]{5}$/),
        fc.constant(`${zip}0`),
        fc.constant(`0${zip}`),
        fc.constant(`${zip}-1234`),
        fc.constant(`${zip} 1`),
        fc.constant(`\u00A0${zip}`),
        fc.constant(`${zip}\u00A0`),
        fc.constant(zip.slice(0, 4)),
        fc.constant(zip.slice(1)),
        word,
      ),
      padding,
      padding,
    )
    .map(([body, head, tail]) => head + body + tail)
    .filter((text) => text.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '') !== zip)
    .filter((text) => text.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '') !== '');

const unusableValue: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.integer(),
  fc.boolean(),
  fc.constant({}),
  fc.constant(['x']),
  fc.constant(''),
  fc.string({ unit: fc.constantFrom(' ', '\t', '\r', '\n'), minLength: 1, maxLength: 6 }),
);

const zipFor = (kind: Kind, zip: string): fc.Arbitrary<unknown> =>
  kind === 'same' ? sameZip(zip) : kind === 'differs' ? otherZip(zip) : unusableValue;

const withCase = (text: string): fc.Arbitrary<string> =>
  fc
    .array(fc.boolean(), { minLength: text.length, maxLength: text.length })
    .map((flips) => [...text].map((c, i) => (flips[i] ? c.toLowerCase() : c.toUpperCase())).join(''));

const townFor = (kind: Kind, town: string): fc.Arbitrary<unknown> => {
  if (kind === 'same') return fc.tuple(padding, withCase(town), padding).map(([h, b, t]) => h + b + t);
  if (kind === 'differs') return word.filter((w) => asciiUpper(w) !== town).map((w) => `${w}Z`);
  return unusableValue;
};

function sideParts(spec: SourceSpec): [Part, Part, Part] {
  const utility = spec.utilitySide?.raiseOnly?.[0];
  const home = spec.homeSide?.raiseOnly?.[0];
  if (!utility || !home || !spec.wholeLine) throw new Error('the nys spec declares both sides and a whole line');
  return [spec.wholeLine, utility, home];
}
const rawFor = (part: Part, cls: Class): string => {
  const key = Object.keys(part.classMap).find((k) => part.classMap[k] === cls);
  if (key === undefined) throw new Error(`no raw value reads ${cls}`);
  return key;
};
const classRow = (spec: SourceSpec, cls: Class): Row => {
  const [whole, utility, home] = sideParts(spec);
  return { [whole.field]: rawFor(whole, cls), [utility.field]: rawFor(utility, cls), [home.field]: rawFor(home, cls) };
};

interface Run {
  result: Awaited<ReturnType<typeof lookup>>;
  asked: Kind[];
  feedCalls: number;
}

// Scripts the Geocoder and a Socrata server. Rows that differ read lead and every other row reads
// non-lead, so a leaked row shows as a lead class or a higher count.
async function run(
  spec: SourceSpec,
  visitor: GeneratedMatch,
  typed: string,
  rows: Array<{ kind: Kind; address: string; extra: Row }>,
): Promise<Run> {
  const lead = classRow(spec, 'lead');
  const nonLead = classRow(spec, 'non-lead');
  const zip = visitor.addressComponents.zip;
  const asked: Kind[] = [];
  const kindByInput = new Map<string, Kind>();
  // Two rows may share an address. The Geocoder cannot tell them apart, so a shared text is
  // labelled 'same' when either row is, and the test counts calls against the rows that may ask.
  for (const r of rows) {
    const text = rowQuery(spec, r.address, zip);
    if (kindByInput.get(text) !== 'same') kindByInput.set(text, r.kind);
  }
  let feedCalls = 0;
  const fake = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const input = url.searchParams.get('address') ?? '';
      if (input === typed) return { json: { result: { addressMatches: [visitor] } } };
      const kind = kindByInput.get(input);
      if (kind === undefined) return undefined;
      asked.push(kind);
      return { json: { result: { addressMatches: [visitor] } } };
    }
    if (url.host === FEED_HOST && url.pathname.startsWith('/api/views')) return { json: { rowsUpdatedAt: 1_700_000_000 } };
    if (url.host === FEED_HOST) {
      feedCalls++;
      return {
        json: rows.map((r, i) => ({ ':id': wellFormedId('socrata', i), [spec.addressField]: r.address, ...r.extra, ...(r.kind === 'differs' ? lead : nonLead) })),
      };
    }
    return undefined;
  });
  const result = await lookup(spec, typed, { fetch: fake.fetch });
  return { result, asked, feedCalls };
}

describe('ZIP check and lookup', () => {
  it('Property 17: the ZIP check matches only the trimmed visitor ZIP', () => {
    // Feature: socrata-nys, Property 17: The ZIP check matches only the trimmed visitor ZIP
    // **Validates: Requirements 10.1, 10.2, 10.3, 10.10**
    fc.assert(
      fc.property(
        fc.stringMatching(/^[0-9]{5}$/).chain((zip) =>
          fc.tuple(fc.constant(zip), kindArb.chain((kind) => fc.tuple(fc.constant(kind), zipFor(kind, zip)))),
        ),
        ([zip, [kind, value]]) => {
          expect(checkZip(zipOnly, { [ZIP_FIELD]: value } as Row, zip)).toBe(kind);
          expect(checkZip({ ...zipOnly, zipField: undefined } as SourceSpec, { [ZIP_FIELD]: value } as Row, zip)).toBe(
            'not-declared',
          );
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 60_000);

  it('Property 17: padding by space, tab, CR or LF never changes the result', () => {
    // Feature: socrata-nys, Property 17: The ZIP check matches only the trimmed visitor ZIP
    // **Validates: Requirements 10.1, 10.2, 10.3, 10.10**
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9]{5}$/), otherZip('00000'), padding, padding, (zip, other, head, tail) => {
        for (const base of [zip, other]) {
          const bare = checkZip(zipOnly, { [ZIP_FIELD]: base }, zip);
          const padded = checkZip(zipOnly, { [ZIP_FIELD]: head + base + tail }, zip);
          expect(padded).toBe(bare);
        }
        expect(checkZip(zipOnly, { [ZIP_FIELD]: head + zip + tail }, zip)).toBe('same');
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 60_000);

  it('Property 18: a row from another ZIP never reaches a class', async () => {
    // Feature: socrata-nys, Property 18: A row from another ZIP never reaches a class
    // **Validates: Requirements 10.2, 10.3, 10.4, 10.5, 10.6, 10.9, 18.4, 18.5**
    expect(classRow(zipOnly, 'lead')).not.toEqual(classRow(zipOnly, 'non-lead'));
    await fc.assert(
      fc.asyncProperty(
        readableMatch.chain((visitor) =>
          fc.tuple(
            fc.constant(visitor),
            fc.array(
              kindArb.chain((kind) => fc.tuple(fc.constant(kind), zipFor(kind, visitor.addressComponents.zip))),
              { minLength: 1, maxLength: 5 },
            ),
          ),
        ),
        async ([visitor, pairs]) => {
          // The visitor types the Geocoder's own line, so the candidate step runs.
          const typed = visitor.matchedAddress;
          const kinds = pairs.map(([kind]) => kind);
          const KINDS = kinds;
          const rows = pairs.map(([kind, value], i) => ({
            kind,
            address: rowLineAt(visitor.matchedAddress, i),
            extra: { [ZIP_FIELD]: value } as Row,
          }));
          const { result, asked } = await run(zipOnly, visitor, typed, rows);
          const same = kinds.filter((k) => k === 'same').length;

          expect(asked.length).toBe(same);
          expect(asked.every((k) => k === 'same')).toBe(true);
          if (same === 0) {
            // A row whose ZIP or town cannot be read is unconfirmed, so with no kept row it blocks a no-match.
            const unconfirmed = KINDS.filter((k) => k === 'unusable').length;
            expect(result).toEqual({
              state: unconfirmed > 0 ? 'could-not-confirm-unique-match' : 'no-exact-match',
            });
            return;
          }
          expect(result.state).toBe('answer');
          if (result.state !== 'answer') return;
          expect(result.recordCount).toBe(same);
          expect(result.class).toBe('non-lead');
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 60_000);

  it('Property 18: the same street address in two ZIPs answers from the visitor ZIP only', async () => {
    // Feature: socrata-nys, Property 18: A row from another ZIP never reaches a class
    // **Validates: Requirements 10.4, 10.5, 18.5**
    await fc.assert(
      fc.asyncProperty(readableMatch, fc.boolean(), padding, padding, async (visitor, firstIsHome, head, tail) => {
        // The visitor types the Geocoder's own line, so the candidate step runs.
        const typed = visitor.matchedAddress;
        const zip = visitor.addressComponents.zip;
        const other = zip === '00000' ? '00001' : '00000';
        const sharedAddress = rowLine(visitor.matchedAddress, 'NIAGARA');
        const home = { kind: 'same' as Kind, address: sharedAddress, extra: { [ZIP_FIELD]: head + zip + tail } };
        const away = { kind: 'differs' as Kind, address: sharedAddress, extra: { [ZIP_FIELD]: other } };
        const { result, asked } = await run(zipOnly, visitor, typed, firstIsHome ? [home, away] : [away, home]);
        expect(asked).toEqual(['same']);
        expect(result.state).toBe('answer');
        if (result.state !== 'answer') return;
        expect(result.recordCount).toBe(1);
        expect(result.class).toBe('non-lead');
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 60_000);

  it('Property 18: with zipField and cityField, a row is kept only when both checks pass', async () => {
    // Feature: socrata-nys, Property 18: A row from another ZIP never reaches a class
    // **Validates: Requirements 10.6, 10.9, 18.4**
    await fc.assert(
      fc.asyncProperty(
        fc.tuple(readableMatch, word).chain(([generated, town]) => {
          const visitor: GeneratedMatch = {
            ...generated,
            addressComponents: { ...generated.addressComponents, city: town },
          };
          const zip = visitor.addressComponents.zip;
          const cell = (zipKind: Kind, townKind: Kind) =>
            fc.tuple(
              fc.constant(zipKind),
              fc.constant(townKind),
              zipFor(zipKind, zip),
              townFor(townKind, asciiUpper(town)),
            );
          return fc.tuple(
            fc.constant(visitor),
            fc.array(
              fc.tuple(kindArb, kindArb).chain(([a, b]) => cell(a, b)),
              { minLength: 1, maxLength: 5 },
            ),
          );
        }),
        async ([visitor, cells]) => {
          // The visitor types the Geocoder's own line, so the candidate step runs.
          const typed = visitor.matchedAddress;
          const rows = cells.map(([zipKind, townKind, zipValue, townValue], i) => {
            // A differs on either side is a row the filter should have removed.
            const kind: Kind =
              zipKind === 'differs' || townKind === 'differs'
                ? 'differs'
                : zipKind === 'unusable' || townKind === 'unusable'
                  ? 'unusable'
                  : 'same';
            return { kind, address: rowLineAt(visitor.matchedAddress, i), extra: { [ZIP_FIELD]: zipValue, [TOWN_FIELD]: townValue } as Row };
          });
          const { result, asked } = await run(zipAndTown, visitor, typed, rows);
          const same = rows.filter((r) => r.kind === 'same').length;
          const KINDS = rows.map((r) => r.kind);

          expect(asked.length).toBe(same);
          if (same === 0) {
            // A row whose ZIP or town cannot be read is unconfirmed, so with no kept row it blocks a no-match.
            const unconfirmed = KINDS.filter((k) => k === 'unusable').length;
            expect(result).toEqual({
              state: unconfirmed > 0 ? 'could-not-confirm-unique-match' : 'no-exact-match',
            });
            return;
          }
          expect(result.state).toBe('answer');
          if (result.state !== 'answer') return;
          expect(result.recordCount).toBe(same);
          expect(result.class).toBe('non-lead');
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 60_000);

  it('Property 19: the Geocoder text for a kept row', () => {
    // Feature: socrata-nys, Property 19: The Geocoder text for a kept row
    // **Validates: Requirements 10.7, 10.8**
    fc.assert(
      fc.property(
        fc.string({ maxLength: 40 }),
        fc.stringMatching(/^[0-9]{5}$/),
        word,
        (address, zip, city) => {
          const withCity: SourceSpec = { ...nys, locality: { city, state: nys.locality.state, stateFips: nys.locality.stateFips } };
          expect(rowQuery(withCity, address, zip)).toBe(`${address}, ${city}, ${nys.locality.state} ${zip}`);
          expect(rowQuery(nys, address, zip)).toBe(`${address}, ${nys.locality.state} ${zip}`);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  }, 60_000);
});
