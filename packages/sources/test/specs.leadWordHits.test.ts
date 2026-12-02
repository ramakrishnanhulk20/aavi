// Does not cover what a class map should say for a hit. The Owner decides that, and fills EXCEPTIONS.
import { describe, expect, it } from 'vitest';
import { specs } from '../src/specs.js';
import type { Class, SourceSpec } from '../src/types.js';
import { leadWordHit } from './leadWordPredicate.property.test.js';

// Keys the Owner has approved as they stand, written "source|field|key". Both stay unknown because the city states unknown.
const EXCEPTIONS: ReadonlySet<string> = new Set<string>([
  'nys|current_public_side_sl|Unknown but likely Lead including lead-lined galvanized',
  'nys|customer_sl_material|Unknown but Could be Lead including lead-lined galvanized',
]);

interface Hit {
  source: string;
  field: string;
  key: string;
  current: Class;
}

function classMaps(spec: SourceSpec): { field: string; classMap: Record<string, Class> }[] {
  const parts = [
    spec.wholeLine,
    spec.utilitySide?.official,
    ...(spec.utilitySide?.raiseOnly ?? []),
    spec.homeSide?.official,
    ...(spec.homeSide?.raiseOnly ?? []),
  ];
  return parts.flatMap((p) => (p ? [{ field: p.field, classMap: p.classMap as Record<string, Class> }] : []));
}

function allHits(): Hit[] {
  const hits: Hit[] = [];
  for (const [source, spec] of specs) {
    for (const { field, classMap } of classMaps(spec)) {
      for (const [key, current] of Object.entries(classMap)) {
        if (leadWordHit(key, current)) hits.push({ source, field, key, current });
      }
    }
  }
  return hits;
}

const id = (h: Hit) => `${h.source}|${h.field}|${h.key}`;

describe('class-map keys that name lead or galvanized', () => {
  it('no longer hits the nys keys of Requirement 2.5, which the Owner reclassified', () => {
    const found = new Set(allHits().map(id));
    const known = [
      'nys|customer_sl_material|Copper/Lead',
      'nys|customer_sl_material|PB',
      'nys|customer_sl_material|Galvanized/Lead?',
      'nys|customer_sl_material|GSLRR',
      'nys|customer_sl_material|Galavnized',
      'nys|customer_sl_material|Galavanized',
      'nys|customer_sl_material|PEX to GIP',
      'nys|current_public_side_sl|Iron Calvanized & Copper',
    ];
    for (const k of known) expect(found.has(k), k).toBe(false);
  });

  it('has no hit outside the Exception_List', () => {
    const open = allHits().filter((h) => !EXCEPTIONS.has(id(h)));
    // One line per hit, each cut to 200 characters, so a report never floods a log (C41).
    const lines = open.map((h) => `${id(h)} -> ${h.current}`.slice(0, 200));
    expect(lines).toEqual([]);
  });
});
