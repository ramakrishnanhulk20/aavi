// Covers namesLead and namesGalvanized on generated values only. It does not cover the St. Louis cases, the class maps in the city specs, or hedge words lifting to unknown (task 39).
// Every expected value is worked out here, with this file's own word scan. No test calls a predicate to get its expected answer.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { namesGalvanized, namesLead } from '../src/leadWord.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const DENIAL = ['NON', 'NOT', 'NO', 'UNLIKELY', 'UNLILKELY'] as const;
const RESERVED = new Set<string>(['LEAD', 'PB', ...DENIAL]);
const HEDGE_LOOKING = ['LIKELY', 'COULD', 'POSSIBLE', 'SUSPECTED', 'UNKNOWN', 'UNKNOW'];

// A plain word is letters only or digits only, so it never splits into LEAD, PB or a denial.
const randomLetters = fc
  .stringMatching(/^[A-Za-z]{1,8}$/)
  .filter((w) => !RESERVED.has(w.toUpperCase()));
const plainWord = fc.oneof(fc.constantFrom(...HEDGE_LOOKING), randomLetters, fc.stringMatching(/^[0-9]{1,4}$/));
const separator = fc.stringMatching(/^[ \-_/,.;:()]{1,3}$/);
const leadWord = fc.constantFrom('LEAD', 'PB', 'lead', 'Pb');
const denialWord = fc.constantFrom(...DENIAL);

type Chunk =
  | { kind: 'plain'; words: string[] }
  | { kind: 'denial'; words: string[] }
  | { kind: 'denied'; words: string[] }
  | { kind: 'free'; words: string[] };

const plainChunk = plainWord.map((w): Chunk => ({ kind: 'plain', words: [w] }));
const denialChunk = denialWord.map((w): Chunk => ({ kind: 'denial', words: [w] }));
const deniedChunk = fc.tuple(denialWord, leadWord).map(([d, l]): Chunk => ({ kind: 'denied', words: [d, l] }));
const freeChunk = leadWord.map((l): Chunk => ({ kind: 'free', words: [l] }));

// A free LEAD or PB word must not sit directly after a lone denial word.
function freeIsFree(chunks: Chunk[]): boolean {
  return chunks.every((c, i) => c.kind !== 'free' || i === 0 || chunks[i - 1]!.kind !== 'denial');
}

function render(chunks: Chunk[], seps: string[]): string {
  const words = chunks.flatMap((c) => c.words);
  return words.map((w, i) => (i === 0 ? w : (seps[i - 1] ?? ' ') + w)).join('');
}

const seps = fc.array(separator, { minLength: 14, maxLength: 14 });

describe('Feature: m8-fixes-2, Property 13: Only a Denial_Word stops a lead name from raising', () => {
  // **Validates: Requirements 4.14, 20.2, 20.3**
  it('names lead when some LEAD or PB word has no denial word directly before it', () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.oneof(plainChunk, denialChunk, deniedChunk, freeChunk), { maxLength: 6 })
          .filter((cs) => freeIsFree(cs) && cs.some((c) => c.kind === 'free')),
        seps,
        (chunks, s) => {
          expect(namesLead(render(chunks, s))).toBe(true);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });

  // **Validates: Requirements 4.14, 20.3**
  it('names lead through the second word in "NOT LEAD OR PB"', () => {
    expect(namesLead('NOT LEAD OR PB')).toBe(true);
    expect(namesLead('LEAD - NOT REPLACED')).toBe(true);
    expect(namesLead('PB, NO GOOSENECK')).toBe(true);
  });

  // **Validates: Requirements 4.14, 20.2**
  it('names lead with a hedge-looking word beside LEAD', () => {
    fc.assert(
      fc.property(fc.constantFrom(...HEDGE_LOOKING), leadWord, fc.boolean(), (hedge, lead, before) => {
        expect(namesLead(before ? `${hedge} ${lead}` : `${lead} ${hedge}`)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // **Validates: Requirements 4.14, 20.2**
  it('does not name lead when a denial word sits directly before every LEAD and PB word', () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.oneof(plainChunk, denialChunk, deniedChunk), { maxLength: 6 })
          .filter((cs) => cs.some((c) => c.kind === 'denied')),
        seps,
        (chunks, s) => {
          expect(namesLead(render(chunks, s))).toBe(false);
        },
      ),
      { numRuns: RUNS_HEAVY },
    );
  });
});

// The old split: runs of letters and digits.
function oldWords(value: string): string[] {
  return value.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
}
// The new split: a break at every change between a letter and a digit and at every other character.
function newWords(value: string): string[] {
  return value.toUpperCase().match(/[A-Z]+|[0-9]+/g) ?? [];
}

const GLUE_PIECES = ['LEAD', 'PB', 'lead', 'pb', 'NOT', 'NO', 'NON', 'UNLIKELY', 'Copper', 'REPLACED', 'GOOSENECK', 'LIKELY', '1', '2', '3/4', 'PB1', 'LEAD2', '1PB', 'X9'];
const glueSeps = ['', ' ', '-', ', ', '/', '.'];
const glueValue = fc
  .array(fc.tuple(fc.constantFrom(...GLUE_PIECES), fc.constantFrom(...glueSeps)), { maxLength: 6 })
  .map((pairs) => pairs.map(([p, s]) => p + s).join(''));

describe('Feature: m8-fixes-2, Property 19: A value that named lead under the old word split still names lead', () => {
  // **Validates: Requirements 20.1, 20.2, 20.3, 20.10**
  it('keeps the name unless a denial word sits directly before every LEAD and PB word of the new split', () => {
    fc.assert(
      fc.property(glueValue, (value) => {
        fc.pre(oldWords(value).some((w) => w === 'LEAD' || w === 'PB'));
        const words = newWords(value);
        const leadAt = words.flatMap((w, i) => (w === 'LEAD' || w === 'PB' ? [i] : []));
        const everyDenied = leadAt.every((i) => i > 0 && (DENIAL as readonly string[]).includes(words[i - 1]!));
        expect(namesLead(value)).toBe(!everyDenied);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

const GALV_WORDS = ['GALV', 'GALVANIZED', 'Galavanized', 'Calvanized', 'GIP', 'GSLRR', 'galv'];
const galvValue = fc
  .record({
    word: fc.constantFrom(...GALV_WORDS),
    digitBefore: fc.constantFrom('', '1', '34'),
    digitAfter: fc.constantFrom('', '1', '2'),
    denials: fc.array(denialWord, { minLength: 1, maxLength: 3 }),
    others: fc.array(fc.oneof(plainWord, leadWord), { maxLength: 3 }),
    seps: fc.array(separator, { minLength: 8, maxLength: 8 }),
    order: fc.infiniteStream(fc.nat()),
  })
  .map((r) => {
    const words = [...r.others];
    const it = r.order[Symbol.iterator]();
    for (const w of [r.digitBefore + r.word + r.digitAfter, ...r.denials]) {
      words.splice((it.next().value as number) % (words.length + 1), 0, w);
    }
    return words.map((w, i) => (i === 0 ? w : (r.seps[i - 1] ?? ' ') + w)).join('');
  });

describe('Feature: m8-fixes-2, Property 20: Galvanized has no denial', () => {
  // **Validates: Requirements 20.5**
  it('names galvanized when a galvanized word appears with any denial word anywhere', () => {
    fc.assert(
      fc.property(galvValue, (value) => {
        expect(namesGalvanized(value)).toBe(true);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // **Validates: Requirements 20.5**
  it('names galvanized in "GIP1", "1GALV", "GSLRR2" and "NO LEAD, GALVANIZED"', () => {
    for (const v of ['GIP1', '1GALV', 'GSLRR2', 'NO LEAD, GALVANIZED']) {
      expect(namesGalvanized(v), v).toBe(true);
    }
  });
});
