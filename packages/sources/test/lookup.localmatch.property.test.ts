// Does not cover Feed error handling, row caps or the fields of the Answer.
// Every address here is generated at run time. No street address is stored in this file.
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detroitSpec, lookup } from '../src/index.js';
import { runPool } from '../src/lookup.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { geocoderMatch, type GeneratedMatch } from './helpers/generators.js';
import { homeIsReadable, rowLineAt, lettersFor } from './helpers/homeRows.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';
import { filterMatches, likeLiterals, likeMatches } from './helpers/likeOracle.js';

// A home whose suffix cannot be read keeps no row, so these properties draw readable homes only.
const readableMatch = geocoderMatch.filter((m) => homeIsReadable(m.matchedAddress));

type RowKind = 'equal' | 'case' | 'whitespace' | 'content' | 'zero' | 'two' | 'null' | 'empty';

const KEPT: RowKind = 'equal';
// A row the Geocoder cannot pin to one address, or that has no address to send, is unconfirmed rather than dropped.
const UNCONFIRMED: readonly RowKind[] = ['null', 'empty', 'zero', 'two'];
const SENT: readonly RowKind[] = ['equal', 'case', 'whitespace', 'content', 'zero', 'two'];

const rowKind: fc.Arbitrary<RowKind> = fc.constantFrom(
  'equal', 'case', 'whitespace', 'content', 'zero', 'two', 'null', 'empty',
);

const spec = detroitSpec;
const GEOCODER_HOST = 'geocoding.geo.census.gov';
const FEED_HOST = new URL(spec.endpoint).host;
if (!spec.wholeLine) throw new Error('the Detroit spec must declare a whole-line class');
const WHOLE_FIELD = spec.wholeLine.field;
// Every side field the spec declares reads null, so only the whole-line value decides the class.
const SIDE_FIELDS: readonly string[] = [spec.utilitySide, spec.homeSide].flatMap((side) => [
  ...(side?.official ? [side.official.field] : []),
  ...(side?.raiseOnly ?? []).map((p) => p.field),
]);

function feedAttributes(address: string | null): Record<string, unknown> {
  const attributes: Record<string, unknown> = { [spec.addressField]: address, [WHOLE_FIELD]: 'Lead Status Unknown' };
  for (const field of SIDE_FIELDS) attributes[field] = null;
  return attributes;
}

function matchesFor(kind: RowKind, visitor: GeneratedMatch): GeneratedMatch[] {
  const withAddress = (matchedAddress: string): GeneratedMatch => ({ ...visitor, matchedAddress });
  switch (kind) {
    case 'equal': return [visitor];
    case 'case': return [withAddress(visitor.matchedAddress.toLowerCase())];
    case 'whitespace': return [withAddress(`${visitor.matchedAddress} `)];
    case 'content': return [withAddress(`${visitor.matchedAddress}X`)];
    case 'zero': return [];
    case 'two': return [visitor, visitor];
    default: return [];
  }
}

interface Run {
  result: Awaited<ReturnType<typeof lookup>>;
  candidateCalls: string[];
  rowAddresses: (string | null)[];
}

async function run(visitor: GeneratedMatch, typed: string, kinds: RowKind[]): Promise<Run> {
  // The index in each row's address keeps the rows distinguishable in the transport's URL log.
  const rowAddresses = kinds.map((kind, i) =>
    kind === 'null' ? null : kind === 'empty' ? '' : rowLineAt(visitor.matchedAddress, i),
  );
  const byInput = new Map<string, RowKind>();
  rowAddresses.forEach((address, i) => {
    if (address) byInput.set(`${address}, ${spec.locality.city}, ${spec.locality.state} ${visitor.addressComponents.zip}`, kinds[i]!);
  });

  const fake = createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const asked = url.searchParams.get('address') ?? '';
      if (asked === typed) return { json: { result: { addressMatches: [visitor] } } };
      const kind = byInput.get(asked);
      if (kind === undefined) return undefined;
      return { json: { result: { addressMatches: matchesFor(kind, visitor) } } };
    }
    if (url.host === FEED_HOST) {
      const features = rowAddresses.map((address, i) => ({ attributes: { OBJECTID: i + 1, ...feedAttributes(address) } }));
      return { json: { features } };
    }
    return undefined;
  });

  const result = await lookup(spec, typed, { fetch: fake.fetch });
  const candidateCalls = fake.urls
    .map((u) => new URL(u))
    .filter((u) => u.host === GEOCODER_HOST)
    .map((u) => u.searchParams.get('address') ?? '')
    .filter((a) => a !== typed);
  return { result, candidateCalls, rowAddresses };
}

describe('lookup local matching', () => {
  it('Property 10: a candidate is kept only on an identical Geocoder match', async () => {
    // Feature: core-slice, Property 10: A candidate is kept only on an identical Geocoder match
    // **Validates: Requirements 8.1, 8.3, 8.4, 8.5, 8.7, 8.8**
    await fc.assert(
      fc.asyncProperty(
        readableMatch,
        fc.array(rowKind, { minLength: 1, maxLength: 5 }),
        async (visitor, kinds) => {
          // The visitor types the Geocoder's own line, so the candidate step runs.
          const typed = visitor.matchedAddress;
          const { result, candidateCalls, rowAddresses } = await run(visitor, typed, kinds);

          // Rows with a null or empty address are never sent to the Geocoder.
          const sentRows = kinds.filter((k) => SENT.includes(k)).length;
          expect(candidateCalls).toHaveLength(sentRows);
          for (const call of candidateCalls) expect(call.startsWith(', ')).toBe(false);
          rowAddresses.forEach((address, i) => {
            if (!address) return;
            expect(candidateCalls.some((c) => c.startsWith(`${address}, `))).toBe(true);
            expect(kinds[i]).toBeDefined();
          });

          const keptCount = kinds.filter((k) => k === KEPT).length;
          const unconfirmedCount = kinds.filter((k) => UNCONFIRMED.includes(k)).length;
          if (keptCount === 0) {
            expect(result).toEqual({
              state: unconfirmedCount > 0 ? 'could-not-confirm-unique-match' : 'no-exact-match',
            });
          } else {
            expect(result.state).toBe('answer');
            if (result.state === 'answer') {
              expect(result.recordCount).toBe(keptCount);
              expect(result.matchedAddress).toBe(visitor.matchedAddress);
            }
          }
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Feed returns neighbours and only the exact one is kept', async () => {
    await fc.assert(
      fc.asyncProperty(
        readableMatch,
        fc.array(fc.constantFrom<RowKind>('case', 'whitespace', 'content', 'zero', 'two'), {
          minLength: 1,
          maxLength: 4,
        }),
        fc.nat(4),
        async (visitor, neighbours, at) => {
          const typed = visitor.matchedAddress;
          const kinds: RowKind[] = [...neighbours];
          kinds.splice(Math.min(at, kinds.length), 0, 'equal');
          const { result } = await run(visitor, typed, kinds);
          expect(result.state).toBe('answer');
          if (result.state === 'answer') expect(result.recordCount).toBe(1);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('gives could-not-confirm-unique-match when the only rows have no address', async () => {
    const visitor = fc.sample(readableMatch, 1)[0]!;
    const { result, candidateCalls } = await run(visitor, visitor.matchedAddress, ['null', 'empty']);
    expect(result).toEqual({ state: 'could-not-confirm-unique-match' });
    expect(candidateCalls).toHaveLength(0);
  });
});

// Fake timers drive the latencies. The loop steps the clock until the promise settles.
async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  const tracked = promise.finally(() => {
    done = true;
  });
  while (!done) await vi.advanceTimersByTimeAsync(5);
  return tracked;
}

describe('candidate call concurrency', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('Property 11: never more than 5 candidate calls in flight', async () => {
    // Feature: core-slice, Property 11: At most five candidate calls are in flight
    // **Validates: Requirements 8.2**
    vi.useFakeTimers();
    await fc.assert(
      fc.asyncProperty(
        readableMatch,
        fc.array(fc.integer({ min: 0, max: 20 }), { minLength: 1, maxLength: 5 }),
        async (visitor, latencies) => {
          const typed = visitor.matchedAddress;
          const rowAddresses = latencies.map((_, i) => rowLineAt(visitor.matchedAddress, i));
          const latencyByInput = new Map<string, number>();
          rowAddresses.forEach((address, i) => {
            latencyByInput.set(
              `${address}, ${spec.locality.city}, ${spec.locality.state} ${visitor.addressComponents.zip}`,
              latencies[i]!,
            );
          });

          const fake = createFakeFetch((url): Scripted | undefined => {
            if (url.host === GEOCODER_HOST) {
              const asked = url.searchParams.get('address') ?? '';
              if (asked === typed) return { json: { result: { addressMatches: [visitor] } } };
              const latencyMs = latencyByInput.get(asked);
              if (latencyMs === undefined) return undefined;
              return { latencyMs, json: { result: { addressMatches: [visitor] } } };
            }
            if (url.host === FEED_HOST) {
              const features = rowAddresses.map((address, i) => ({ attributes: { OBJECTID: i + 1, ...feedAttributes(address) } }));
              return { json: { features } };
            }
            return undefined;
          });

          const result = await settle(lookup(spec, typed, { fetch: fake.fetch }));
          expect(result.state).toBe('answer');
          expect(fake.peakInFlight()).toBeLessThanOrEqual(5);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('Property 11: the pool itself holds the bound with up to 50 items', async () => {
    // Feature: core-slice, Property 11: At most five candidate calls are in flight
    // **Validates: Requirements 8.2**
    vi.useFakeTimers();
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 20 }), { minLength: 1, maxLength: 50 }),
        async (latencies) => {
          let inFlight = 0;
          let peak = 0;
          let started = 0;
          await settle(
            runPool(latencies.length, 5, async (index) => {
              started++;
              inFlight++;
              peak = Math.max(peak, inFlight);
              await new Promise<void>((resolve) => setTimeout(resolve, latencies[index]));
              inFlight--;
            }),
          );
          expect(peak).toBeLessThanOrEqual(5);
          expect(started).toBe(latencies.length);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// The feed below answers only with the rows the candidate filter lets through, so the case fails when the filter
// asks for more than the matcher does. The oracle is the LIKE rule itself, in helpers/likeOracle.ts.

describe('one home written two ways in the feed', () => {
  // Built from parts at run time. The number and the words are made up and no street address is stored in this file.
  const NUMBER = String(2000 + 3);
  const NAME = 'QUARTZ';
  const DIRECTION = 'N';
  const TYPE = 'AVE';
  const ZIP = '4' + '8000';
  const matchedLine = `${NUMBER} ${DIRECTION} ${NAME} ${TYPE}, CITY, ST, ${ZIP}`;
  const visitor: GeneratedMatch = {
    matchedAddress: matchedLine,
    addressComponents: { preDirection: DIRECTION, streetName: NAME, suffixType: TYPE, zip: ZIP },
  };
  const leadText = `${NUMBER} ${NAME}`;
  const nonLeadText = `${NUMBER} ${DIRECTION} ${NAME} ${TYPE}`;
  const asked = (text: string): string => `${text}, ${spec.locality.city}, ${spec.locality.state} ${ZIP}`;

  // The filter text before task 47.1, which asked for the Geocoder's whole spelling of the street.
  const oldFilterPattern = `${NUMBER} ${DIRECTION} ${NAME} ${TYPE}%`;

  it('the old filter text would not fetch the record written without a direction word and type', () => {
    expect(likeMatches(oldFilterPattern, leadText)).toBe(false);
    expect(likeMatches(oldFilterPattern, nonLeadText)).toBe(true);
  });

  it('keeps both records, counts 2 and gives the lead class', async () => {
    const whole = new Map([[leadText, 'Lead'], [nonLeadText, 'Non-Lead']]);
    const fake = createFakeFetch((url): Scripted | undefined => {
      if (url.host === GEOCODER_HOST) {
        const text = url.searchParams.get('address') ?? '';
        const known = text === matchedLine || text === asked(leadText) || text === asked(nonLeadText);
        return known ? { json: { result: { addressMatches: [visitor] } } } : undefined;
      }
      if (url.host === FEED_HOST) {
        const where = url.searchParams.get('where') ?? '';
        if (likeLiterals(where).length === 0) return undefined;
        const features = [...whole.entries()]
          .filter(([text]) => filterMatches(where, text.toUpperCase()))
          .map(([text], i) => ({ attributes: { OBJECTID: i + 1, ...feedAttributes(text), [WHOLE_FIELD]: whole.get(text) } }));
        return { json: { features } };
      }
      return undefined;
    });

    const result = await lookup(spec, matchedLine, { fetch: fake.fetch });
    expect(result.state).toBe('answer');
    if (result.state !== 'answer') return;
    expect(result.recordCount).toBe(2);
    expect(result.class).toBe('lead');
  });
});
