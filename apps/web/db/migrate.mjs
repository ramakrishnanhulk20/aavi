// Owner-run migration. Usage: DATABASE_OWNER_URL=... node apps/web/db/migrate.mjs
// Applies schema.sql to an existing store in one transaction. Every statement in that file is
// guarded, so a second run changes nothing. It touches no role and no grant: setup.mjs does that.
// Prints only "migrated", never a password or a URL.
// Not covered here: the rules inside schema.sql. attack.mjs tests those against a real database.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

function fail(message) {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

async function main() {
  const ownerUrl = process.env.DATABASE_OWNER_URL
  if (!ownerUrl) fail('DATABASE_OWNER_URL is not set')

  let owner
  try {
    owner = new URL(ownerUrl)
  } catch {
    fail('DATABASE_OWNER_URL is not a valid URL')
  }
  if (owner.protocol !== 'postgres:' && owner.protocol !== 'postgresql:') {
    fail('DATABASE_OWNER_URL must start with postgres://')
  }

  const schema = readFileSync(fileURLToPath(new URL('./schema.sql', import.meta.url)), 'utf8')

  const client = new pg.Client({
    host: owner.hostname,
    port: owner.port ? Number(owner.port) : 5432,
    user: decodeURIComponent(owner.username),
    password: decodeURIComponent(owner.password),
    database: decodeURIComponent(owner.pathname.slice(1)),
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 15000,
    statement_timeout: 60000
  })

  try {
    await client.connect()
  } catch {
    fail('could not connect')
  }
  try {
    await client.query('begin')
    await client.query(schema)
    await client.query('commit')
    process.stdout.write('migrated\n')
  } catch (error) {
    await client.query('rollback').catch(() => {})
    fail(`migration failed: ${error && error.code ? error.code : 'error'}`)
  } finally {
    await client.end().catch(() => {})
  }
}

await main()
