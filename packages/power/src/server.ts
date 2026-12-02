import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { ErrorCode, McpError, type JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { callApi } from './http.js'
import {
  lookupInput,
  mapLookup,
  runLookup,
  toolReply,
  type LookupInput,
} from './lookup.js'
import {
  buildStatsRequest,
  mapStats,
  renderStats,
  statsInput,
  type StatsInput,
} from './stats.js'
import {
  AS_OF_BASES,
  CLASS_WORDS,
  LOOKUP_STATES,
  LOOKUP_TOOL_DESCRIPTION,
  STATS_TOOL_DESCRIPTION,
} from './wording.js'

export interface ServerDeps {
  fetch?: typeof fetch
  lookupTimeoutMs?: number
  citiesTimeoutMs?: number
}

const ClassWord = z.enum(CLASS_WORDS)
const Quoted = z.object({ label: z.string(), text: z.string() })
const Part = z.object({
  field: Quoted,
  role: z.enum(['official', 'raise-only']),
  raw: Quoted.nullable(),
  class: ClassWord,
})
const Side = z.object({
  note: z.string().optional(),
  class: ClassWord.optional(),
  parts: z.array(Part).optional(),
})

// One object type for every lookup state. Fields other than state, statement
// and notice are present only for the states that carry them.
const lookupOutput = z.object({
  state: z.enum(LOOKUP_STATES),
  statement: z.string(),
  nextStep: z.string().optional(),
  waitSeconds: z.number().optional(),
  class: ClassWord.optional(),
  matchedAddress: Quoted.optional(),
  sourceName: Quoted.optional(),
  sourceKey: Quoted.optional(),
  sourceLink: z.string().optional(),
  recordCount: z.number().optional(),
  asOf: z
    .object({
      date: z.string().optional(),
      basis: z.enum(AS_OF_BASES).optional(),
      note: z.string().optional(),
    })
    .optional(),
  wholeLine: z
    .object({
      note: z.string().optional(),
      field: Quoted.optional(),
      role: z.enum(['official', 'raise-only']).optional(),
      raw: Quoted.nullable().optional(),
      class: ClassWord.optional(),
    })
    .optional(),
  utilitySide: Side.optional(),
  homeSide: Side.optional(),
  choices: z.array(Quoted).optional(),
  choicesCut: z.boolean().optional(),
  waterSystems: z.array(z.object({ id: Quoted, name: Quoted })).optional(),
  utilities: z.array(z.object({ name: Quoted, link: z.string().optional() })).optional(),
  notice: z.string(),
})

const counts = z.object({
  lead: z.number(),
  'galvanized-requiring-replacement': z.number(),
  unknown: z.number(),
  'non-lead': z.number(),
})

const statsOutput = z.object({
  state: z.enum(['stats', 'service-did-not-answer']),
  statement: z.string(),
  waitSeconds: z.number().optional(),
  cities: z
    .array(
      z.object({
        key: z.string(),
        name: Quoted,
        link: z.string().optional(),
        latestStatus: z.string().nullable(),
        latestStatusAt: z.string().nullable(),
        countsAsOf: z.string().nullable(),
        counts: counts.nullable(),
        unknownSharePercent: z.number().nullable(),
        stale: z.boolean(),
        daysOfHistory: z.number(),
        countDropDays: z.array(z.string()),
      }),
    )
    .optional(),
})

const ANNOTATIONS = {
  readOnlyHint: true,
  openWorldHint: true,
  destructiveHint: false,
  idempotentHint: true,
} as const

function lookupFailure() {
  return toolReply(mapLookup({ kind: 'failed' }))
}

function statsFailure() {
  const result = mapStats({ kind: 'failed' }, 'all')
  return { content: [{ type: 'text' as const, text: renderStats(result) }], structuredContent: result }
}

// The SDK parses tools/call arguments with z.record, and zod drops an own
// "__proto__" key there, before the strict tool schema runs. So the strict
// schema never sees it. The raw message is checked here, as it arrives, and an
// unknown key gets the same tool error the SDK gives for any other one. The
// text names the key only, never a value.
function unknownKeyRefusal(message: JSONRPCMessage, allowed: Record<string, readonly string[]>) {
  if (!('method' in message) || message.method !== 'tools/call' || !('id' in message)) return undefined
  const params = message.params as Record<string, unknown> | undefined
  const name = params?.['name']
  const args = params?.['arguments']
  if (typeof name !== 'string' || !Object.hasOwn(allowed, name)) return undefined
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return undefined
  const keys = allowed[name]!
  const unknown = Object.keys(args).filter((k) => !keys.includes(k))
  if (unknown.length === 0) return undefined
  const list = unknown.map((k) => JSON.stringify(k)).join(', ')
  const text = new McpError(
    ErrorCode.InvalidParams,
    `Input validation error: Invalid arguments for tool ${name}: Unrecognized key${unknown.length > 1 ? 's' : ''}: ${list}`,
  ).message
  return {
    jsonrpc: '2.0' as const,
    id: message.id,
    result: { content: [{ type: 'text' as const, text }], isError: true },
  }
}

// Protocol.connect assigns onmessage before it starts the transport, so the
// setter wraps the SDK's own handler before any message can arrive.
function guardTransport(transport: Transport, allowed: Record<string, readonly string[]>): void {
  let wrapped: Transport['onmessage']
  Object.defineProperty(transport, 'onmessage', {
    configurable: true,
    enumerable: true,
    get: () => wrapped,
    set: (inner: Transport['onmessage']) => {
      wrapped =
        inner === undefined
          ? undefined
          : (message, extra) => {
              const refusal = unknownKeyRefusal(message, allowed)
              if (refusal === undefined) return inner(message, extra)
              transport.send(refusal).catch(() => {})
            }
    },
  })
}

export function createServer(deps: ServerDeps = {}): McpServer {
  const server = new McpServer({ name: 'aavi', version: '0.1.0' })
  const allowed: Record<string, readonly string[]> = {
    lookup_address: Object.keys(lookupInput.shape),
    city_stats: Object.keys(statsInput.shape),
  }
  const connect = server.connect.bind(server)
  server.connect = (transport: Transport) => {
    guardTransport(transport, allowed)
    return connect(transport)
  }

  server.registerTool(
    'lookup_address',
    {
      description: LOOKUP_TOOL_DESCRIPTION,
      inputSchema: lookupInput,
      outputSchema: lookupOutput,
      annotations: ANNOTATIONS,
    },
    async (args: LookupInput) => {
      try {
        const r = await runLookup(deps.fetch ?? globalThis.fetch, args, deps.lookupTimeoutMs)
        return { content: r.content, structuredContent: r.structuredContent }
      } catch {
        const r = lookupFailure()
        return { content: r.content, structuredContent: r.structuredContent }
      }
    },
  )

  server.registerTool(
    'city_stats',
    {
      description: STATS_TOOL_DESCRIPTION,
      inputSchema: statsInput,
      outputSchema: statsOutput,
      annotations: ANNOTATIONS,
    },
    async (args: StatsInput) => {
      try {
        const request = buildStatsRequest(args)
        if (deps.citiesTimeoutMs !== undefined) request.timeoutMs = deps.citiesTimeoutMs
        const outcome = await callApi(deps.fetch ?? globalThis.fetch, request)
        const result = mapStats(outcome, args.city)
        return { content: [{ type: 'text' as const, text: renderStats(result) }], structuredContent: result }
      } catch {
        return statsFailure()
      }
    },
  )

  return server
}

export async function main(): Promise<void> {
  process.on('unhandledRejection', () => {})
  const server = createServer()
  await server.connect(new StdioServerTransport())
}
