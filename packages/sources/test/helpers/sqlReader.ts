// Splits one decoded SELECT into its parts. It does not judge the SQL or run it, and it reads
// only the shapes the CKAN dialect writes: quoted names, one optional join, plain numbers.

export interface SqlTable {
  keyword: 'FROM' | 'JOIN';
  name: string;
  alias: string;
}

export interface SqlColumn {
  alias: string;
  name: string;
}

export interface SqlJoin {
  left: SqlColumn;
  right: SqlColumn;
}

export interface ReadSql {
  /** Every quoted literal in order, unescaped (a doubled apostrophe is one apostrophe). */
  literals: string[];
  /** The text with each quoted literal replaced by `?<index>`, so a literal cannot hide a keyword. */
  masked: string;
  /** The text with each quoted literal, quotes included, removed. */
  withoutLiterals: string;
  tables: SqlTable[];
  /** Every `alias."name"` in the text, in order, repeats kept. */
  columns: SqlColumn[];
  join: SqlJoin | null;
  /** Whole numbers outside quoted literals and quoted names, in order. */
  numbers: number[];
}

function unterminated(): never {
  throw new Error('sqlReader: unterminated quote');
}

function scan(sql: string) {
  const literals: string[] = [];
  let masked = '';
  let withoutLiterals = '';
  let numberText = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i] as string;
    if (ch === "'") {
      let value = '';
      i++;
      for (;;) {
        if (i >= sql.length) unterminated();
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            value += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        value += sql[i];
        i++;
      }
      masked += `?${literals.length}`;
      numberText += ' ';
      literals.push(value);
    } else if (ch === '"') {
      const end = sql.indexOf('"', i + 1);
      if (end === -1) unterminated();
      const raw = sql.slice(i, end + 1);
      masked += raw;
      withoutLiterals += raw;
      numberText += ' ';
      i = end + 1;
    } else {
      masked += ch;
      withoutLiterals += ch;
      numberText += ch;
      i++;
    }
  }
  return { literals, masked, withoutLiterals, numberText };
}

export function readSql(sql: string): ReadSql {
  const { literals, masked, withoutLiterals, numberText } = scan(sql);

  const tables: SqlTable[] = [];
  for (const m of masked.matchAll(/\b(FROM|JOIN)\s+"([^"]*)"\s+([a-z]+)\b/g)) {
    tables.push({ keyword: m[1] as 'FROM' | 'JOIN', name: m[2] as string, alias: m[3] as string });
  }

  const columns: SqlColumn[] = [];
  for (const m of masked.matchAll(/\b([a-z])\."([^"]*)"/g)) {
    columns.push({ alias: m[1] as string, name: m[2] as string });
  }

  const on = /\bON\s+([a-z])\."([^"]*)"\s*=\s*([a-z])\."([^"]*)"/.exec(masked);
  const join: SqlJoin | null =
    on === null
      ? null
      : {
          left: { alias: on[1] as string, name: on[2] as string },
          right: { alias: on[3] as string, name: on[4] as string },
        };

  const numbers = [...numberText.matchAll(/\b\d+\b/g)].map((m) => Number(m[0]));

  return { literals, masked, withoutLiterals, tables, columns, join, numbers };
}

/** The decoded `sql` value when the URL carries exactly one parameter and it is `sql`. */
export function sqlOf(url: string | URL): string | null {
  const params = new URL(url).searchParams;
  const all = [...params.keys()];
  if (all.length !== 1 || all[0] !== 'sql') return null;
  return params.get('sql');
}
