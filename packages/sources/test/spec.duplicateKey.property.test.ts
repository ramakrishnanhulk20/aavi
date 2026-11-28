// Does not cover: the generator, agent-scope or the real spec files (see spec.duplicateKey.test.ts),
// invalid JSON, or white space between tokens, which the scan skips without reading.
// The reference is built from the generated entries, never from JSON.parse, because parsing
// collapses a repeat before anything can look at it.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { findRepeatedKey } from '../src/repeatedKey.js';
import { parseSpec, SpecError } from '../src/spec.js';
import { sourceSpec } from './helpers/generators.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

type Json = Scalar | JsonList | JsonObject;
type Scalar = { kind: 'scalar'; text: string };
interface JsonList {
  kind: 'list';
  items: Json[];
}
interface Entry {
  key: string;
  // Written with a \u escape for every UTF-16 unit instead of JSON.stringify.
  escaped: boolean;
  value: Json;
}
interface JsonObject {
  kind: 'object';
  entries: Entry[];
}

// A small alphabet, so equal keys come up often. It holds quotes, backslashes, a slash,
// a control character, accents and a character outside the basic plane.
const keyArb = fc.string({
  unit: fc.constantFrom('a', 'b', 'P', '"', '\\', '/', '\n', '\u00e9', '\u4e2d', '\u{1F600}'),
  minLength: 0,
  maxLength: 3,
});

const scalarArb: fc.Arbitrary<Scalar> = fc
  .oneof(
    fc.string({ maxLength: 4 }).map((s) => JSON.stringify(s)),
    fc.integer().map((n) => JSON.stringify(n)),
    fc.constantFrom('true', 'false', 'null'),
  )
  .map((text) => ({ kind: 'scalar', text }));

const { json } = fc.letrec<{ json: Json; list: JsonList; object: JsonObject }>((tie) => ({
  json: fc.oneof({ depthSize: 'small', maxDepth: 3 }, scalarArb, tie('list'), tie('object')),
  list: fc.record({
    kind: fc.constant('list' as const),
    items: fc.array(tie('json'), { maxLength: 3 }),
  }),
  object: fc.record({
    kind: fc.constant('object' as const),
    entries: fc.array(
      fc.record({ key: keyArb, escaped: fc.boolean(), value: tie('json') }),
      { maxLength: 4 },
    ),
  }),
}));

function writeKey(key: string, escaped: boolean): string {
  if (!escaped) return JSON.stringify(key);
  let out = '"';
  for (let i = 0; i < key.length; i++) out += `\\u${key.charCodeAt(i).toString(16).padStart(4, '0')}`;
  return `${out}"`;
}

function serialize(value: Json): string {
  if (value.kind === 'scalar') return value.text;
  if (value.kind === 'list') return `[${value.items.map(serialize).join(',')}]`;
  return `{${value.entries.map((e) => `${writeKey(e.key, e.escaped)}:${serialize(e.value)}`).join(',')}}`;
}

// First repeat in text order: an entry's value is read before the next entry's key.
function firstRepeat(value: Json, path: string): string | undefined {
  if (value.kind === 'scalar') return undefined;
  if (value.kind === 'list') {
    for (let i = 0; i < value.items.length; i++) {
      const found = firstRepeat(value.items[i] as Json, `${path}[${i}]`);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const seen = new Set<string>();
  for (const entry of value.entries) {
    const here = path === '' ? entry.key : `${path}.${entry.key}`;
    if (seen.has(entry.key)) return here;
    seen.add(entry.key);
    const found = firstRepeat(entry.value, here);
    if (found !== undefined) return found;
  }
  return undefined;
}

function rejection(text: string): SpecError | undefined {
  try {
    parseSpec(text);
  } catch (error) {
    if (error instanceof SpecError) return error;
    throw error;
  }
  return undefined;
}

describe('repeated key scan', () => {
  // Property 35: A key written twice in one object is always found, with its path
  // **Validates: Requirements 1.7, 1.9**
  it('agrees with a reference built from the generated entries, on whether and where', () => {
    fc.assert(
      fc.property(json, (value) => {
        expect(findRepeatedKey(serialize(value))).toBe(firstRepeat(value, ''));
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  // Property 35: a generated spec with no repeat still parses, and one with `key` written twice does not
  // **Validates: Requirements 1.7**
  it('accepts a valid spec text and refuses it once key is written a second time', () => {
    fc.assert(
      fc.property(sourceSpec, fc.boolean(), (spec, escaped) => {
        const text = JSON.stringify(spec);
        expect(findRepeatedKey(text)).toBeUndefined();
        expect(parseSpec(text)).toEqual(spec);

        const second = `${writeKey('key', escaped)}:${JSON.stringify(spec.key)},`;
        const repeated = text.replace('{', `{${second}`);
        expect(rejection(repeated)?.field).toBe('key');
      }),
      { numRuns: RUNS_HEAVY },
    );
  }, 120_000);
});
