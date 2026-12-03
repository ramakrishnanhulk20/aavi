// Does not cover names other than the shared join key, other dialects, or the hash function itself.
// The spec is a joined CKAN shape built here from the registered Pittsburgh spec with both join keys
// given one name. No city column list is claimed and no home address is used.
import { describe, expect, it } from 'vitest';
import { fieldCoverage, specFingerprint, type FieldInfo } from '../src/feed.js';
import { specFor } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { liveNames } from './helpers/fieldListStub.js';

const SHARED = 'JOIN_ID';

function sharedKeySpec(): SourceSpec {
  const base = specFor('pittsburgh') as SourceSpec;
  if (base.addressTable === undefined) throw new Error('test setup: the base spec has no address table');
  return { ...base, addressTable: { ...base.addressTable, key: SHARED, leadKey: SHARED } };
}

// Every name the spec covers as the live list writes it, plus both prefixed forms of the shared key.
function liveList(spec: SourceSpec, typeOfLeadKey: string): FieldInfo[] {
  const names = new Set([...liveNames(spec), `a.${SHARED}`, `l.${SHARED}`]);
  return [...names].map((name) => ({ name, type: name === `l.${SHARED}` ? typeOfLeadKey : 'text' }));
}

describe('C14: a name read from both tables', () => {
  it('C14: a spec whose two join keys share a name covers a.<name> and l.<name>', () => {
    const spec = sharedKeySpec();
    expect(fieldCoverage(spec).length).toBeGreaterThan(0);
    const live = liveNames(spec);
    expect(live).toContain(`a.${SHARED}`);
    expect(live).toContain(`l.${SHARED}`);
  });

  it('C14: a change to the lead table key field changes specFingerprint', () => {
    const spec = sharedKeySpec();
    const before = specFingerprint(spec, liveList(spec, 'text'));
    const after = specFingerprint(spec, liveList(spec, 'int'));
    expect(before).not.toBe('fields-missing');
    expect(after).not.toBe('fields-missing');
    expect(after).not.toBe(before);
  });
});
