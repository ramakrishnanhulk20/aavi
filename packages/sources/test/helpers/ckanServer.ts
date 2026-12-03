// Scripted CKAN datastore for the fake fetch. It runs only the SELECT shapes the dialect writes
// and throws on any other, so a changed query fails loudly. It does not model CKAN limits or types.

import { createFakeFetch } from './fakeFetch.js';
import type { FakeFetch, Route, Scripted } from './fakeFetch.js';
import { readSql, sqlOf } from './sqlReader.js';

export type CkanRow = Record<string, unknown>;

export type CkanKind = 'candidates' | 'grouped' | 'count' | 'range' | 'sample-row' | 'record-date';

/**
 * A scripted failure for one kind of request. `unfiltered` answers candidate and sample-row
 * requests as if the server ignored the filter, so the caller's own match must reject the rows.
 * `{ json }` sends exactly that body with status 200.
 */
export type CkanFault =
  | 'http-409'
  | 'http-404'
  | 'http-500'
  | 'bad-body'
  | 'unfiltered'
  | { json: unknown };

export interface CkanTables {
  /** Resource id of the lead table. */
  leadResource: string;
  leadRows: CkanRow[];
  /** A second table joined to the lead table. Omit it for a single-table source. */
  address?: { resource: string; rows: CkanRow[]; leadKey: string; key: string };
}

export interface CkanServerOptions extends CkanTables {
  /** The `last_modified` value in the resource_show reply. Undefined leaves the key out. */
  lastModified?: unknown;
  faults?: Partial<Record<CkanKind, CkanFault>>;
}

export interface CkanServer extends FakeFetch {
  route: Route;
  /** Kind of each request, index-aligned with `urls`. */
  readonly kinds: CkanKind[];
  /** Decoded SQL of each request, index-aligned with `urls`. Empty for resource_show. */
  readonly sqls: string[];
}

interface Context {
  l: CkanRow;
  a?: CkanRow;
}

const SHOW_PATH = '/api/3/action/resource_show';

function reply(json: unknown, status = 200): Scripted {
  return { status, json };
}

function failure(status: number, type: string): Scripted {
  return reply({ success: false, error: { __type: type, message: 'scripted' } }, status);
}

function ok(records: CkanRow[]): Scripted {
  return reply({ success: true, result: { fields: [], records } });
}

function faultReply(fault: CkanFault): Scripted | undefined {
  if (typeof fault === 'object') return reply(fault.json);
  switch (fault) {
    case 'http-409':
      return failure(409, 'Validation Error');
    case 'http-404':
      return failure(404, 'Not Found Error');
    case 'http-500':
      return failure(500, 'Internal Server Error');
    case 'bad-body':
      return { status: 200, body: '{"success": true, "result": {"records": [' };
    default:
      return undefined;
  }
}

function splitTop(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && text.startsWith(separator, i)) {
      parts.push(text.slice(start, i));
      start = i + separator.length;
      i += separator.length - 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function valueOf(ctx: Context, alias: string, name: string): unknown {
  const row = alias === 'l' ? ctx.l : alias === 'a' ? ctx.a : undefined;
  if (row === undefined) throw new Error(`ckanServer: no table for alias ${alias}`);
  return Object.hasOwn(row, name) ? row[name] : null;
}

function likeToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('%', '.*');
  return new RegExp(`^${escaped}$`, 's');
}

const COMPARE = /^(UPPER\()?([a-z])\."([^"]*)"\)? (=|<>|LIKE) (?:\?(\d+)|(\d+))$/;
const EXCLUDE = /^\(([a-z])\."([^"]*)" IS NULL OR [a-z]\."\2" <> \?(\d+)\)$/;

function conjunctHolds(text: string, literals: string[], ctx: Context): boolean {
  if (text === '1=1') return true;
  const exclude = EXCLUDE.exec(text);
  if (exclude !== null) {
    const value = valueOf(ctx, exclude[1] as string, exclude[2] as string);
    return value === null || String(value) !== literals[Number(exclude[3])];
  }
  // A bracketed group of alternatives, as the whole-word filter writes it: one that holds is enough.
  if (text.startsWith('(') && text.endsWith(')')) {
    return splitTop(text.slice(1, -1), ' OR ').some((part) => conjunctHolds(part, literals, ctx));
  }
  const m = COMPARE.exec(text);
  if (m === null) throw new Error(`ckanServer: cannot read filter part: ${text}`);
  const raw = valueOf(ctx, m[2] as string, m[3] as string);
  if (raw === null || raw === undefined) return false;
  let value = String(raw);
  if (m[1] !== undefined) value = value.toUpperCase();
  const wanted = m[5] !== undefined ? (literals[Number(m[5])] as string) : (m[6] as string);
  if (m[4] === '=') return value === wanted;
  if (m[4] === '<>') return value !== wanted;
  return likeToRegExp(wanted).test(value);
}

function isIdMatch(text: string): boolean {
  return /^l\."_id" = \d+$/.test(text);
}

interface Parsed {
  select: string[];
  joined: boolean;
  where: string[];
  limit: number | null;
  groupBy: boolean;
}

function parse(masked: string): Parsed {
  const m = /^SELECT (.+?) (FROM .+?)(?: WHERE (.+?))?(?: GROUP BY .+?)?(?: ORDER BY .+?)?(?: LIMIT (\d+))?$/.exec(masked);
  if (m === null) throw new Error(`ckanServer: cannot read query: ${masked}`);
  return {
    select: splitTop(m[1] as string, ', '),
    joined: (m[2] as string).includes(' JOIN '),
    where: m[3] === undefined ? [] : splitTop(m[3], ' AND '),
    limit: m[4] === undefined ? null : Number(m[4]),
    groupBy: masked.includes(' GROUP BY '),
  };
}

function numericOrNull(values: unknown[], pick: (a: number, b: number) => number): number | null {
  const numbers = values.filter((v): v is number => typeof v === 'number');
  return numbers.length === 0 ? null : numbers.reduce((a, b) => pick(a, b));
}

function aggregate(item: string, group: Context[]): [string, unknown] | null {
  const alias = / AS (\w+)$/.exec(item);
  if (alias === null) return null;
  const name = alias[1] as string;
  if (item.startsWith('count(*)')) return [name, group.length];
  const fn = /^(min|max)\(([a-z])\."([^"]*)"\)/.exec(item);
  if (fn === null) throw new Error(`ckanServer: cannot read select item: ${item}`);
  const values = group.map((ctx) => valueOf(ctx, fn[2] as string, fn[3] as string));
  return [name, numericOrNull(values, fn[1] === 'min' ? Math.min : Math.max)];
}

function plain(item: string, ctx: Context): [string, unknown] {
  const m = /^([a-z])\."([^"]*)"(?: AS \2)?$/.exec(item);
  if (m === null) throw new Error(`ckanServer: cannot read select item: ${item}`);
  return [m[2] as string, valueOf(ctx, m[1] as string, m[2] as string)];
}

function kindOf(masked: string): CkanKind {
  if (masked.includes(' GROUP BY ')) return 'grouped';
  if (/\bmin\(/.test(masked)) return 'range';
  if (masked.startsWith('SELECT count(*)')) return 'count';
  if (/WHERE (?:.* AND )?l\."_id" = \d+/.test(masked)) return 'sample-row';
  return 'candidates';
}

function contexts(opts: CkanServerOptions, joined: boolean): Context[] {
  if (!joined || opts.address === undefined) return opts.leadRows.map((l) => ({ l }));
  const t = opts.address;
  const out: Context[] = [];
  for (const a of t.rows) {
    for (const l of opts.leadRows) {
      const left = l[t.leadKey];
      if (left !== undefined && left !== null && left === a[t.key]) out.push({ l, a });
    }
  }
  return out;
}

function runSql(opts: CkanServerOptions, sql: string, fault: CkanFault | undefined): { kind: CkanKind; scripted: Scripted } {
  const read = readSql(sql);
  const kind = kindOf(read.masked);
  const faulted = fault === undefined ? undefined : faultReply(fault);
  if (faulted !== undefined) return { kind, scripted: faulted };

  const known = new Set<string>([opts.leadResource]);
  if (opts.address !== undefined) known.add(opts.address.resource);
  if (read.tables.length === 0 || read.tables.some((t) => !known.has(t.name))) {
    return { kind, scripted: failure(409, 'Validation Error') };
  }

  const parsed = parse(read.masked);
  const skipFilter = fault === 'unfiltered';
  const where = skipFilter && kind === 'candidates' ? [] : skipFilter ? parsed.where.filter(isIdMatch) : parsed.where;
  const rows = contexts(opts, parsed.joined).filter((ctx) =>
    where.every((part) => conjunctHolds(part, read.literals, ctx)),
  );

  if (kind === 'count' || kind === 'range') {
    const record: CkanRow = {};
    for (const item of parsed.select) {
      const pair = aggregate(item, rows);
      if (pair === null) throw new Error(`ckanServer: cannot read select item: ${item}`);
      record[pair[0]] = pair[1];
    }
    return { kind, scripted: ok([record]) };
  }

  if (kind === 'grouped') {
    const keys = parsed.select.filter((item) => aggregate(item, []) === null);
    const groups = new Map<string, Context[]>();
    for (const ctx of rows) {
      const id = JSON.stringify(keys.map((k) => plain(k, ctx)[1]));
      groups.set(id, [...(groups.get(id) ?? []), ctx]);
    }
    const sorted = [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const records = sorted.map(([, group]) => {
      const record: CkanRow = {};
      for (const k of keys) {
        const [name, value] = plain(k, group[0] as Context);
        record[name] = value;
      }
      for (const item of parsed.select) {
        const pair = aggregate(item, group);
        if (pair !== null) record[pair[0]] = pair[1];
      }
      return record;
    });
    return { kind, scripted: ok(parsed.limit === null ? records : records.slice(0, parsed.limit)) };
  }

  const cut = parsed.limit === null ? rows : rows.slice(0, parsed.limit);
  return { kind, scripted: ok(cut.map((ctx) => Object.fromEntries(parsed.select.map((item) => plain(item, ctx))))) };
}

export function createCkanServer(opts: CkanServerOptions): CkanServer {
  const kinds: CkanKind[] = [];
  const sqls: string[] = [];

  const route: Route = (url) => {
    if (url.pathname === SHOW_PATH) {
      kinds.push('record-date');
      sqls.push('');
      const fault = opts.faults?.['record-date'];
      const faulted = fault === undefined ? undefined : faultReply(fault);
      if (faulted !== undefined) return faulted;
      if (url.searchParams.get('id') !== opts.leadResource) return failure(404, 'Not Found Error');
      const result: CkanRow = { id: opts.leadResource, name: 'scripted' };
      if (opts.lastModified !== undefined) result.last_modified = opts.lastModified;
      return reply({ success: true, result });
    }
    const sql = sqlOf(url);
    if (sql === null) throw new Error('ckanServer: a request needs exactly one sql parameter');
    const kind = kindOf(readSql(sql).masked);
    const { scripted } = runSql(opts, sql, opts.faults?.[kind]);
    kinds.push(kind);
    sqls.push(sql);
    return scripted;
  };

  return { ...createFakeFetch(route), route, kinds, sqls };
}
