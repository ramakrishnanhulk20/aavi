// Not covered here: printing, the 200 character cut, line order, and class map changes.
// Those are covered by the other agentScope tests.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { diffMatchFields } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';

const BASE = JSON.parse(
  readFileSync(new URL('../sources/nys.json', import.meta.url), 'utf8'),
) as SourceSpec;

function clone(): Record<string, any> {
  return JSON.parse(JSON.stringify(BASE)) as Record<string, any>;
}

const nameArb = fc.stringMatching(/^[a-z][a-z0-9_]{2,12}$/);

// Each case changes one match-affecting value to a given new text and names
// the token the reported line must carry.
interface Case {
  token: string;
  apply: (spec: Record<string, any>, text: string) => void;
}

const CASES: readonly Case[] = [
  { token: 'wholeLine', apply: (s, t) => (s.wholeLine.field = `${t}_x`) },
  { token: 'utilitySide', apply: (s, t) => (s.utilitySide.raiseOnly[0].field = `${t}_x`) },
  { token: 'locality', apply: (s, t) => (s.locality = { ...s.locality, city: t }) },
  { token: 'cityField', apply: (s, t) => (s.cityField = t) },
  { token: 'zipField', apply: (s, t) => (s.zipField = `${t}_z`) },
  { token: 'houseNumberField', apply: (s, t) => (s.houseNumberField = t) },
  { token: 'fractionField', apply: (s, t) => (s.fractionField = t) },
  { token: 'unitField', apply: (s, t) => (s.unitField = t) },
  { token: 'exclude', apply: (s, t) => (s.exclude = { field: t, value: 'x' }) },
  { token: 'endpoint', apply: (s, t) => (s.endpoint = `https://${t}.example.org/resource/j63k-4n92.json`) },
  { token: 'fieldsHash', apply: (s, t) => (s.fieldsHash = t.padEnd(64, 'a').replace(/[^0-9a-f]/g, 'b').slice(0, 64)) },
];

describe('agent scope match field diff', () => {
  // Property 17: Scope check flags every match-affecting field change
  // **Validates: Requirements 6.1, 6.2, 6.3, 6.4**
  it('reports a line naming the changed field for every match-affecting change', () => {
    fc.assert(
      fc.property(fc.constantFrom(...CASES), nameArb, (c, text) => {
        const next = clone();
        c.apply(next, text);
        fc.pre(JSON.stringify(next) !== JSON.stringify(BASE));
        const lines = diffMatchFields(BASE, next as unknown as SourceSpec);
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.some((l) => l.field.includes(c.token))).toBe(true);
      }),
    );
  });

  it('reports nothing for an identical spec or one whose only change is a class map', () => {
    expect(diffMatchFields(BASE, clone() as unknown as SourceSpec)).toEqual([]);
    const next = clone();
    next.wholeLine.classMap = { ...next.wholeLine.classMap, zzz: 'lead' };
    expect(diffMatchFields(BASE, next as unknown as SourceSpec)).toEqual([]);
  });

  it('reports an endpoint change that keeps the same host', () => {
    const next = clone();
    next.endpoint = `${String(next.endpoint).replace('.json', '')}.csv`;
    const lines = diffMatchFields(BASE, next as unknown as SourceSpec);
    expect(lines.some((l) => l.field.includes('endpoint'))).toBe(true);
  });
});
