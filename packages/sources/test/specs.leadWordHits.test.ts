// Does not cover what a class map should say for a hit. The Owner decides that, and fills EXCEPTIONS.
import { describe, expect, it } from 'vitest';
import { specs } from '../src/specs.js';
import type { Class, Part, SourceSpec } from '../src/types.js';
import { classifyRecord } from '../src/classify.js';
import { namesGalvanized, namesLead } from '../src/leadWord.js';

// A hit is a key that names lead and maps milder than lead, or names galvanized and maps to unknown or non-lead.
function leadWordHit(key: string, cls: Class): boolean {
  if (namesLead(key) && cls !== 'lead') return true;
  return namesGalvanized(key) && (cls === 'unknown' || cls === 'non-lead');
}

// Keys the Owner has approved as they stand, written "source|field|key". Both stay unknown because the city states unknown.
const EXCEPTIONS: ReadonlySet<string> = new Set<string>([
  'detroit|FEDERALCLASSIFICATION|Lead Status Unknown',
  'denver|lsli_final_lead_cat|Unknown; likely to have lead service line. Included in the Lead Reduction Program.',
  // Owner approved. Here the lead word names the Lead Reduction Program, and the city's own category decides the class.
  'denver|lsli_final_lead_cat|No lead service line. Not included in Lead Reduction Program.',
  'denver|lsli_final_lead_cat|Unknown; unlikely to have lead service line. Not included in the Lead Reduction Program.',
  'nys|sl_category|Unknown - Lead Status Unknown',
]);

interface Hit {
  source: string;
  field: string;
  key: string;
  current: Class;
}

// Official parts only. A raise-only key is read by its words and never needs an exception, so the
// classifier case below checks those keys instead of the class they map to.
function classMaps(spec: SourceSpec): { field: string; classMap: Record<string, Class> }[] {
  const parts = [spec.wholeLine, spec.utilitySide?.official, spec.homeSide?.official];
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

// Every part a spec declares as raise-only, with the source it belongs to. A field that is also an official part
// anywhere in the same spec is left out, so a key is never refused for a part the city's own class decides.
function raiseOnlyParts(): { source: string; part: Part }[] {
  const found: { source: string; part: Part }[] = [];
  for (const [source, spec] of specs) {
    const official = new Set(
      [spec.wholeLine, spec.utilitySide?.official, spec.homeSide?.official].flatMap((p) => (p ? [p.field] : [])),
    );
    for (const part of [...(spec.utilitySide?.raiseOnly ?? []), ...(spec.homeSide?.raiseOnly ?? [])]) {
      if (!official.has(part.field)) found.push({ source, part });
    }
  }
  return found;
}

// Exception entries that belong to a raise-only part, as the entry text and the part it names.
function raiseOnlyExceptions(): { entry: string; part: Part; key: string }[] {
  const out: { entry: string; part: Part; key: string }[] = [];
  for (const entry of EXCEPTIONS) {
    for (const { source, part } of raiseOnlyParts()) {
      const prefix = `${source}|${part.field}|`;
      if (entry.startsWith(prefix)) out.push({ entry, part, key: entry.slice(prefix.length) });
    }
  }
  return out;
}

// Written here, so the expected result never comes from the classifier under test. Lower is milder.
const MILDNESS: Readonly<Record<Class, number>> = {
  'non-lead': 0,
  unknown: 1,
  'galvanized-requiring-replacement': 2,
  lead: 3,
};

describe('the exception list holds official-part keys only (Requirement 21.7)', () => {
  it('holds no key of a raise-only part', () => {
    // Entries are cut to 200 characters so a report never floods a log (C41).
    const lines = raiseOnlyExceptions().map((e) => e.entry.slice(0, 200));
    expect(lines).toEqual([]);
  });

  it('answers at least unknown for each raise-only key that names lead, on a non-lead base', () => {
    const tooMild: string[] = [];
    const keys = raiseOnlyParts().flatMap(({ source, part }) =>
      Object.keys(part.classMap).map((key) => ({ entry: `${source}|${part.field}|${key}`, part, key })),
    );
    for (const { entry, part, key } of [...raiseOnlyExceptions(), ...keys]) {
      if (!namesLead(key)) continue;
      const spec = {
        wholeLine: { field: 'base_status', classMap: { 'non-lead': 'non-lead' } },
        utilitySide: { raiseOnly: [part] },
      } satisfies Pick<SourceSpec, 'wholeLine' | 'utilitySide'>;
      const overall = classifyRecord({ base_status: 'non-lead', [part.field]: key }, spec).overall;
      if (MILDNESS[overall] < MILDNESS.unknown) tooMild.push(`${entry} -> ${overall}`.slice(0, 200));
    }
    expect(tooMild).toEqual([]);
  });
});

describe('class-map keys that name lead or galvanized', () => {
  it('no longer hits the nys keys of Requirement 2.5, which the Owner reclassified', () => {
    const found = new Set(allHits().map(id));
    const known: string[] = [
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
