import type { Part, SourceSpec } from './types.js';

export interface DeclaredPart {
  path: string;
  slot: 'wholeLine' | 'utilitySide' | 'homeSide';
  role: 'official' | 'raise-only';
  part: Part;
}

export interface SpecFieldName {
  name: string;
  path: string;
  // A join key is read by the join, not by a row's own value, so the duplicate-name check skips it.
  join: boolean;
  // The table the name is read from. Only a spec with a second table has an address table; otherwise every name is the lead's.
  table: 'address' | 'lead';
}

export type FieldTable = SpecFieldName['table'];

// The table a field is queried from, by its name: the address columns live in the address table, everything else in the lead table.
// A query names a column only by its name, so this is the one rule the SQL columns follow.
export function tableOfField(spec: SourceSpec, field: string): FieldTable {
  if (spec.addressTable === undefined) return 'lead';
  return field === spec.addressField ||
    field === spec.houseNumberField ||
    field === spec.zipField ||
    field === spec.fractionField ||
    field === spec.unitField ||
    field === spec.cityField
    ? 'address'
    : 'lead';
}

const ADDRESS_PATHS = new Set(['addressField', 'cityField', 'zipField', 'houseNumberField', 'fractionField', 'unitField', 'addressTable.key']);

// Every field name a spec reads, in the order the duplicate-name check reports them, each tagged with the table that
// reads it. A name read from both tables appears once per table. The fingerprint coverage and that check both come from this one list.
export function specFieldNames(spec: SourceSpec): SpecFieldName[] {
  const out: SpecFieldName[] = [];
  const add = (name: string, path: string, join = false): void => {
    const table = spec.addressTable !== undefined && ADDRESS_PATHS.has(path) ? 'address' : 'lead';
    out.push({ name, path, join, table });
  };
  add(spec.addressField, 'addressField');
  if (spec.exclude) add(spec.exclude.field, 'exclude.field');
  if (spec.asOf.kind === 'row-field') add(spec.asOf.field, 'asOf.field');
  if (spec.cityField !== undefined) add(spec.cityField, 'cityField');
  if (spec.zipField !== undefined) add(spec.zipField, 'zipField');
  if (spec.houseNumberField !== undefined) add(spec.houseNumberField, 'houseNumberField');
  if (spec.fractionField !== undefined) add(spec.fractionField, 'fractionField');
  if (spec.unitField !== undefined) add(spec.unitField, 'unitField');
  for (const declared of declaredParts(spec)) add(declared.part.field, `${declared.path}.field`);
  if (spec.addressTable !== undefined) {
    add(spec.addressTable.key, 'addressTable.key', true);
    add(spec.addressTable.leadKey, 'addressTable.leadKey', true);
  }
  return out;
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
