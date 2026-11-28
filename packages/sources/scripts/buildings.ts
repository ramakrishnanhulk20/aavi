import { specs } from '../src/index.js';
import type { Class } from '../src/types.js';

export interface Building {
  number: string;
  typedStreet: string;
  word: string;
  tail: string;
}

// Each city's test building lives in its spec file, so this table has no city of its own.
// Copies are frozen so a script cannot change a spec's building by accident.
export const BUILDINGS: Readonly<Record<string, Building>> = Object.freeze(
  Object.fromEntries(
    [...specs].map(([key, spec]) => {
      const { number, typedStreet, word, tail } = spec.testBuilding;
      return [key, Object.freeze({ number, typedStreet, word, tail })];
    }),
  ),
);

export interface DemoEntry extends Building {
  expectedClass: Class;
}

// Two Detroit addresses the proof command looks up live. Kept apart from BUILDINGS so no
// fixture is ever recorded for them.
export const DEMO: readonly DemoEntry[] = [
  { number: '10062', typedStreet: 'Yosemite St', word: 'YOSEMITE', tail: 'Detroit, MI 48204', expectedClass: 'lead' },
  {
    number: '13651',
    typedStreet: 'E McNichols Rd',
    word: 'MCNICHOLS',
    tail: 'Detroit, MI 48205',
    expectedClass: 'unknown',
  },
];

export function buildingAddress(building: Building): string {
  return `${building.number} ${building.typedStreet}, ${building.tail}`;
}
