import detroit from '../sources/detroit.json' with { type: 'json' };
import denver from '../sources/denver.json' with { type: 'json' };
import philadelphia from '../sources/philadelphia.json' with { type: 'json' };
import dallas from '../sources/dallas.json' with { type: 'json' };
import stlouis from '../sources/stlouis.json' with { type: 'json' };
import dc from '../sources/dc.json' with { type: 'json' };
import akron from '../sources/akron.json' with { type: 'json' };
import nys from '../sources/nys.json' with { type: 'json' };
import pittsburgh from '../sources/pittsburgh.json' with { type: 'json' };
import { assertValidSpec } from './spec.js';
import type { SourceSpec } from './types.js';

// A Map, so inherited names such as "constructor" and "__proto__" are never found.
// A bundled file that fails validation throws here, so a bad spec is never served.
function register(entries: ReadonlyArray<readonly [string, unknown]>): ReadonlyMap<string, SourceSpec> {
  const map = new Map<string, SourceSpec>();
  for (const [name, spec] of entries) {
    assertValidSpec(spec);
    if (spec.key !== name) throw new Error('a bundled spec key does not match its registered name');
    map.set(name, spec);
  }
  return map;
}

export const specs: ReadonlyMap<string, SourceSpec> = register([
  ['detroit', detroit],
  ['denver', denver],
  ['philadelphia', philadelphia],
  ['dallas', dallas],
  ['stlouis', stlouis],
  ['dc', dc],
  ['akron', akron],
  ['nys', nys],
  ['pittsburgh', pittsburgh],
]);

export function specFor(key: string): SourceSpec | undefined {
  if (typeof key !== 'string') return undefined;
  return specs.get(key);
}

export const detroitSpec: SourceSpec = specFor('detroit') as SourceSpec;
