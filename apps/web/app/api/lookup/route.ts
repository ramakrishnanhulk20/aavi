import { lookupAddress } from '@aavi/sources'
import type { AsOf, LookupResult, PartResult, SideResult } from '@aavi/sources'
import { remaining, startDeadline } from '../../../src/budget'
import { socrataAppToken } from '../../../src/env'
import { runPipeline, type HandlerContext, type HandlerOutcome } from '../../../src/pipeline'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const LOOKUP_BUDGET_MS = 30_000
const RAW_CAP = 120
const NAME_CAP = 120
const URL_CAP = 300
const CHOICE_CAP = 200
const CHOICES_MAX = 10
const WATER_SYSTEMS_MAX = 3
const UTILITIES_MAX = 10

// Everything from a city or from EPA leaves here as a plain string. Control characters are dropped
// and the length is cut, so a client that prints the text as text cannot be handed markup tricks (C25).
function plain(value: unknown, cap: number): string {
  const text = typeof value === 'string' ? value : ''
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '').slice(0, cap)
}

function rawText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return plain(value, RAW_CAP)
  if (typeof value === 'number' || typeof value === 'boolean') return plain(String(value), RAW_CAP)
  return null
}

function partBody(part: PartResult) {
  return { field: plain(part.field, NAME_CAP), role: part.role, raw: rawText(part.raw), class: part.class }
}

function sideBody(side: SideResult) {
  if (side === 'not-published') return side
  // A side with no official part has a null class. It stays null in the body.
  return { class: side.class ?? null, parts: side.parts.map(partBody) }
}

function asOfBody(asOf: AsOf) {
  if (typeof asOf === 'string') return asOf
  return { date: plain(asOf.date, 10), basis: asOf.basis }
}

function httpsHref(value: unknown): string {
  try {
    const url = new URL(typeof value === 'string' ? value : '')
    return url.protocol === 'https:' ? plain(url.href, URL_CAP) : ''
  } catch {
    return ''
  }
}

function toBody(result: LookupResult): { body: Record<string, unknown>; state: string } {
  switch (result.state) {
    case 'answer':
      // One matched record. The record count is a number only, and no other record is described (C27).
      return {
        state: 'answer',
        body: {
          state: 'answer',
          matchedAddress: plain(result.matchedAddress, 200),
          class: result.class,
          wholeLine: result.wholeLine === 'not-published' ? result.wholeLine : partBody(result.wholeLine),
          utilitySide: sideBody(result.utilitySide),
          homeSide: sideBody(result.homeSide),
          recordCount: result.recordCount,
          sourceName: plain(result.sourceName, NAME_CAP),
          sourceUrl: httpsHref(result.sourceUrl),
          source: plain(result.source, 40),
          asOf: asOfBody(result.asOf),
        },
      }
    case 'more-than-one-address': {
      const body: Record<string, unknown> = {
        state: result.state,
        choices: result.choices.slice(0, CHOICES_MAX).map((c) => plain(c, CHOICE_CAP)),
      }
      if (result.choicesCut === true) body.choicesCut = true
      return { state: result.state, body }
    }
    case 'confirm-address':
      return {
        state: result.state,
        body: { state: result.state, choices: [plain(result.choices[0], CHOICE_CAP)] },
      }
    case 'not-covered': {
      const body: Record<string, unknown> = { state: result.state }
      if (result.waterSystems !== undefined && result.waterSystems.length > 0) {
        body.waterSystems = result.waterSystems
          .slice(0, WATER_SYSTEMS_MAX)
          .map((w) => ({ id: plain(w.id, 9), name: plain(w.name, 80) }))
      }
      return { state: result.state, body }
    }
    case 'could-not-confirm-utility':
      return {
        state: result.state,
        body: {
          state: result.state,
          utilities: result.utilities.slice(0, UTILITIES_MAX).map((u) => ({
            name: plain(u.name, NAME_CAP),
            publisherPage: httpsHref(u.publisherPage),
          })),
        },
      }
    case 'address-not-found':
    case 'no-exact-match':
    case 'could-not-confirm-unique-match':
    case 'source-unavailable':
    case 'source-changed':
      return { state: result.state, body: { state: result.state } }
    default:
      return unavailable()
  }
}

function unavailable(): { body: Record<string, unknown>; state: string } {
  return { state: 'source-unavailable', body: { state: 'source-unavailable' } }
}

async function handle({ guard, beforeRequest, report }: HandlerContext): Promise<HandlerOutcome> {
  const deadline = startDeadline(LOOKUP_BUDGET_MS)
  const input = { address: guard.body?.address, confirm: guard.body?.confirm }

  // Labels are census, epa or a spec key. They never hold an address (C40).
  // A call is refused once the deadline has passed, so a slow gate cannot push a call past it (C21).
  const deps: NonNullable<Parameters<typeof lookupAddress>[1]> = {
    deadline,
    beforeRequest: async (label) => {
      if (remaining(deadline) <= 0) return false
      report.addSourceKeys(label)
      return beforeRequest(label)
    },
  }
  const appToken = socrataAppToken()
  if (appToken !== undefined) deps.appToken = appToken

  let built: { body: Record<string, unknown>; state: string }
  try {
    built = toBody(await lookupAddress(input, deps))
  } catch {
    built = unavailable()
  }
  return { body: built.body, state: built.state }
}

export async function POST(request: Request): Promise<Response> {
  return runPipeline(request, 'lookup', handle)
}
