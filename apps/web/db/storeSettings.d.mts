export type StoreSettings = {
  host: string
  port: number
  user: string
  password: string
  database: string
  ssl: { rejectUnauthorized: true }
  connectionTimeoutMillis: number
  client_encoding: 'UTF8'
  application_name: 'aavi'
  replication: 'false'
  sslnegotiation: 'postgres'
  binary: false
  statement_timeout?: number
  max?: number
}

export function storeSettings(text: string | undefined, variable: string): StoreSettings
