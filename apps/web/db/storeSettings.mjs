// The one place a store client's settings are decided (C49, C23).
// node-postgres fills any setting we leave out from a PG variable or from the URL's query, so every
// setting it reads is given here. Callers add only statement_timeout, max or a shorter connect timeout.
// Not covered here: opening a connection.
const CONNECT_TIMEOUT_MS = 15000

// The error names the variable and nothing from its value, because a URL holds a password.
function refuse(variable) {
  return new Error(`${variable} is not an accepted database URL`)
}

export function storeSettings(text, variable) {
  // Neon's pooler refuses any -c setting in the options startup parameter, so we cannot pin it.
  // The only way to keep a host variable out is to stop when one is set.
  const options = process.env.PGOPTIONS
  if (options !== undefined && options !== '') {
    throw new Error('PGOPTIONS is set and must be empty')
  }

  if (typeof text !== 'string' || text === '') throw refuse(variable)
  let url
  try {
    url = new URL(text)
  } catch {
    throw refuse(variable)
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') throw refuse(variable)
  if (url.search !== '' && url.search !== '?sslmode=verify-full') throw refuse(variable)
  if (url.hash !== '') throw refuse(variable)

  let user
  let password
  let database
  try {
    user = decodeURIComponent(url.username)
    password = decodeURIComponent(url.password)
    database = decodeURIComponent(url.pathname.slice(1))
  } catch {
    throw refuse(variable)
  }
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1')
  if (host === '' || user === '' || password === '' || database === '') throw refuse(variable)
  if (url.pathname.slice(1).includes('/')) throw refuse(variable)

  // node-postgres reads port 0 as unset and then fills it from PGPORT.
  const port = url.port === '' ? 5432 : /^\d+$/.test(url.port) ? Number(url.port) : 0
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw refuse(variable)

  return {
    host,
    port,
    user,
    password,
    database,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    client_encoding: 'UTF8',
    application_name: 'aavi',
    replication: 'false',
    sslnegotiation: 'postgres',
    binary: false
  }
}
