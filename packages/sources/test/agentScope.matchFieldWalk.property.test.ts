// Not covered here: the text of a printed line, the 200 character cut, line order,
// and class map changes. Other agentScope tests cover those. The specs here are
// a real spec with one edit, so they are not checked by the spec parser.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { diffMatchFields } from '../scripts/agent-scope.js';
import type { SourceSpec } from '../src/types.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const BASE = JSON.parse(
  readFileSync(new URL('../sources/nys.json', import.meta.url), 'utf8'),
) as SourceSpec;

type Path = readonly (string | number)[];
type Node = Record<string, unknown> | unknown[];

function clone(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(BASE)) as Record<string, unknown>;
}

function isContainer(value: unknown): value is Node {
  return typeof value === 'object' && value !== null;
}

// Every leaf path, and every object path, that is not inside a classMap.
function collect(): { leaves: Path[]; objects: Path[]; removable: Path[] } {
  const leaves: Path[] = [];
  const objects: Path[] = [];
  const removable: Path[] = [];
  const visit = (value: unknown, at: Path): void => {
    if (!isContainer(value)) {
      leaves.push(at);
      return;
    }
    if (!Array.isArray(value)) objects.push(at);
    for (const key of Object.keys(value)) {
      if (key === 'classMap') continue;
      const child = (value as Record<string, unknown>)[key];
      const next = [...at, Array.isArray(value) ? Number(key) : key];
      if (!Array.isArray(value)) removable.push(next);
      visit(child, next);
    }
  };
  visit(BASE, []);
  return { leaves, objects, removable };
}

const { leaves, objects, removable } = collect();

function parentOf(root: Record<string, unknown>, path: Path): Record<string, unknown> {
  let node: unknown = root;
  for (const step of path.slice(0, -1)) node = (node as Record<string | number, unknown>)[step];
  return node as Record<string, unknown>;
}

function changeLeaf(root: Record<string, unknown>, path: Path, text: string): void {
  const parent = parentOf(root, path);
  const last = path[path.length - 1] as string;
  const old = parent[last];
  parent[last] =
    typeof old === 'string' ? `${old}${text}` : typeof old === 'number' ? old + 1 : typeof old === 'boolean' ? !old : text;
}

const textArb = fc.stringMatching(/^[a-z][a-z0-9_]{2,12}$/);

describe('agent scope match field walk', () => {
  // Feature: m8-fixes-2, Property 9: The scope check prints a line for any two specs that differ outside their class maps
  // **Validates: Requirements 7.1, 7.4, 7.5, 7.8**
  it('prints a line when any value outside a classMap changes', () => {
    fc.assert(
      fc.property(fc.constantFrom(...leaves), textArb, (path, text) => {
        const next = clone();
        changeLeaf(next, path, text);
        fc.pre(JSON.stringify(next) !== JSON.stringify(BASE));
        expect(diffMatchFields(BASE, next as unknown as SourceSpec).length).toBeGreaterThan(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('prints a line when a key outside a classMap is added', () => {
    fc.assert(
      fc.property(fc.constantFrom(...objects), textArb, textArb, (path, name, text) => {
        const next = clone();
        let node: unknown = next;
        for (const step of path) node = (node as Record<string | number, unknown>)[step];
        const target = node as Record<string, unknown>;
        fc.pre(!Object.hasOwn(target, `zz_${name}`));
        target[`zz_${name}`] = text;
        expect(diffMatchFields(BASE, next as unknown as SourceSpec).length).toBeGreaterThan(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('prints a line when a key outside a classMap is removed', () => {
    fc.assert(
      fc.property(fc.constantFrom(...removable), (path) => {
        const next = clone();
        const parent = parentOf(next, path);
        delete parent[path[path.length - 1] as string];
        expect(diffMatchFields(BASE, next as unknown as SourceSpec).length).toBeGreaterThan(0);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});
