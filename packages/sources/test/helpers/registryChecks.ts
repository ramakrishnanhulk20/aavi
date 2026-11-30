// Does not cover what a spec holds, or whether a building is valid. These checks look only at which
// keys a registry holds and how many building address forms a table yields.
// Each returns a list of problems. An empty list is a pass. `exactCount` exists so a test can show
// that a hard-coded city count would fail once a city is added. No real test passes it.
import type { Building } from '../../scripts/buildings.js';
import type { SourceSpec } from '../../src/types.js';
import { KNOWN_NINE_KEYS } from './privacyScan.js';

export interface CountOption {
  exactCount?: number;
}

// Every one of the nine original keys is registered and stored under its own key. More keys are fine.
export function originalNineProblems(
  registry: ReadonlyMap<string, SourceSpec>,
  { exactCount }: CountOption = {},
): string[] {
  const problems: string[] = [];
  for (const key of KNOWN_NINE_KEYS) {
    const spec = registry.get(key);
    if (spec === undefined) problems.push(`${key}: not registered`);
    else if (spec.key !== key) problems.push(`${key}: stored under a spec with another key`);
  }
  if (exactCount !== undefined && registry.size !== exactCount) {
    problems.push(`registry holds ${registry.size} cities, expected exactly ${exactCount}`);
  }
  return problems;
}

// The three address forms a script literal must never hold, for each building.
export function buildingForms(buildings: Readonly<Record<string, Building>>): string[] {
  return Object.values(buildings).flatMap((b) => [
    `${b.number} ${b.typedStreet}`,
    `${b.number} ${b.typedStreet}, ${b.tail}`,
    `${b.number} ${b.typedStreet} ${b.tail}`,
  ]);
}

// The table holds the nine original keys, and yields three forms per entry whatever the entry count.
export function buildingFormProblems(
  buildings: Readonly<Record<string, Building>>,
  { exactCount }: CountOption = {},
): string[] {
  const problems: string[] = [];
  for (const key of KNOWN_NINE_KEYS) {
    if (buildings[key] === undefined) problems.push(`${key}: no building`);
  }
  const entries = Object.keys(buildings).length;
  const forms = buildingForms(buildings).length;
  if (forms !== 3 * entries) problems.push(`${forms} forms for ${entries} buildings`);
  if (exactCount !== undefined && forms !== 3 * exactCount) {
    problems.push(`${forms} forms, expected exactly ${3 * exactCount}`);
  }
  return problems;
}
