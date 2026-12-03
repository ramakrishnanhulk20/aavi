// Does not cover the town filter text in the query, or the Geocoder returning no town.
// Every address and town here is generated at run time. No home address is stored in this file.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detroitSpec, lookup } from '../src/index.js';
import { checkTown } from '../src/confirm.js';
import { asciiUpper } from '../src/address.js';
import type { Class, Part, SourceSpec } from '../src/types.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, word, type GeneratedMatch } from './helpers/generators.js';
import { homeIsReadable, rowLineAt, lettersFor } from './helpers/homeRows.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

// A home whose suffix cannot be read keeps no row, so these properties draw readable homes only.
const readableMatch = geocoderMatch.filter((m) => homeIsReadable(m.matchedAddress));

const TOWN_FIELD = 'TOWNNAME';
const spec: SourceSpec = { ...detroitSpec, cityField: TOWN_FIELD };
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;

type Row = Record<string, unknown>;
type Kind = 'same' | 'differs' | 'unusable';

const padding = fc.string({ unit: fc.constantFrom(' ', '\t', '\r', '\n'), maxLength: 4 });

// Each letter keeps or flips its case. The visitor's town is compared upper-cased.
const withCase = (text: string): fc.Arbitrary<string> =>
  fc
    .array(fc.boolean(), { minLength: text.length, maxLength: text.length })
    .map((flips) => [...text].map((c, i) => (flips[i] ? c.toLowerCase() : c.toUpperCase())).join(''));

const sameTown = (town: string): fc.Arbitrary<string> =>
  fc.tuple(padding, withCase(town), padding).map(([head, body, tail]) => head + body + tail);

// A different town, including near misses: a substring, a longer name, an inner space
// and padding that is not one of the four trimmed characters.
const otherTown = (town: string): fc.Arbitrary<string> =>
  fc
    .tuple(
      fc.oneof(
        word,
        fc.constant(`${town}X`),
        fc.constant(`X${town}`),
        fc.constant(`${town} X`),
        fc.constant(`\u00A0${town}`),
        fc.constant(`${town}\u00A0`),
        fc.constant(town.slice(0, -1)),
        fc.constant(town.slice(1)),
      ),
      padding,
      padding,
    )
    .map(([body, head, tail]) => head + body + tail)
    .map((text) => ({ text, core: asciiUpper(text.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')) }))
    .filter(({ core }) => core !== '' && core !== town)
    .map(({ text }) => text);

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

const townFor = (kind: Kind, town: string): fc.Arbitrary<unknown> =>
  kind === 'same' ? sameTown(town) : kind === 'differs' ? otherTown(town) : unusableValue;

const kindArb = fc.constantFrom<Kind>('same', 'differs', 'unusable');

describe('town check and lookup', () => {
  it('Property 4: a row is kept only when its town equals the visitor town', () => {
    // Feature: arcgis-cities, Property 4: A row is kept only when its town equals the visitor's town
    // **Validates: Requirements 3.2, 3.3, 3.4, 3.6, 13.1**
    fc.assert(
      fc.property(
        word.map(asciiUpper).chain((town) =>
          fc.tuple(
            fc.constant(town),
            kindArb.chain((kind) => fc.tuple(fc.constant(kind), townFor(kind, town))),
          ),
        ),
        ([town, [kind, value]]) => {
          const result = checkTown(spec, { [TOWN_FIELD]: value } as Row, town);
          expect(result).toBe(kind);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 4: padding by space, tab, CR or LF never changes the result', () => {
    // Feature: arcgis-cities, Property 4: A row is kept only when its town equals the visitor's town
    // **Validates: Requirements 3.2, 3.3, 3.4, 3.6, 13.1**
    fc.assert(
      fc.property(word, padding, padding, (base, head, tail) => {
        const town = asciiUpper(base);
        const bare = checkTown(spec, { [TOWN_FIELD]: base }, town);
        const padded = checkTown(spec, { [TOWN_FIELD]: head + base + tail }, town);
        expect(bare).toBe('same');
        expect(padded).toBe('same');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 5: a row from another town never reaches a class', async () => {
    // Feature: arcgis-cities, Property 5: A row from another town never reaches a class
    // **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 13.1**
    const sideParts = (): [Part, Part, Part] => {
      const utility = spec.utilitySide?.raiseOnly?.[0];
      const home = spec.homeSide?.raiseOnly?.[0];
      if (!utility || !home || !spec.wholeLine) throw new Error('the Detroit spec declares both sides and a whole line');
      return [spec.wholeLine, utility, home];
    };
    const rawFor = (part: Part, cls: Class, marker: string): string =>
      Object.keys(part.classMap).find((k) => part.classMap[k] === cls) ?? marker;
    const classRow = (cls: Class, marker: string): Row => {
      const [whole, utility, home] = sideParts();
      return {
        [whole.field]: rawFor(whole, cls, `${marker}-whole`),
        [utility.field]: rawFor(utility, cls, `${marker}-utility`),
        [home.field]: rawFor(home, cls, `${marker}-home`),
      };
    };

    // A differs row reads lead, so a leak would show as a lead class or a higher count.
    const lead = classRow('lead', 'MARK-lead');
    const nonLead = classRow('non-lead', 'MARK-nonlead');
    expect(lead).not.toEqual(nonLead);

    await fc.assert(
      fc.asyncProperty(
        readableMatch,
        word.chain((town) =>
          fc.tuple(
            fc.constant(town),
            fc.array(
              kindArb.chain((kind) => fc.tuple(fc.constant(kind), townFor(kind, asciiUpper(town)))),
              { minLength: 1, maxLength: 5 },
            ),
          ),
        ),
        async (generated, [town, rowPairs]) => {
          const kinds = rowPairs.map(([kind]) => kind);
          const visitor: GeneratedMatch = {
            ...generated,
            addressComponents: { ...generated.addressComponents, city: town },
          };
          // The visitor types the Geocoder's own line, so the town and candidate steps run.
          const typed = visitor.matchedAddress;
          const values = rowPairs.map(([, value]) => value);
          const addresses = kinds.map((_, i) => rowLineAt(visitor.matchedAddress, i));
          const kindByInput = new Map<string, Kind>();
          addresses.forEach((address, i) => {
            kindByInput.set(
              `${address}, ${spec.locality.city}, ${spec.locality.state} ${visitor.addressComponents.zip}`,
              kinds[i]!,
            );
          });
          const asked: Kind[] = [];

          const fake = createFakeFetch((url): Scripted | undefined => {
            if (url.host === GEOCODER_HOST) {
              const input = url.searchParams.get('address') ?? '';
              if (input === typed) return { json: { result: { addressMatches: [visitor] } } };
              const kind = kindByInput.get(input);
              if (kind === undefined) return undefined;
              asked.push(kind);
              return { json: { result: { addressMatches: [visitor] } } };
            }
            if (url.host === FEED_HOST) {
              const features = kinds.map((kind, i) => ({
                attributes: {
                  OBJECTID: i + 1,
                  [spec.addressField]: addresses[i],
                  [TOWN_FIELD]: values[i],
                  ...(kind === 'differs' ? lead : nonLead),
                },
              }));
              return { json: { features } };
            }
            return undefined;
          });

          const result = await lookup(spec, typed, { fetch: fake.fetch });
          const same = kinds.filter((k) => k === 'same').length;

          // The Geocoder is asked only about rows from the visitor's town.
          expect(asked.length).toBe(same);
          expect(asked.every((k) => k === 'same')).toBe(true);

          if (same === 0) {
            // A row whose town cannot be read is unconfirmed, so with no kept row it blocks a no-match.
            const unconfirmed = kinds.filter((k) => k === 'unusable').length;
            expect(result).toEqual({
              state: unconfirmed > 0 ? 'could-not-confirm-unique-match' : 'no-exact-match',
            });
            return;
          }
          expect(result.state).toBe('answer');
          if (result.state !== 'answer') return;
          expect(result.recordCount).toBe(same);
          expect(result.class).toBe('non-lead');
          expect(JSON.stringify(result)).not.toContain('MARK-lead');
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});
