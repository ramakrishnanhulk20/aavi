// Owner-run store setup. Usage: node apps/web/db/setup.mjs [--rotate] <readerFile> <writerFile>
// Reads DATABASE_OWNER_URL only. Prints only "created" or "exists", never a password or a URL.
// Not covered here: the rules inside schema.sql. attack.mjs tests those against a real database.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const READER = 'aavi_reader'
const WRITER = 'aavi_writer'
const TABLES = ['sources', 'census_days', 'field_days']
const WRITER_TABLES = ['census_days', 'field_days']

function fail(message) {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

function password() {
  return randomBytes(24).toString('base64url')
}

// A role that exists keeps its old password unless the owner asks for a new one, because the
// old password lives only in a file we cannot read back.
async function roleExists(client, name) {
  const result = await client.query('select 1 from pg_roles where rolname = $1', [name])
  return result.rowCount > 0
}

async function setUpRole(client, name, secret, rotate) {
  const literal = client.escapeLiteral(secret)
  if (await roleExists(client, name)) {
    if (!rotate) fail(`role ${name} already exists, run again with --rotate`)
    await client.query(`alter role ${name} with login password ${literal}`)
  } else {
    await client.query(
      `create role ${name} with login nosuperuser nocreatedb nocreaterole noinherit password ${literal}`
    )
  }
  await client.query(`alter role ${name} set statement_timeout = '5s'`)
}

function connectionString(owner, role, secret, database) {
  const url = new URL('postgres://placeholder')
  url.username = role
  url.password = secret
  url.hostname = owner.hostname
  url.port = owner.port
  url.pathname = `/${encodeURIComponent(database)}`
  url.search = 'sslmode=verify-full'
  return url.toString()
}

async function main() {
  const args = process.argv.slice(2)
  const rotate = args.includes('--rotate')
  const paths = args.filter((arg) => arg !== '--rotate')
  if (paths.length !== 2 || paths[0] === paths[1] || args.length - paths.length > 1) {
    fail('usage: node setup.mjs [--rotate] <readerFile> <writerFile>')
  }

  const ownerUrl = process.env.DATABASE_OWNER_URL
  if (!ownerUrl) fail('DATABASE_OWNER_URL is not set')

  // Checked before any change, so a refused run leaves the database as it was.
  let refused = false
  for (const path of paths) {
    if (existsSync(path)) {
      process.stdout.write('exists\n')
      refused = true
    }
  }
  if (refused) return

  let owner
  try {
    owner = new URL(ownerUrl)
  } catch {
    fail('DATABASE_OWNER_URL is not a valid URL')
  }
  if (owner.protocol !== 'postgres:' && owner.protocol !== 'postgresql:') {
    fail('DATABASE_OWNER_URL must start with postgres://')
  }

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

  const readerSecret = password()
  const writerSecret = password()
  let database

  await client.connect()
  try {
    await client.query('begin')
    const schema = readFileSync(fileURLToPath(new URL('./schema.sql', import.meta.url)), 'utf8')
    await client.query(schema)

    database = (await client.query('select current_database() as name')).rows[0].name
    const db = client.escapeIdentifier(database)

    await setUpRole(client, READER, readerSecret, rotate)
    await setUpRole(client, WRITER, writerSecret, rotate)

    for (const role of [READER, WRITER]) {
      await client.query(`revoke all on all tables in schema public from ${role}`)
      await client.query(`revoke create on schema public from ${role}`)
      await client.query(`grant connect on database ${db} to ${role}`)
      await client.query(`grant usage on schema public to ${role}`)
    }
    await client.query(`grant select on ${TABLES.join(', ')} to ${READER}`)
    await client.query(`grant select, insert on ${WRITER_TABLES.join(', ')} to ${WRITER}`)
    await client.query('commit')
  } catch (error) {
    await client.query('rollback').catch(() => {})
    fail(`setup failed: ${error && error.code ? error.code : 'error'}`)
  } finally {
    await client.end().catch(() => {})
  }

  // 'wx' refuses to replace a file that appeared since the check above.
  const files = [
    [paths[0], connectionString(owner, READER, readerSecret, database)],
    [paths[1], connectionString(owner, WRITER, writerSecret, database)]
  ]
  for (const [path, text] of files) {
    try {
      writeFileSync(path, `${text}\n`, { flag: 'wx', mode: 0o600 })
      process.stdout.write('created\n')
    } catch (error) {
      if (error && error.code === 'EEXIST') process.stdout.write('exists\n')
      else fail('could not write a credential file')
    }
  }
}

await main()
