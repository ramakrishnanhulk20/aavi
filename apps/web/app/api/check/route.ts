import { CHECK_COUNT, checkSample, specs } from '@aavi/sources'
import type { AsOf, CheckPart, CheckResult, CheckRow } from '@aavi/sources'
import { socrataAppToken } from '../../../src/env'
import { TIMED_OUT, withBudget } from '../../../src/budget'
import { runPipeline, type HandlerContext, type HandlerOutcome } from '../../../src/pipeline'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Leaves 35 seconds of the 60 second function limit for the reply.
const BUDGET_MS = 25_000

const RAW_CAP = 120
const ROW_ID_CAP = 40
const SOURCE_CAP = 40

// Text from a city leaves here as a plain capped string, so a client that prints it as text cannot be handed markup (C25).
function plain(value: unknown, cap: number): string {
  const text = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '').slice(0, cap)
}

function partBody(part: CheckPart | undefined): { raw: string; class: CheckPart['class'] } | undefined {
  return part === undefined ? undefined : { raw: plain(part.raw, RAW_CAP), class: part.class }
}

function rowBody(row: CheckRow) {
  const parts: Record<string, { raw: string; class: CheckPart['class'] }> = {}
  const whole = partBody(row.parts.wholeLine)
  const utility = partBody(row.parts.utilitySide)
  const home = partBody(row.parts.homeSide)
  if (whole !== undefined) parts.wholeLine = whole
  if (utility !== undefined) parts.utilitySide = utility
  if (home !== undefined) parts.homeSide = home
  return { rowId: plain(row.rowId, ROW_ID_CAP), parts, class: row.class }
}

function asOfBody(asOf: AsOf) {
  if (typeof asOf === 'string') return asOf
  return { date: plain(asOf.date, 10), basis: asOf.basis }
}

function failure(state: 'source-unavailable' | 'source-changed' = 'source-unavailable'): HandlerOutcome {
  return { body: { state }, state, ok: false }
}

async function handle({ guard, beforeRequest, report }: HandlerContext): Promise<HandlerOutcome> {
  const key = guard.source
  const spec = key === undefined ? undefined : specs.get(key)
  if (spec === undefined) return failure()
  report.addSourceKeys(spec.key)

  // The deps carry no row ids and no count. checkSample draws five rows itself (C38).
  const deps: NonNullable<Parameters<typeof checkSample>[1]> = { beforeRequest }
  const appToken = socrataAppToken()
  if (appToken !== undefined) deps.appToken = appToken

  let result: Awaited<ReturnType<typeof checkSample>> | typeof TIMED_OUT
  try {
    result = await withBudget(checkSample(spec, deps), BUDGET_MS)
  } catch {
    return failure()
  }
  if (result === TIMED_OUT) return failure()
  if ('state' in result && result.state === 'source-changed') return failure('source-changed')
  if (!('rows' in result) || !Array.isArray((result as CheckResult).rows)) return failure()

  const checked = result as CheckResult
  return {
    state: 'checked',
    body: {
      source: plain(checked.source, SOURCE_CAP),
      asOf: asOfBody(checked.asOf),
      rows: checked.rows.slice(0, CHECK_COUNT).map(rowBody),
    },
  }
}

export async function GET(request: Request): Promise<Response> {
  return runPipeline(request, 'check', handle)
}
