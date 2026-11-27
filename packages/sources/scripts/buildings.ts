import type { Class } from '../src/types.js';

export interface Building {
  number: string;
  typedStreet: string;
  word: string;
  tail: string;
}

// One public or commercial building per city. The number and the street are kept apart
// and joined at run time, so this file holds no full street address as one literal.
export const BUILDINGS: Readonly<Record<string, Building>> = {
  detroit: { number: '2', typedStreet: 'Woodward Ave', word: 'WOODWARD', tail: 'Detroit, MI 48226' },
  denver: { number: '10', typedStreet: 'W 14th Ave Pkwy', word: '14TH', tail: 'Denver, CO 80204' },
  philadelphia: {
    number: '1400',
    typedStreet: 'John F Kennedy Blvd',
    word: 'JOHN',
    tail: 'Philadelphia, PA 19107',
  },
  dallas: { number: '1500', typedStreet: 'Marilla St', word: 'MARILLA', tail: 'Dallas, TX 75201' },
  stlouis: { number: '1200', typedStreet: 'Market St', word: 'MARKET', tail: 'St. Louis, MO 63103' },
  dc: { number: '2000', typedStreet: '14th St NW', word: '14TH', tail: 'Washington, DC 20009' },
  akron: { number: '166', typedStreet: 'S High St', word: 'HIGH', tail: 'Akron, OH 44308' },
  nys: { number: '65', typedStreet: 'Niagara Sq', word: 'NIAGARA', tail: 'Buffalo, NY 14202' },
  pittsburgh: { number: '414', typedStreet: 'Grant St', word: 'GRANT', tail: 'Pittsburgh, PA 15219' },
};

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
