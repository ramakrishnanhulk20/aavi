// Reads schema.sql as text and checks its shape. It does not run the file, so there is no live
// Postgres here: check constraints, the trigger body and a real second run are not exercised.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CENSUS_TABLE, FIELDS_TABLE, specs } from '@aavi/sources';

const raw = readFileSync(fileURLToPath(new URL('../db/schema.sql', import.meta.url)), 'utf8');

// Comments and dollar-quoted function bodies hold semicolons that are not statement ends.
const statements = raw
  .replace(/--[^\n]*/g, '')
  .replace(/\$\$[\s\S]*?\$\$/g, '$$$$')
  .split(';')
  .map((s) => s.replace(/\s+/g, ' ').trim())
  .filter((s) => s.length > 0);

function tableBody(name: string): string {
  const statement = statements.find((s) => new RegExp(`^create table if not exists ${name} \\(`).test(s));
  if (statement === undefined) throw new Error(`no create statement for ${name}`);
  return statement.slice(statement.indexOf('(') + 1, statement.lastIndexOf(')'));
}

// Top-level comma split, so commas inside check(...) and in lists stay with their entry.
function entries(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(body.slice(start).trim());
  return out;
}

function columnNames(name: string): string[] {
  return entries(tableBody(name))
    .filter((e) => !/^(primary key|constraint|unique|check|foreign key)\b/.test(e))
    .map((e) => e.split(' ')[0]!);
}

describe('schema.sql', () => {
  it('creates exactly the three tables', () => {
    const created = statements
      .map((s) => /^create table (?:if not exists )?(\w+)/.exec(s)?.[1])
      .filter((n): n is string => n !== undefined);
    expect(created).toEqual(['sources', 'census_days', 'field_days']);
  });

  it('declares the census columns in the order CENSUS_TABLE lists them', () => {
    expect(CENSUS_TABLE.name).toBe('census_days');
    expect(columnNames('census_days')).toEqual([...CENSUS_TABLE.columns]);
  });

  it('declares the field columns in the order FIELDS_TABLE lists them', () => {
    expect(FIELDS_TABLE.name).toBe('field_days');
    expect(columnNames('field_days')).toEqual([...FIELDS_TABLE.columns]);
  });

  it('seeds the ten registry keys and no others', () => {
    const insert = statements.find((s) => s.startsWith('insert into sources'));
    expect(insert).toBeDefined();
    const seeded = [...insert!.matchAll(/\('([^']+)'\)/g)].map((m) => m[1]).sort();
    expect(seeded).toHaveLength(10);
    expect(seeded).toEqual([...specs.keys()].sort());
  });

  it('guards every statement so a second run changes nothing', () => {
    const droppedTriggers = new Set<string>();
    for (const s of statements) {
      if (/^create table /.test(s)) {
        expect(s).toMatch(/^create table if not exists /);
      } else if (/^insert into /.test(s)) {
        expect(s).toMatch(/ on conflict (\(\w+\) )?do nothing$/);
      } else if (/^create (or replace )?function /.test(s)) {
        expect(s).toMatch(/^create or replace function /);
      } else if (/^drop trigger /.test(s)) {
        const m = /^drop trigger if exists (\w+) on (\w+)$/.exec(s);
        expect(m, s).not.toBeNull();
        droppedTriggers.add(`${m![1]} on ${m![2]}`);
      } else if (/^create trigger /.test(s)) {
        const m = /^create trigger (\w+)\s+before insert on (\w+)/.exec(s);
        expect(m, s).not.toBeNull();
        expect(droppedTriggers.has(`${m![1]} on ${m![2]}`), `${m![1]} has no drop before it`).toBe(true);
      } else {
        throw new Error(`unguarded statement: ${s.slice(0, 60)}`);
      }
    }
  });
});
