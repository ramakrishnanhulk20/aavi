// Owner-run store attack. Usage: WRITER_URL=... READER_URL=... node apps/web/db/attack.mjs
// Tries things the database must refuse and prints one line per attempt. Prints no URL, no error
// text and no row content. Exits 1 if anything is accepted or refused for the wrong reason.
// Not covered here: the allowed path (a valid insert), which the route tests cover. Nothing is
// cleaned up, because no attempt may land. Every attempt is one statement, so a refusal is whole.
import pg from 'pg'

// A valid row with one thing changed per attempt, so a refusal can only come from that thing.
// The taken_at window opens at 2026-11-17, so a run before that date refuses every row for the wrong reason.
const OK_COLUMNS = '(source, day, taken_at, status, version, basis, total, lead, grr, unknown, non_lead)'
const NOW = "(now() at time zone 'UTC')::date, now()"
const OK_COUNTS = "'ok', '0.0.0', 'city class'"

function insertCensus(values) {
  return `insert into census_days ${OK_COLUMNS} values ${values}`
}

// code is the SQLSTATE the refusal must carry. 42501 is a missing privilege, 23505 a duplicate
// key, 23503 a missing parent row, 23514 a failed check or trigger.
const WRITER_ATTEMPTS = [
  { name: 'writer update', code: '42501', sql: 'update census_days set total = 0 where false' },
  { name: 'writer delete', code: '42501', sql: 'delete from census_days where false' },
  {
    name: 'writer same-day duplicate',
    code: '23505',
    sql: insertCensus(
      `('detroit', ${NOW}, ${OK_COUNTS}, 1, 0, 0, 0, 1), ('detroit', ${NOW}, ${OK_COUNTS}, 1, 0, 0, 0, 1)`
    )
  },
  {
    name: 'writer row dated tomorrow',
    code: '23514',
    sql: insertCensus(
      `('detroit', ((now() + interval '1 day') at time zone 'UTC')::date, now() + interval '1 day', ${OK_COUNTS}, 1, 0, 0, 0, 1)`
    )
  },
  {
    name: 'writer unknown source',
    code: '23503',
    sql: insertCensus(`('atlantis', ${NOW}, ${OK_COUNTS}, 1, 0, 0, 0, 1)`)
  },
  {
    name: 'writer negative count',
    code: '23514',
    constraint: 'census_days_counts',
    sql: insertCensus(`('detroit', ${NOW}, ${OK_COUNTS}, 1, -1, 1, 1, 0)`)
  },
  {
    name: 'writer counts that do not sum',
    code: '23514',
    constraint: 'census_days_counts',
    sql: insertCensus(`('detroit', ${NOW}, ${OK_COUNTS}, 10, 1, 1, 1, 1)`)
  },
  {
    name: 'writer unknown status',
    code: '23514',
    constraint: 'census_days_status',
    sql: insertCensus(
      `('detroit', ${NOW}, 'unheard-of', null, null, null, null, null, null, null)`
    )
  },
  { name: 'writer insert into sources', code: '42501', sql: "insert into sources (key) values ('atlantis')" },
  // The clock is handed in, so this runs at any hour. A stamp 3 minutes after midnight is inside
  // the 10 minute slack, so only the day rule can refuse it.
  {
    name: 'time rule, stamp on tomorrow just before midnight',
    code: '23514',
    sql: "select public.check_row_time(timestamptz '2026-12-02 00:02:00+00', timestamptz '2026-12-01 23:59:00+00')"
  }
]

const READER_ATTEMPTS = [
  {
    name: 'reader insert',
    code: '42501',
    sql: insertCensus(`('detroit', ${NOW}, ${OK_COUNTS}, 1, 0, 0, 0, 1)`)
  }
]

function stop(message) {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

function clientFor(variable) {
  const text = process.env[variable]
  if (!text) stop(`${variable} is not set`)
  let url
  try {
    url = new URL(text)
  } catch {
    stop(`${variable} is not a valid URL`)
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    stop(`${variable} must start with postgres://`)
  }
  return new pg.Client({
    host: url.hostname,
    port: url.port ? Number(url.port) : 5432,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 15000,
    statement_timeout: 15000
  })
}

async function run(client, attempts) {
  let bad = 0
  for (const attempt of attempts) {
    let line
    try {
      await client.query(attempt.sql)
      line = 'ACCEPTED'
      bad += 1
    } catch (error) {
      const code = error && typeof error.code === 'string' ? error.code : ''
      if (!/^[0-9A-Z]{5}$/.test(code)) {
        // A timeout or a dropped connection says nothing about the rules.
        process.stdout.write(`${attempt.name}: no answer from the database\n`)
        bad += 1
        continue
      }
      const reasonOk = code === attempt.code && (!attempt.constraint || error.constraint === attempt.constraint)
      line = reasonOk ? 'refused' : 'refused for another reason'
      if (!reasonOk) bad += 1
    }
    process.stdout.write(`${attempt.name}: ${line}\n`)
  }
  return bad
}

async function main() {
  const writer = clientFor('WRITER_URL')
  const reader = clientFor('READER_URL')
  let bad = 0
  for (const [client, attempts] of [
    [writer, WRITER_ATTEMPTS],
    [reader, READER_ATTEMPTS]
  ]) {
    try {
      await client.connect()
    } catch {
      stop('could not connect')
    }
    try {
      bad += await run(client, attempts)
    } finally {
      await client.end().catch(() => {})
    }
  }
  if (bad > 0) process.exit(1)
}

await main()
