// Does not cover checkTown, checkZip, rowQuery or runPool on their own, the Geocoder reply shapes, or the real network.
// The Geocoder is a local stand-in that answers by the address text it is sent, so each branch is reached on purpose.
import { describe, expect, it } from 'vitest';
import type { HomeKey } from '../src/address.js';
import { confirmCandidates, GeocoderFailed, rowPasses, toConfirmResult } from '../src/confirm.js';
import type { FeedRow } from '../src/feed.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { frozenConfirmCandidates } from './helpers/frozenConfirm.js';

const spec: SourceSpec = {
  key: 'example',
  name: 'Example',
  order: 1,
  testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
  fieldsHash: '0'.repeat(64),
  publisherPage: 'https://example.org/',
  dialect: 'arcgis',
  endpoint: 'https://example.org/FeatureServer/0',
  locality: { city: 'Detroit', state: 'MI', stateFips: '26', placeGeoids: ['2622000'] },
  addressField: 'ADDR',
  addressPattern: 'prefix',
  cityField: 'TOWN',
  zipField: 'ZIPCODE',
  asOf: { kind: 'none' },
};

const TARGET = ['2', 'WOODWARD', 'AVE,', 'DETROIT,', 'MI,', '48226'].join(' ');
const OTHER = ['4', 'WOODWARD', 'AVE,', 'DETROIT,', 'MI,', '48226'].join(' ');
const HOME: HomeKey = { houseNumber: '2', suffix: null, streetPart: 'WOODWARD', zip: '48226', town: 'DETROIT' };

const street = (n: string): string => `${n} Woodward Ave`;

function row(over: Record<string, unknown> = {}): FeedRow {
  return { ADDR: street('2'), TOWN: 'Detroit', ZIPCODE: '48226', ...over } as FeedRow;
}

// Replies by the house number that leads the queried address.
function geocoder(answers: Record<string, string[]>, fail = false): { deps: Deps; calls: string[] } {
  const calls: string[] = [];
  const fetchStub = (async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const query = url.searchParams.get('address') ?? '';
    calls.push(query);
    if (fail) return new Response('{}', { status: 500 });
    const matches = (answers[query.split(' ')[0] ?? ''] ?? []).map((matchedAddress) => ({
      matchedAddress,
      addressComponents: {},
    }));
    return new Response(JSON.stringify({ result: { addressMatches: matches } }), { status: 200 });
  }) as typeof fetch;
  return { deps: { fetch: fetchStub }, calls };
}

describe('rowPasses', () => {
  it('drops a row whose town differs, without a Geocoder call', async () => {
    const g = geocoder({});
    expect(await rowPasses(spec, row({ TOWN: 'Dearborn' }), HOME, TARGET, g.deps)).toBe('drop-town-differs');
    expect(g.calls).toEqual([]);
  });

  it('drops a row whose ZIP differs, without a Geocoder call', async () => {
    const g = geocoder({});
    expect(await rowPasses(spec, row({ ZIPCODE: '48201' }), HOME, TARGET, g.deps)).toBe('drop-zip-differs');
    expect(g.calls).toEqual([]);
  });

  it('drops on a proven difference even when the other value is unusable', async () => {
    const g = geocoder({});
    expect(await rowPasses(spec, row({ TOWN: '', ZIPCODE: '48201' }), HOME, TARGET, g.deps)).toBe('drop-zip-differs');
  });

  it('leaves a row unconfirmed when the town is unusable', async () => {
    const g = geocoder({});
    expect(await rowPasses(spec, row({ TOWN: '  ' }), HOME, TARGET, g.deps)).toBe('unconfirmed-town-unusable');
    expect(g.calls).toEqual([]);
  });

  it('leaves a row unconfirmed when the ZIP is unusable', async () => {
    const g = geocoder({});
    expect(await rowPasses(spec, row({ ZIPCODE: null }), HOME, TARGET, g.deps)).toBe('unconfirmed-zip-unusable');
    expect(g.calls).toEqual([]);
  });

  it('leaves a row unconfirmed when the address is unusable', async () => {
    const g = geocoder({});
    expect(await rowPasses(spec, row({ ADDR: '' }), HOME, TARGET, g.deps)).toBe('unconfirmed-address-unusable');
    expect(g.calls).toEqual([]);
  });

  it('leaves a row unconfirmed when the Geocoder gives no match', async () => {
    const g = geocoder({ '2': [] });
    expect(await rowPasses(spec, row(), HOME, TARGET, g.deps)).toBe('unconfirmed-geocoder-matches-not-one');
    expect(g.calls).toHaveLength(1);
  });

  it('leaves a row unconfirmed when the Geocoder gives two matches', async () => {
    const g = geocoder({ '2': [TARGET, OTHER] });
    expect(await rowPasses(spec, row(), HOME, TARGET, g.deps)).toBe('unconfirmed-geocoder-matches-not-one');
  });

  it('drops a row when exactly one match differs from the target', async () => {
    const g = geocoder({ '4': [OTHER] });
    expect(await rowPasses(spec, row({ ADDR: street('4') }), HOME, TARGET, g.deps)).toBe('drop-geocodes-elsewhere');
  });

  it('keeps a row when exactly one match equals the target', async () => {
    const g = geocoder({ '2': [TARGET] });
    expect(await rowPasses(spec, row(), HOME, TARGET, g.deps)).toBe('keep');
    expect(g.calls).toHaveLength(1);
  });

  it('throws GeocoderFailed when the Geocoder call fails', async () => {
    const g = geocoder({}, true);
    await expect(rowPasses(spec, row(), HOME, TARGET, g.deps)).rejects.toBeInstanceOf(GeocoderFailed);
  });
});

describe('confirmCandidates against the frozen 0.7.0 copy', () => {
  it('keeps and leaves unconfirmed the same rows on a fixed example', async () => {
    const rows: FeedRow[] = [
      row(),
      row({ ADDR: street('4') }),
      row({ TOWN: 'Dearborn' }),
      row({ ZIPCODE: '' }),
      row({ ADDR: street('6') }),
    ];
    const answers = { '2': [TARGET], '4': [OTHER], '6': [TARGET, OTHER] };
    const now = await confirmCandidates(spec, HOME, TARGET, rows, geocoder(answers).deps);
    const then = await frozenConfirmCandidates(spec, HOME, TARGET, rows, geocoder(answers).deps);
    expect(now).not.toBe('failed');
    expect(then).not.toBe('failed');
    if (now !== 'failed' && then !== 'failed') {
      expect({ kept: now.kept, unconfirmed: now.unconfirmed }).toEqual(then);
      expect(now.verdicts.map(toConfirmResult)).toEqual(
        rows.map((r) => (now.kept.includes(r) ? 'keep' : now.unconfirmed.includes(r) ? 'unconfirmed' : 'drop')),
      );
    }
    expect(now).not.toBe('failed');
    if (now !== 'failed') {
      expect(now.kept).toEqual([rows[0]]);
      expect(now.unconfirmed).toEqual([rows[3], rows[4]]);
    }
  });

  it('gives failed in both when the Geocoder fails', async () => {
    const rows = [row()];
    expect(await confirmCandidates(spec, HOME, TARGET, rows, geocoder({}, true).deps)).toBe('failed');
    expect(await frozenConfirmCandidates(spec, HOME, TARGET, rows, geocoder({}, true).deps)).toBe('failed');
  });
});
