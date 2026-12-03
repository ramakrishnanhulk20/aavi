// Does not cover live service behaviour or rate limits. Every reply comes from a recorded
// fixture or a copy of one changed in memory, served through the fake transport. The
// property section at the end uses typed text generated at run time, never written here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { splitMatched } from '../src/address.js';
import { buildAnswer } from '../src/answer.js';
import { GEOCODER_URL } from '../src/geocode.js';
import { detroitSpec, lookup } from '../src/index.js';
import { specFor } from '../src/specs.js';
import type { Answer, GeocoderMatch, SourceSpec } from '../src/types.js';
import { buildCandidateWhere } from '../src/where.js';
import { ckanCandidateReply, socrataCandidateReply } from './helpers/candidateReplies.js';
import { createCkanServer, type CkanRow } from './helpers/ckanServer.js';
import { createFakeFetch, type Scripted } from './helpers/fakeFetch.js';
import { sqlOf } from './helpers/sqlReader.js';
import { wholeWordClause } from './helpers/likeOracle.js';

// Passes every call to the real classifier. A row whose whole-line value is this text makes it
// throw. Lookup cannot otherwise reach a throw, because the Feed reader accepts objects only.
const THROW_MARK = 'THROW-IN-CLASSIFY';

vi.mock('../src/classify.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/classify.js')>();
  return {
    ...real,
    classifyRecord: (row: any, spec: any) => {
      if (row?.[spec.wholeLine?.field] === 'THROW-IN-CLASSIFY') throw new TypeError('forced');
      return real.classifyRecord(row, spec);
    },
  };
});

const spec = detroitSpec;

function fixture(name: string): any {
  const path = fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8'));
}

const woodwardGeocode = fixture('geocode-2-woodward.json');
const broadwayGeocode = fixture('geocode-260-broadway.json');
const feedCandidates = fixture('feed-candidates-2-woodward.json');
const candidateGeocodes = [1, 2, 3].map((n) => fixture(`geocode-candidate-${n}-2-woodward.json`));

const woodwardTyped: string = woodwardGeocode.result.input.address.address;
const broadwayTyped: string = broadwayGeocode.result.input.address.address;
const woodwardMatch: GeocoderMatch = woodwardGeocode.result.addressMatches[0];

const GEOCODER_HOST = new URL(GEOCODER_URL).host;
const FEED_HOST = new URL(spec.endpoint).host;

// Replies keyed by the exact `address` parameter a recorded request carried.
function recordedGeocoderReplies(): Map<string, unknown> {
  const replies = new Map<string, unknown>();
  replies.set(woodwardTyped, woodwardGeocode);
  replies.set(broadwayTyped, broadwayGeocode);
  for (const reply of candidateGeocodes) replies.set(reply.result.input.address.address, reply);
  return replies;
}

interface Setup {
  geocoder?: Map<string, unknown>;
  feed?: unknown;
}

function transport({ geocoder = recordedGeocoderReplies(), feed = feedCandidates }: Setup = {}) {
  return createFakeFetch((url): Scripted | undefined => {
    if (url.host === GEOCODER_HOST) {
      const reply = geocoder.get(url.searchParams.get('address') ?? '');
      return reply === undefined ? undefined : { json: reply };
    }
    if (url.host === FEED_HOST) return { json: feed };
    return undefined;
  });
}

const feedUrls = (urls: string[]) => urls.filter((u) => u.startsWith(spec.endpoint));
const geocoderUrls = (urls: string[]) => urls.filter((u) => u.startsWith(GEOCODER_URL));

function withRows(rows: unknown[], extra: Record<string, unknown> = {}) {
  return { ...feedCandidates, features: rows, ...extra };
}

describe('lookup with recorded fixtures', () => {
  it('2 Woodward Ave gives an answer with the recorded fixtures', async () => {
    const fake = transport();
    const result = await lookup(spec, woodwardTyped, { fetch: fake.fetch });
    expect(result).toMatchObject({
      state: 'answer',
      matchedAddress: woodwardMatch.matchedAddress,
      class: 'unknown',
      recordCount: feedCandidates.features.length,
      sourceName: spec.name,
      sourceUrl: spec.publisherPage,
      asOf: 'date not published',
    });
    expect(candidateGeocodes).toHaveLength(feedCandidates.features.length);
  });

  it('gives more-than-one-address for 260 Broadway', async () => {
    const fake = transport();
    const result = await lookup(spec, broadwayTyped, { fetch: fake.fetch });
    // The recorded reply holds two different matched addresses, so both are offered in order.
    const choices: string[] = broadwayGeocode.result.addressMatches.map((m: GeocoderMatch) => m.matchedAddress);
    expect(new Set(choices).size).toBe(2);
    expect(result).toEqual({ state: 'more-than-one-address', choices });
    expect(feedUrls(fake.urls)).toHaveLength(0);
  });

  it('zero Geocoder matches gives address-not-found', async () => {
    const geocoder = new Map<string, unknown>([[woodwardTyped, { result: { addressMatches: [] } }]]);
    const fake = transport({ geocoder });
    expect(await lookup(spec, woodwardTyped, { fetch: fake.fetch })).toEqual({ state: 'address-not-found' });
    expect(feedUrls(fake.urls)).toHaveLength(0);
  });

  it('row cap gives could-not-confirm-unique-match', async () => {
    const rows = [...feedCandidates.features, ...feedCandidates.features];
    expect(rows).toHaveLength(6);
    const fake = transport({ feed: withRows(rows) });
    expect(await lookup(spec, woodwardTyped, { fetch: fake.fetch })).toEqual({
      state: 'could-not-confirm-unique-match',
    });
    expect(geocoderUrls(fake.urls)).toHaveLength(1);
  });

  it('exceededTransferLimit gives could-not-confirm-unique-match', async () => {
    const fake = transport({ feed: withRows(feedCandidates.features, { exceededTransferLimit: true }) });
    expect(await lookup(spec, woodwardTyped, { fetch: fake.fetch })).toEqual({
      state: 'could-not-confirm-unique-match',
    });
  });

  it('zero rows gives no-exact-match', async () => {
    const fake = transport({ feed: withRows([]) });
    expect(await lookup(spec, woodwardTyped, { fetch: fake.fetch })).toEqual({ state: 'no-exact-match' });
  });

  it('an error object alongside rows gives source-unavailable', async () => {
    const fake = transport({ feed: withRows(feedCandidates.features, { error: { code: 400, message: 'x' } }) });
    expect(await lookup(spec, woodwardTyped, { fetch: fake.fetch })).toEqual({ state: 'source-unavailable' });
  });

  it('a Quoting refusal sends no Feed query and gives no-exact-match', async () => {
    const refused = structuredClone(woodwardGeocode);
    refused.result.addressMatches[0].addressComponents.streetName = 'WOODWARD%';
    const geocoder = new Map<string, unknown>([[woodwardTyped, refused]]);
    const fake = transport({ geocoder });
    expect(await lookup(spec, woodwardTyped, { fetch: fake.fetch })).toEqual({ state: 'no-exact-match' });
    expect(feedUrls(fake.urls)).toHaveLength(0);
  });

  it('a null-address candidate sends no Geocoder call', async () => {
    const rows = structuredClone(feedCandidates.features);
    rows[0].attributes[spec.addressField] = null;
    const fake = transport({ feed: withRows(rows) });
    const result = await lookup(spec, woodwardTyped, { fetch: fake.fetch });
    // One call for the typed address, then one for each row that still has an address.
    expect(geocoderUrls(fake.urls)).toHaveLength(1 + rows.length - 1);
    expect(result).toMatchObject({ state: 'answer', recordCount: rows.length - 1 });
  });

  describe('a Lead row the Geocoder cannot pin to one address', () => {
    // Row 0 is confirmed by its recorded reply and reads Non-Lead. Row 1 reads Lead and its
    // reply is changed in memory, so the worse record cannot be ruled out.
    function setup(changeLeadReply: (reply: any) => void) {
      const rows = structuredClone(feedCandidates.features.slice(0, 2));
      rows[0].attributes[spec.wholeLine!.field] = 'Non-Lead';
      rows[1].attributes[spec.wholeLine!.field] = 'Lead';
      const geocoder = recordedGeocoderReplies();
      const leadReply = structuredClone(candidateGeocodes[1]);
      changeLeadReply(leadReply);
      geocoder.set(candidateGeocodes[1].result.input.address.address, leadReply);
      return transport({ geocoder, feed: withRows(rows) });
    }

    it('a kept Non-Lead row and a Lead row with a two-match Geocoder reply give could-not-confirm-unique-match', async () => {
      const fake = setup((reply) => {
        reply.result.addressMatches = [reply.result.addressMatches[0], structuredClone(reply.result.addressMatches[0])];
      });
      expect(await lookup(spec, woodwardTyped, { fetch: fake.fetch })).toEqual({
        state: 'could-not-confirm-unique-match',
      });
      expect(geocoderUrls(fake.urls)).toHaveLength(3);
    });

    it('a kept Non-Lead row and a Lead row with an empty Geocoder reply give could-not-confirm-unique-match', async () => {
      const fake = setup((reply) => {
        reply.result.addressMatches = [];
      });
      expect(await lookup(spec, woodwardTyped, { fetch: fake.fetch })).toEqual({
        state: 'could-not-confirm-unique-match',
      });
      expect(geocoderUrls(fake.urls)).toHaveLength(3);
    });
  });

  describe('a failure inside classification', () => {
    function twoRows(markIndex: number, emptyReplyIndex?: number) {
      const rows = structuredClone(feedCandidates.features.slice(0, 2));
      rows[markIndex].attributes[spec.wholeLine!.field] = THROW_MARK;
      const geocoder = recordedGeocoderReplies();
      if (emptyReplyIndex !== undefined) {
        const reply = structuredClone(candidateGeocodes[emptyReplyIndex]);
        reply.result.addressMatches = [];
        geocoder.set(candidateGeocodes[emptyReplyIndex].result.input.address.address, reply);
      }
      return transport({ geocoder, feed: withRows(rows) });
    }

    it('a throw on a kept row gives source-unavailable with no class', async () => {
      const fake = twoRows(0);
      const result = await lookup(spec, woodwardTyped, { fetch: fake.fetch });
      expect(result).toEqual({ state: 'source-unavailable' });
      expect(result).not.toHaveProperty('class');
    });

    it('a throw on an unconfirmed row gives source-unavailable with no class', async () => {
      // Row 0 is kept. Row 1 gets an empty Geocoder reply, so it is unconfirmed and is classified
      // only to compare its severity with the kept row.
      const fake = twoRows(1, 1);
      const result = await lookup(spec, woodwardTyped, { fetch: fake.fetch });
      expect(result).toEqual({ state: 'source-unavailable' });
      expect(result).not.toHaveProperty('class');
    });
  });

  describe('an Answer that cannot be built whole', () => {
    const keptRows = feedCandidates.features.map((f: any) => f.attributes);

    it('builds the Answer when every input is usable', () => {
      expect(buildAnswer(spec, woodwardMatch.matchedAddress, keptRows)).toMatchObject({
        state: 'answer',
        recordCount: keptRows.length,
      });
    });

    it('an empty kept list throws instead of giving a partial Answer', () => {
      expect(() => buildAnswer(spec, woodwardMatch.matchedAddress, [])).toThrow();
    });

    it.each(['', ' ', '\t\n '])('a blank matched address (%j) throws', (blank) => {
      expect(() => buildAnswer(spec, blank, keptRows)).toThrow();
    });

    it.each(['name', 'publisherPage'] as const)('a blank source %s gives source-unavailable with no class', async (key) => {
      const blankSpec = { ...spec, [key]: '   ' };
      expect(() => buildAnswer(blankSpec, woodwardMatch.matchedAddress, keptRows)).toThrow();

      const result = await lookup(blankSpec, woodwardTyped, { fetch: transport().fetch });
      expect(result).toEqual({ state: 'source-unavailable' });
      expect(result).not.toHaveProperty('class');
    });
  });

  it('never rejects for null, undefined, numbers and objects', async () => {
    const fake = transport();
    for (const input of [null, undefined, 0, 42, NaN, {}, { address: woodwardTyped }, [], true]) {
      await expect(lookup(spec, input, { fetch: fake.fetch })).resolves.toEqual({ state: 'address-not-found' });
    }
    expect(fake.calls()).toBe(0);
  });
});

describe('lookup requests', () => {
  it('sends the Feed candidate query with the order, the cap and the recorded where clause', async () => {
    const fake = transport();
    await lookup(spec, woodwardTyped, { fetch: fake.fetch });

    const home = splitMatched(woodwardMatch);
    expect(home).not.toBeNull();
    const where = buildCandidateWhere(spec, home!);
    expect(where).toBe(
      wholeWordClause(spec.addressField, `${home!.houseNumber} `, 'WOODWARD') +
        ` AND (${spec.exclude!.field} IS NULL OR ${spec.exclude!.field} <> '${spec.exclude!.value}')`,
    );

    const [feedUrl] = feedUrls(fake.urls);
    expect(feedUrl).toBeDefined();
    const params = new URL(feedUrl!).searchParams;
    expect(params.get('orderByFields')).toBe('OBJECTID');
    expect(params.get('resultRecordCount')).toBe('6');
    expect(params.get('where')).toBe(where);
  });

  it('asks the Feed for exactly the four Detroit fields and the row id', async () => {
    const fake = transport();
    await lookup(spec, woodwardTyped, { fetch: fake.fetch });
    const [feedUrl] = feedUrls(fake.urls);
    expect(new URL(feedUrl!).searchParams.get('outFields')).toBe(
      'PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL,OBJECTID',
    );
  });

  it('picks the same row on two runs when two kept rows share a class', async () => {
    const first = await lookup(spec, woodwardTyped, { fetch: transport().fetch });
    const second = await lookup(spec, woodwardTyped, { fetch: transport().fetch });
    expect(second).toEqual(first);

    // The recorded rows all classify as unknown, so the first row in Feed order is the pick.
    const firstRow = feedCandidates.features[0].attributes;
    expect(first).toMatchObject({
      state: 'answer',
      wholeLine: { raw: firstRow[spec.wholeLine!.field], class: 'unknown' },
      utilitySide: {
        class: null,
        parts: [{ raw: firstRow[spec.utilitySide!.raiseOnly![0]!.field], role: 'raise-only' }],
      },
      homeSide: {
        class: null,
        parts: [{ raw: firstRow[spec.homeSide!.raiseOnly![0]!.field], role: 'raise-only' }],
      },
    });
  });

  it('only calls the Geocoder URL or the Detroit endpoint', async () => {
    const fake = transport();
    await lookup(spec, woodwardTyped, { fetch: fake.fetch });
    await lookup(spec, broadwayTyped, { fetch: fake.fetch });
    expect(fake.urls.length).toBeGreaterThan(0);
    for (const url of fake.urls) {
      expect(url.startsWith(GEOCODER_URL) || url.startsWith(spec.endpoint)).toBe(true);
    }
  });
});

describe('Property 20: the typed address reaches the Geocoder only as an encoded parameter', () => {
  const typedText = fc
    .string({ minLength: 1, maxLength: 100 })
    .filter((s) => s.trim().length > 0);

  function noMatchTransport() {
    return createFakeFetch((url): Scripted | undefined =>
      url.host === GEOCODER_HOST ? { json: { result: { addressMatches: [] } } } : undefined,
    );
  }

  // **Validates: Requirements 6.1, 6.2, 6.6**
  it('Property 20: the step a URL carries the text as one decoded address parameter', async () => {
    await fc.assert(
      fc.asyncProperty(typedText, async (text) => {
        const fake = noMatchTransport();
        const result = await lookup(spec, text, { fetch: fake.fetch });
        expect(result).toEqual({ state: 'address-not-found' });

        expect(fake.urls).toHaveLength(1);
        const raw = fake.urls[0]!;
        const url = new URL(raw);
        expect(url.origin + url.pathname).toBe(GEOCODER_URL);
        expect(url.hash).toBe('');
        expect([...url.searchParams.keys()].sort()).toEqual(['address', 'benchmark', 'format', 'layers', 'vintage']);
        expect(url.searchParams.get('layers')).toBe('States,Counties,Incorporated Places');
        expect(url.searchParams.get('benchmark')).toBe('Public_AR_Current');
        expect(url.searchParams.get('vintage')).toBe('Current_Current');
        expect(url.searchParams.get('format')).toBe('json');
        expect(url.searchParams.get('address')).toBe(text);

        // Removing the address parameter leaves a URL that does not depend on the text.
        const rest = new URLSearchParams(url.search);
        rest.delete('address');
        expect(raw.startsWith(`${GEOCODER_URL}?address=`)).toBe(true);
        expect(rest.toString()).toBe(
          'benchmark=Public_AR_Current&vintage=Current_Current&format=json&layers=States%2CCounties%2CIncorporated+Places',
        );
        expect(feedUrls(fake.urls)).toHaveLength(0);
      }),
      { numRuns: 200 },
    );
  });

  // **Validates: Requirements 6.1, 6.2, 6.6**
  it('Property 20: the typed text changes no Feed URL', async () => {
    const baseline = transport();
    await lookup(spec, woodwardTyped, { fetch: baseline.fetch });
    const expected = feedUrls(baseline.urls);
    expect(expected.length).toBeGreaterThan(0);

    // Only a text that is the same line as the Geocoder's can reach the Feed, so the text varies in case, commas and spacing.
    const sameLineText = fc
      .tuple(fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }), fc.constantFrom(' ', '  ', ' \t '), fc.boolean())
      .map(([mix, gap, commas]) => {
        const cased = [...woodwardMatch.matchedAddress].map((c, i) => (mix[i % mix.length] ? c.toLowerCase() : c)).join('');
        return `  ${(commas ? cased : cased.replace(/,/g, '')).replace(/ /g, gap)} `;
      });

    await fc.assert(
      fc.asyncProperty(sameLineText, async (text) => {
        const geocoder = new Map<string, unknown>(recordedGeocoderReplies());
        geocoder.set(text, woodwardGeocode);
        const fake = transport({ geocoder });
        await lookup(spec, text, { fetch: fake.fetch });
        expect(feedUrls(fake.urls)).toEqual(expected);
        expect(geocoderUrls(fake.urls)[0]).toContain(GEOCODER_URL);
      }),
      { numRuns: 50 },
    );
  });

  // **Validates: Requirements 6.1, 6.2, 6.6**
  it('Property 20: empty, whitespace-only, over-long and non-string input make no call', async () => {
    const whitespaceOnly = fc
      .array(fc.constantFrom(' ', '\t', '\n', '\r', '\u00a0', '\u2003'), { maxLength: 100 })
      .map((chars) => chars.join(''));
    const tooLong = fc.string({ minLength: 101, maxLength: 300 });
    const notString = fc.oneof(
      fc.constant(null),
      fc.constant(undefined),
      fc.integer(),
      fc.double(),
      fc.boolean(),
      fc.array(fc.string(), { maxLength: 3 }),
      fc.dictionary(fc.string(), fc.string(), { maxKeys: 3 }),
    );

    await fc.assert(
      fc.asyncProperty(fc.oneof(whitespaceOnly, tooLong, notString), async (input) => {
        const fake = noMatchTransport();
        expect(await lookup(spec, input, { fetch: fake.fetch })).toEqual({ state: 'address-not-found' });
        expect(fake.calls()).toBe(0);
      }),
      { numRuns: 200 },
    );
  });
});

// Does not cover a live city layer. The town column is added to recorded rows in memory.
describe('lookup on a layer that declares a town column', () => {
  const townSpec = { ...spec, cityField: 'CITY' };
  const wholeLine = spec.wholeLine!.field;

  function townRow(town: unknown, line: string) {
    const row = structuredClone(feedCandidates.features[0]);
    row.attributes[wholeLine] = line;
    row.attributes.CITY = town;
    return row;
  }

  it('two towns with the same street address, both returned by the server, answer from the visitor town', async () => {
    const rows = [townRow('HAMTRAMCK', 'Lead'), townRow('detroit ', 'Non-Lead')];
    const fake = transport({ feed: withRows(rows) });
    const result = await lookup(townSpec, woodwardTyped, { fetch: fake.fetch });
    expect(result).toMatchObject({ state: 'answer', recordCount: 1, class: 'non-lead' });
    // One call for the typed address and one for the visitor's row. The other town's row is dropped first.
    expect(geocoderUrls(fake.urls)).toHaveLength(2);
    const where = new URL(feedUrls(fake.urls)[0]!).searchParams.get('where');
    expect(where).toContain("UPPER(CITY) = 'DETROIT'");
  });

  it('a Geocoder match with no town sends no Feed request and gives no-exact-match', async () => {
    const noTown = structuredClone(woodwardGeocode);
    delete noTown.result.addressMatches[0].addressComponents.city;
    const geocoder = new Map<string, unknown>([[woodwardTyped, noTown]]);
    const fake = transport({ geocoder });
    expect(await lookup(townSpec, woodwardTyped, { fetch: fake.fetch })).toEqual({ state: 'no-exact-match' });
    expect(feedUrls(fake.urls)).toHaveLength(0);
    expect(geocoderUrls(fake.urls)).toHaveLength(1);
  });

  it.each([['empty text', ''], ['spaces', '   '], ['a number', 42], ['null', null], ['an object', {}]])(
    'a row whose town is %s is unconfirmed, so it blocks a lesser answer',
    async (_label, town) => {
      const rows = [townRow('DETROIT', 'Non-Lead'), townRow(town, 'Lead')];
      const fake = transport({ feed: withRows(rows) });
      expect(await lookup(townSpec, woodwardTyped, { fetch: fake.fetch })).toEqual({
        state: 'could-not-confirm-unique-match',
      });
      // The unusable row is never sent to the Geocoder.
      expect(geocoderUrls(fake.urls)).toHaveLength(2);
    },
  );

  it('a lone row with a blank town gives could-not-confirm-unique-match', async () => {
    const fake = transport({ feed: withRows([townRow('  ', 'Lead')]) });
    expect(await lookup(townSpec, woodwardTyped, { fetch: fake.fetch })).toEqual({
      state: 'could-not-confirm-unique-match',
    });
    expect(geocoderUrls(fake.urls)).toHaveLength(1);
  });
});

// Does not cover a live Socrata dataset. The rows are built at run time from the recorded Geocoder
// match for a public building, and every Geocoder call answers with that same recorded match.
describe('lookup on a Socrata layer that declares a ZIP column', () => {
  const nys = specFor('nys')!;
  const nysHost = new URL(nys.endpoint).host;
  const home = splitMatched(woodwardMatch)!;
  const street = `${home.houseNumber} ${home.streetPart}`;
  const visitorZip = home.zip;
  const otherZip = visitorZip === '00000' ? '11111' : '00000';

  function zipRow(zip: unknown, line: string) {
    return { [nys.addressField]: street, [nys.zipField!]: zip, [nys.wholeLine!.field]: line };
  }

  interface Run {
    geocoder?: unknown;
    feed?: Scripted;
  }

  function nysTransport({ geocoder = woodwardGeocode, feed }: Run = {}) {
    return createFakeFetch((url): Scripted | undefined => {
      if (url.host === GEOCODER_HOST) return { json: geocoder };
      if (url.host !== nysHost) return undefined;
      if (url.pathname.startsWith('/api/views/')) return { json: { rowsUpdatedAt: 1_700_000_000 } };
      return feed;
    });
  }

  const nysFeedUrls = (urls: string[]) => urls.filter((u) => u.startsWith(nys.endpoint));
  const rowsReply = (rows: Record<string, unknown>[]): Scripted => socrataCandidateReply(rows);

  it('the same street address in two ZIPs, both returned, answers from the visitor ZIP', async () => {
    const rows = [zipRow(otherZip, 'Lead'), zipRow(` ${visitorZip}\t`, 'Non-Lead')];
    const fake = nysTransport({ feed: rowsReply(rows) });
    const result = await lookup(nys, woodwardTyped, { fetch: fake.fetch });
    expect(result).toMatchObject({ state: 'answer', recordCount: 1, class: 'non-lead' });
    // The typed address and the visitor's row only. The other ZIP's row is dropped before any call.
    expect(geocoderUrls(fake.urls)).toHaveLength(2);
  });

  it('the Feed request filters on the visitor ZIP as a quoted value', async () => {
    const fake = nysTransport({ feed: rowsReply([zipRow(visitorZip, 'Non-Lead')]) });
    await lookup(nys, woodwardTyped, { fetch: fake.fetch });
    const [feedUrl] = nysFeedUrls(fake.urls);
    expect(new URL(feedUrl!).searchParams.get('$where')).toContain(`${nys.zipField} = '${visitorZip}'`);
  });

  it('a Geocoder match with no ZIP gives source-unavailable and sends no candidate request', async () => {
    const noZip = structuredClone(woodwardGeocode);
    delete noZip.result.addressMatches[0].addressComponents.zip;
    const fake = nysTransport({ geocoder: noZip, feed: rowsReply([zipRow(visitorZip, 'Non-Lead')]) });
    const result = await lookup(nys, woodwardTyped, { fetch: fake.fetch });
    expect(result).toEqual({ state: 'source-unavailable' });
    expect(nysFeedUrls(fake.urls)).toHaveLength(0);
  });

  it('a ZIP the quoting refuses sends no request and gives no-exact-match', async () => {
    const refused = structuredClone(woodwardGeocode);
    refused.result.addressMatches[0].addressComponents.zip = `${visitorZip}%`;
    const fake = nysTransport({ geocoder: refused, feed: rowsReply([zipRow(visitorZip, 'Non-Lead')]) });
    expect(await lookup(nys, woodwardTyped, { fetch: fake.fetch })).toEqual({ state: 'no-exact-match' });
    expect(nysFeedUrls(fake.urls)).toHaveLength(0);
    expect(geocoderUrls(fake.urls)).toHaveLength(1);
  });

  it.each([['empty text', ''], ['spaces', '   '], ['a number', 48226], ['null', null], ['an object', {}]])(
    'a row whose ZIP is %s is unconfirmed, so it blocks a lesser answer',
    async (_label, zip) => {
      const rows = [zipRow(visitorZip, 'Non-Lead'), zipRow(zip, 'Lead')];
      const fake = nysTransport({ feed: rowsReply(rows) });
      expect(await lookup(nys, woodwardTyped, { fetch: fake.fetch })).toEqual({
        state: 'could-not-confirm-unique-match',
      });
      // The unusable row is never sent to the Geocoder.
      expect(geocoderUrls(fake.urls)).toHaveLength(2);
    },
  );

  it('a lone row with a blank ZIP gives could-not-confirm-unique-match', async () => {
    const fake = nysTransport({ feed: rowsReply([zipRow('  ', 'Lead')]) });
    expect(await lookup(nys, woodwardTyped, { fetch: fake.fetch })).toEqual({
      state: 'could-not-confirm-unique-match',
    });
    expect(geocoderUrls(fake.urls)).toHaveLength(1);
  });

  it('HTTP 400 from the server gives source-unavailable with no class', async () => {
    const fake = nysTransport({ feed: { status: 400, json: { error: true, message: 'bad query' } } });
    const result = await lookup(nys, woodwardTyped, { fetch: fake.fetch });
    expect(result).toEqual({ state: 'source-unavailable' });
    expect(result).not.toHaveProperty('class');
  });

  it('six rows give could-not-confirm-unique-match', async () => {
    const rows = Array.from({ length: 6 }, () => zipRow(visitorZip, 'Non-Lead'));
    const fake = nysTransport({ feed: rowsReply(rows) });
    expect(await lookup(nys, woodwardTyped, { fetch: fake.fetch })).toEqual({
      state: 'could-not-confirm-unique-match',
    });
    expect(geocoderUrls(fake.urls)).toHaveLength(1);
  });

  it.each([['an object', { rows: [] }], ['text', 'none'], ['null', null], ['a number', 5]])(
    'a reply that is %s, not an array, gives source-unavailable',
    async (_label, body) => {
      const fake = nysTransport({ feed: { json: body } });
      const result = await lookup(nys, woodwardTyped, { fetch: fake.fetch });
      expect(result).toEqual({ state: 'source-unavailable' });
      expect(result).not.toHaveProperty('class');
    },
  );
});

// Does not cover a live CKAN server or the sample. Rows are built at run time from the recorded
// Geocoder match for a public building, and the scripted datastore answers every candidate request.
describe('lookup on a CKAN layer', () => {
  const RESOURCE = '2ddfd798-b71a-4f78-bc17-8c54c6a30511';
  const HOST = 'data.example.org';
  const TYPED = woodwardTyped;
  const home = splitMatched(woodwardMatch)!;
  const visitorZip = home.zip;
  const otherZip = visitorZip === '00000' ? '00001' : '00000';
  const askedFor = `${home.houseNumber} ${home.streetPart}, PA ${visitorZip}`;
  const CLASS_MAP = { LEAD: 'lead', 'NOT LEAD': 'non-lead', UNKNOWN: 'unknown' } as const;
  const ID_SELECT = ', l."_id" AS _id';

  const ckan: SourceSpec = {
    key: 'testcity',
    name: 'Test City Lead Data',
    order: 1,
    testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
    fieldsHash: '0'.repeat(64),
    publisherPage: 'https://example.org/lead',
    dialect: 'ckan',
    endpoint: `https://${HOST}/api/3/action/datastore_search_sql`,
    resource: RESOURCE,
    locality: { state: 'PA', stateFips: '42', placeGeoids: ['4260000'] },
    addressField: 'STREET',
    houseNumberField: 'NUM',
    addressPattern: 'split',
    zipField: 'ZIP',
    asOf: { kind: 'layer-edit' },
    utilitySide: { official: { field: 'public_status', classMap: { ...CLASS_MAP } } },
    homeSide: { official: { field: 'private_status', classMap: { ...CLASS_MAP } } },
  };

  function row(status: string, over: CkanRow = {}): CkanRow {
    return {
      NUM: home.houseNumber,
      STREET: home.streetPart,
      ZIP: visitorZip,
      public_status: status,
      private_status: 'NOT LEAD',
      ...over,
    };
  }

  function ckanTransport(rows: CkanRow[], opts: { unfiltered?: boolean; geocoder?: unknown; typed?: string } = {}) {
    const server = createCkanServer({
      leadResource: RESOURCE,
      leadRows: rows,
      lastModified: '2025-09-23T10:11:12',
      ...(opts.unfiltered ? { faults: { candidates: 'unfiltered' as const } } : {}),
    });
    const asked: string[] = [];
    const fake = createFakeFetch((url, call): Scripted | undefined => {
      if (url.host === GEOCODER_HOST) {
        const text = url.searchParams.get('address') ?? '';
        if (text === (opts.typed ?? TYPED)) return { json: opts.geocoder ?? woodwardGeocode };
        asked.push(text);
        return { json: text === askedFor ? woodwardGeocode : { result: { addressMatches: [] } } };
      }
      // The scripted server reads plain columns only, so it filters the candidate request without
      // the id column and the reply gets its ids from the shared builder.
      const sql = sqlOf(url);
      if (sql === null || !sql.includes(ID_SELECT)) return server.route(url, call);
      const plainUrl = new URL(url);
      plainUrl.searchParams.set('sql', sql.replace(ID_SELECT, ''));
      const filtered = server.route(plainUrl, call) as { json: { result: { records: CkanRow[] } } };
      return ckanCandidateReply(filtered.json.result.records);
    });
    const requests = () => fake.urls.filter((u) => new URL(u).host === HOST);
    return { fetch: fake.fetch, asked, requests };
  }

  it('the same house in two ZIPs, both returned, answers from the visitor ZIP only', async () => {
    const t = ckanTransport([row('LEAD', { ZIP: otherZip }), row('NOT LEAD', { ZIP: ` ${visitorZip}\t` })], {
      unfiltered: true,
    });
    const result = await lookup(ckan, TYPED, { fetch: t.fetch });
    expect(result).toMatchObject({ state: 'answer', recordCount: 1, class: 'non-lead' });
    expect(t.asked).toEqual([askedFor]);
  });

  it('two parcels at one home give the most severe class and recordCount 2', async () => {
    const t = ckanTransport([row('NOT LEAD'), row('LEAD')]);
    const result = await lookup(ckan, TYPED, { fetch: t.fetch });
    expect(result.state).toBe('answer');
    expect((result as Answer).class).toBe('lead');
    expect((result as Answer).recordCount).toBe(2);
  });

  it('the Geocoder text for a kept row is the row address, PA and the ZIP', async () => {
    const t = ckanTransport([row('NOT LEAD', { NUM: ` ${home.houseNumber}\n`, STREET: `\t${home.streetPart} ` })], {
      unfiltered: true,
    });
    const result = await lookup(ckan, TYPED, { fetch: t.fetch });
    expect(result.state).toBe('answer');
    expect(t.asked).toEqual([`${home.houseNumber} ${home.streetPart}, PA ${visitorZip}`]);
  });

  it.each([
    ['a blank ZIP', { ZIP: '  ' }],
    ['a ZIP that is a number', { ZIP: 48226 }],
    ['a null ZIP', { ZIP: null }],
    ['a blank house number', { NUM: ' \t' }],
    ['a house number that is a number', { NUM: 5 }],
    ['a null house number', { NUM: null }],
    ['a blank street', { STREET: '  ' }],
    ['a street that is a number', { STREET: 7 }],
    ['a null street', { STREET: null }],
  ])('a row with %s is unconfirmed and never sent to the Geocoder', async (_label, over) => {
    const lone = ckanTransport([row('LEAD', over)], { unfiltered: true });
    expect(await lookup(ckan, TYPED, { fetch: lone.fetch })).toEqual({ state: 'could-not-confirm-unique-match' });
    expect(lone.asked).toEqual([]);

    const blocking = ckanTransport([row('NOT LEAD'), row('LEAD', over)], { unfiltered: true });
    expect(await lookup(ckan, TYPED, { fetch: blocking.fetch })).toEqual({
      state: 'could-not-confirm-unique-match',
    });
    expect(blocking.asked).toEqual([askedFor]);
  });

  it('six rows give could-not-confirm-unique-match', async () => {
    const t = ckanTransport(Array.from({ length: 6 }, () => row('NOT LEAD')));
    expect(await lookup(ckan, TYPED, { fetch: t.fetch })).toEqual({ state: 'could-not-confirm-unique-match' });
    expect(t.asked).toEqual([]);
  });

  it.each([
    ['house number', (m: any) => (m.matchedAddress = `${home.houseNumber}% ${m.matchedAddress.split(' ').slice(1).join(' ')}`)],
    ['street', (m: any) => (m.addressComponents.streetName = `${m.addressComponents.streetName}%`)],
  ])('a refused %s sends no request and gives no-exact-match', async (_label, change) => {
    const refused = structuredClone(woodwardGeocode);
    change(refused.result.addressMatches[0]);
    // The visitor types the Geocoder's own line, so the refused text reaches the filter step.
    const typed: string = refused.result.addressMatches[0].matchedAddress;
    const t = ckanTransport([row('LEAD')], { geocoder: refused, typed });
    expect(await lookup(ckan, typed, { fetch: t.fetch })).toEqual({ state: 'no-exact-match' });
    expect(t.requests()).toHaveLength(0);
  });

  it('a Geocoder match with no ZIP gives source-unavailable and no candidate request', async () => {
    const noZip = structuredClone(woodwardGeocode);
    delete noZip.result.addressMatches[0].addressComponents.zip;
    const t = ckanTransport([row('LEAD')], { geocoder: noZip });
    const result = await lookup(ckan, TYPED, { fetch: t.fetch });
    expect(result).toEqual({ state: 'source-unavailable' });
    expect(t.requests()).toHaveLength(0);
  });
});
