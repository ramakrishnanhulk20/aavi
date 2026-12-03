import { asciiUpper } from './address.js';
import { engineKeyFor } from './classify.js';

// Only a denial word stops a lead name from raising. A hedge word makes it lift to unknown instead (hedgedLead).
const DENIALS: ReadonlySet<string> = new Set([
  'NON', 'NOT', 'NO', 'UNLIKELY', 'UNLILKELY',
]);

// Whole words only, so "Leader" and "Pbx" do not count. Cities misspell galvanized, so the pattern is loose. Digits are split off first, so "Galvanized1/2" reads as the word GALVANIZED.
const GALVANIZED_WORD = /^(?:[GC]ALA?V[A-Z]*|GIP|GSLRR)$/;

// One split for both predicates: a word is a run of letters or a run of digits, so "PB1" is PB and 1.
function wordsOf(key: string): string[] {
  const text = asciiUpper(engineKeyFor(key) ?? '');
  return text.match(/[A-Z]+|[0-9]+/g) ?? [];
}

// A denial stops only the LEAD or PB word directly after it.
export function namesLead(key: string): boolean {
  const words = wordsOf(key);
  return words.some(
    (w, i) => (w === 'LEAD' || w === 'PB') && !(i > 0 && DENIALS.has(words[i - 1]!)),
  );
}

// The one list of hedge words. A value that names lead and holds one of them is a guess, not a record of lead.
const HEDGES: ReadonlySet<string> = new Set(['LIKELY', 'COULD', 'UNKNOWN']);

export function hedgedLead(key: string): boolean {
  return namesLead(key) && wordsOf(key).some((w) => HEDGES.has(w));
}

// Galvanized has no denial: a city that writes "NO LEAD, GALVANIZED" still has a galvanized part.
export function namesGalvanized(key: string): boolean {
  return wordsOf(key).some((w) => GALVANIZED_WORD.test(w));
}