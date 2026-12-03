// Owner-run migration. Usage: DATABASE_OWNER_URL=... node apps/web/db/migrate.mjs
// Applies schema.sql to an existing store in one transaction. Every statement in that file is
// guarded, so a second run changes nothing. It touches no role and no grant: setup.mjs does that.
// Prints only "migrated", never a password or a URL.
// Not covered here: the rules inside schema.sql. attack.mjs tests those against a real database.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { storeSettings } from './storeSettings.mjs'

function fail(message) {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

async function main() {
  const ownerUrl = process.env.DATABASE_OWNER_URL
  if (!ownerUrl) fail('DATABASE_OWNER_URL is not set')

  let settings
  try {
    settings = storeSettings(ownerUrl, 'DATABASE_OWNER_URL')
  } catch (error) {
    fail(error.message)
  }
  settings.statement_timeout = 60000

  const schema = readFileSync(fileURLToPath(new URL('./schema.sql', import.meta.url)), 'utf8')

  const client = new pg.Client(settings)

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
