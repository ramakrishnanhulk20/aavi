import type { Part, SourceSpec } from './types.js';

export interface DeclaredPart {
  path: string;
  slot: 'wholeLine' | 'utilitySide' | 'homeSide';
  role: 'official' | 'raise-only';
  part: Part;
}

// The one place the field order is written down: whole line, utility official, utility
// raise-only, home official, home raise-only. Query fields, census keys and the validator's
// duplicate check all follow it.
export function declaredParts(spec: SourceSpec): DeclaredPart[] {
  const out: DeclaredPart[] = [];
  if (spec.wholeLine) {
    out.push({ path: 'wholeLine', slot: 'wholeLine', role: 'official', part: spec.wholeLine });
  }
  for (const slot of ['utilitySide', 'homeSide'] as const) {
    const side = spec[slot];
    if (!side) continue;
    if (side.official) {
      out.push({ path: `${slot}.official`, slot, role: 'official', part: side.official });
    }
    side.raiseOnly?.forEach((part, i) => {
      out.push({ path: `${slot}.raiseOnly[${i}]`, slot, role: 'raise-only', part });
    });
  }
  return out;
}
