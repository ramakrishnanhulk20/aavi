import { attachDatabasePool } from "@vercel/functions";
import { CENSUS_TABLE, FIELDS_TABLE } from "@aavi/sources";
import pg from "pg";
import { storeSettings } from "../db/storeSettings.mjs";
import { databaseUrl } from "./env";

export const WINDOW_DAYS = 90;
const STATEMENT_TIMEOUT_MS = 5000;
const CONNECT_TIMEOUT_MS = 3000;
// 10 sources times 90 days is 900 rows a table. This is a ceiling, not a target (C21).
const ROW_LIMIT = 2000;
const DATE_OID = 1082;

// A DATE must stay the text "2026-11-17". The default parser makes a local-time Date and shifts the day.
pg.types.setTypeParser(DATE_OID, (text: string) => text);

export interface StoreReader {
  query(text: string, values: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export interface StoreRows {
  readonly census: Record<string, unknown>[];
  readonly fields: Record<string, unknown>[];
}

let shared: pg.Pool | undefined;

function readerPool(): pg.Pool {
  if (shared) return shared;
  // Every setting comes from storeSettings, so no PG variable and no URL parameter can change it (C49).
  const settings = storeSettings(databaseUrl(), "DATABASE_URL");
  settings.statement_timeout = STATEMENT_TIMEOUT_MS;
  settings.connectionTimeoutMillis = CONNECT_TIMEOUT_MS;
  settings.max = 5;
  const pool = new pg.Pool(settings);
  // A dropped idle connection must not crash the function. The next query opens a new one.
  pool.on("error", () => {});
  attachDatabasePool(pool);
  shared = pool;
  return pool;
}

function selectFor(table: { name: string; columns: readonly string[] }, withSource: boolean): string {
  const columns = table.columns.map((name) => `"${name}"`).join(", ");
  const where = withSource ? "and source = $2" : "";
  return (
    `select ${columns} from ${table.name} ` +
    `where day > (now() at time zone 'UTC')::date - $1::int ${where} ` +
    `order by source, day limit ${ROW_LIMIT}`
  );
}

// Table and column names come from constants. The only outside value, source, goes in as a parameter (C20).
export async function readStoreRows(source?: string, reader?: StoreReader): Promise<StoreRows> {
  const db: StoreReader = reader ?? readerPool();
  const values: unknown[] = source === undefined ? [WINDOW_DAYS] : [WINDOW_DAYS, source];
  const withSource = source !== undefined;
  const [census, fields] = await Promise.all([
    db.query(selectFor(CENSUS_TABLE, withSource), values),
    db.query(selectFor(FIELDS_TABLE, withSource), values),
  ]);
  return { census: census.rows, fields: fields.rows };
}
