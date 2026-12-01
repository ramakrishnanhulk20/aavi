// Does not cover failed layer reads, malformed or out-of-range dates, the row-field date path, or the live city servers.
// sourceAsOf runs against the recorded layer files, served by a scripted fetch.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sourceAsOf } from '../src/asof.js';
import { specFor } from '../src/specs.js';
import type { Deps, SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';

function layer(key: string): any {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${key}/layer.json`, import.meta.url)), 'utf8'));
}

function spec(key: string): SourceSpec {
  const found = specFor(key);
  if (found === undefined) throw new Error(`test setup: no spec for ${key}`);
  return found;
}

function day(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function setup(key: string, gate: boolean) {
  // The recorder keeps only the inner resource for CKAN, so the server's wrapper is put back here.
  const fake = createFakeFetch(() => ({
    json: specFor(key)?.dialect === 'ckan' ? { success: true, result: layer(key) } : layer(key),
  }));
  const gateLabels: string[] = [];
  const now = vi.fn(() => new Date('2031-05-06T12:00:00Z'));
  const deps: Deps = {
    fetch: fake.fetch,
    now,
    beforeRequest: async (label) => {
      gateLabels.push(label);
      return gate;
    },
  };
  return { fake, gateLabels, now, deps };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('sourceAsOf', () => {
  it('gives the layer edit date for an ArcGIS source', async () => {
    const { deps } = setup('akron', true);
    expect(await sourceAsOf(spec('akron'), deps)).toEqual({
      date: day(layer('akron').editingInfo.dataLastEditDate),
      basis: 'layer last edited',
    });
  });

  it('gives the dataset update day for a Socrata source', async () => {
    const { deps } = setup('norfolk', true);
    expect(await sourceAsOf(spec('norfolk'), deps)).toEqual({
      date: day(layer('norfolk').rowsUpdatedAt * 1000),
      basis: 'dataset last updated',
    });
  });

  it('gives the recorded day for a CKAN source', async () => {
    const { deps } = setup('pittsburgh', true);
    expect(await sourceAsOf(spec('pittsburgh'), deps)).toEqual({
      date: layer('pittsburgh').last_modified.slice(0, 10),
      basis: 'dataset last updated',
    });
  });

  it('gives "date not published" for a source with no date, without a request', async () => {
    const { deps, fake, gateLabels } = setup('akron', true);
    expect(await sourceAsOf(spec('dc'), deps)).toBe('date not published');
    expect(fake.calls()).toBe(0);
    expect(gateLabels).toEqual([]);
  });

  it('gives "date unavailable" for a source whose date lives on a row, without a request', async () => {
    const { deps, fake, gateLabels } = setup('akron', true);
    expect(await sourceAsOf(spec('denver'), deps)).toBe('date unavailable');
    expect(fake.calls()).toBe(0);
    expect(gateLabels).toEqual([]);
  });

  it.each(['akron', 'norfolk', 'pittsburgh'])('calls the gate once, with the spec key, for %s', async (key) => {
    const { deps, fake, gateLabels } = setup(key, true);
    await sourceAsOf(spec(key), deps);
    expect(gateLabels).toEqual([key]);
    expect(fake.calls()).toBe(1);
  });

  it.each(['akron', 'norfolk', 'pittsburgh'])('gives "date unavailable" and sends nothing when the gate says no for %s', async (key) => {
    const { deps, fake, gateLabels } = setup(key, false);
    expect(await sourceAsOf(spec(key), deps)).toBe('date unavailable');
    expect(gateLabels).toEqual([key]);
    expect(fake.calls()).toBe(0);
  });

  it.each(['akron', 'norfolk', 'pittsburgh', 'dc', 'denver'])('never reads the clock for %s', async (key) => {
    const { deps, now } = setup(key === 'dc' || key === 'denver' ? 'akron' : key, true);
    const wall = vi.spyOn(Date, 'now');
    await sourceAsOf(spec(key), deps);
    expect(now).not.toHaveBeenCalled();
    expect(wall).not.toHaveBeenCalled();
  });
});
