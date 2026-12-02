import { clientKey } from './clientKey'
import { runGuard, type GuardResult } from './guard'
import { limits, WINDOW_SECONDS, type Limits } from './limits'
import { writeLog, type LogLine } from './log'
import { jsonResponse, refusal, tooManyRequests, type RouteName } from './response'

type GuardPassed = Extract<GuardResult, { ok: true }>

export interface HandlerReport {
  /** Gate labels the handler used. Only spec keys, census or epa. Never an address. */
  addSourceKeys(...keys: string[]): void
}

export interface HandlerContext {
  guard: GuardPassed
  beforeRequest: Limits['beforeRequest']
  report: HandlerReport
}

export interface HandlerOutcome {
  body: unknown
  /** The state word written to the log, for example `answered` or `unknown`. */
  state: string
  /** False keeps a count or cities reply out of the shared cache (C50). Default true. */
  ok?: boolean
  status?: number
  /** Replaces the route's default Cache-Control, for a short window after a failed refresh. */
  cacheOverride?: string
}

export interface PipelineDeps {
  runGuard: (request: Request, route: RouteName) => Promise<GuardResult>
  clientKey: (request: Request) => string | null
  limits: () => Pick<Limits, 'allowClient' | 'beforeRequest'>
  writeLog: (line: LogLine) => void
  now: () => number
}

const defaultDeps: PipelineDeps = {
  runGuard,
  clientKey,
  limits,
  writeLog,
  now: () => Date.now(),
}

// A thrown error never reaches a body. The text of an error can hold an address or a URL (C27, C40).
const FAILURE: Record<RouteName, { state: string; status: number }> = {
  lookup: { state: 'source-unavailable', status: 200 },
  check: { state: 'source-unavailable', status: 200 },
  count: { state: 'source-unavailable', status: 503 },
  cities: { state: 'store-unavailable', status: 503 },
}

// The Client_Key is made here, in the function that serves the request, and not in middleware (C44).
export async function runPipeline(
  request: Request,
  route: RouteName,
  handler: (context: HandlerContext) => Promise<HandlerOutcome>,
  overrides: Partial<PipelineDeps> = {},
): Promise<Response> {
  const deps = { ...defaultDeps, ...overrides }
  const started = deps.now()
  const sourceKeys: string[] = []

  const finish = (response: Response, state: string): Response => {
    deps.writeLog({ route, state, sourceKeys: [...sourceKeys], elapsedMs: deps.now() - started })
    return response
  }

  const guard = await deps.runGuard(request, route)
  if (!guard.ok) return finish(guard.response, 'refused')

  const client = deps.clientKey(request)
  if (client === null) return finish(refusal('no-client'), 'refused')

  const gate = deps.limits()
  let allowed: boolean
  try {
    allowed = await gate.allowClient(route, client)
  } catch {
    allowed = false
  }
  if (!allowed) return finish(tooManyRequests(WINDOW_SECONDS), 'refused')

  const report: HandlerReport = {
    addSourceKeys(...keys) {
      for (const key of keys) if (!sourceKeys.includes(key)) sourceKeys.push(key)
    },
  }

  try {
    const outcome = await handler({ guard, beforeRequest: gate.beforeRequest, report })
    return finish(
      jsonResponse(route, outcome.body, outcome.ok ?? true, outcome.status ?? 200, outcome.cacheOverride),
      outcome.state,
    )
  } catch {
    const failure = FAILURE[route]
    return finish(jsonResponse(route, { state: failure.state }, false, failure.status), failure.state)
  }
}
