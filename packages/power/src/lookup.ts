import { z } from 'zod'
import {
  callApi,
  LOOKUP_RESPONSE_CAP,
  LOOKUP_TIMEOUT_MS,
  type ApiOutcome,
  type ApiRequest,
} from './http.js'
import { httpsLink } from './links.js'
import { LOOKUP_PATH, ORIGIN } from './origin.js'
import { lookupReply, type LookupReply } from './replySchemas.js'
import {
  CHOICE_CAP,
  FIELD_NAME_CAP,
  MATCHED_ADDRESS_CAP,
  quoted,
  RAW_VALUE_CAP,
  renderQuoted,
  SOURCE_NAME_CAP,
  UTILITY_NAME_CAP,
  WATER_SYSTEM_ID_CAP,
  WATER_SYSTEM_NAME_CAP,
  type QuotedText,
} from './text.js'
import {
  CLASS_STATEMENT,
  CONFIRM_NEXT,
  CUT_NEXT,
  LOOKUP_LABELS as L,
  nonLeadStatement,
  NOT_CLASSIFIED,
  NOT_PUBLISHED,
  NOTICE,
  PICK_NEXT,
  SERVICE,
  SERVICE_STATE,
  SOURCE_CHANGED,
  STATE_STATEMENT,
  wait,
  type ClassWord,
  type LookupState,
} from './wording.js'

export const lookupInput = z.strictObject({
  address: z.string().min(1).max(100),
  confirm: z.string().min(1).max(200).optional(),
})
export type LookupInput = z.infer<typeof lookupInput>

export type PartOut = {
  field: QuotedText
  role: 'official' | 'raise-only'
  raw: QuotedText | null
  class: ClassWord
}

export type SideOut =
  | { note: string }
  | { class: ClassWord; parts: PartOut[] }
  | { note: string; parts: PartOut[] }

export type LookupResult = {
  state: LookupState
  statement: string
  nextStep?: string
  waitSeconds?: number
  class?: ClassWord
  matchedAddress?: QuotedText
  sourceName?: QuotedText
  sourceKey?: QuotedText
  sourceLink?: string
  recordCount?: number
  asOf?: { date: string; basis: string } | { note: 'date not published' | 'date unavailable' }
  wholeLine?: PartOut | { note: string }
  utilitySide?: SideOut
  homeSide?: SideOut
  choices?: QuotedText[]
  choicesCut?: boolean
  waterSystems?: { id: QuotedText; name: QuotedText }[]
  utilities?: { name: QuotedText; link?: string }[]
  notice: string
}

export interface ToolReply {
  content: [{ type: 'text'; text: string }]
  structuredContent: LookupResult
}

export function buildLookupRequest(input: LookupInput, timeoutMs?: number): ApiRequest {
  const parsed = lookupInput.parse(input)
  return {
    method: 'POST',
    url: new URL(LOOKUP_PATH, ORIGIN),
    body: JSON.stringify(parsed),
    timeoutMs: timeoutMs ?? LOOKUP_TIMEOUT_MS,
    maxBytes: LOOKUP_RESPONSE_CAP,
  }
}

function serviceResult(waitSeconds?: number): LookupResult {
  const result: LookupResult = { state: SERVICE_STATE, statement: SERVICE, notice: NOTICE }
  if (waitSeconds !== undefined) {
    result.waitSeconds = waitSeconds
    result.nextStep = wait(waitSeconds)
  }
  return result
}

type ReplyPart = {
  field: string
  role: 'official' | 'raise-only'
  raw: string | null
  class: ClassWord
}

function mapPart(p: ReplyPart): PartOut {
  return {
    field: quoted(p.field, FIELD_NAME_CAP),
    role: p.role,
    raw: p.raw === null ? null : quoted(p.raw, RAW_VALUE_CAP),
    class: p.class,
  }
}

function mapSide(side: 'not-published' | { class: ClassWord | null; parts: ReplyPart[] }): SideOut {
  if (side === 'not-published') return { note: NOT_PUBLISHED }
  const parts = side.parts.map(mapPart)
  if (side.class === null) return { note: NOT_CLASSIFIED, parts }
  return { class: side.class, parts }
}

function mapAnswer(r: Extract<LookupReply, { state: 'answer' }>): LookupResult {
  const asOf =
    typeof r.asOf === 'string'
      ? { note: r.asOf }
      : { date: r.asOf.date, basis: r.asOf.basis }
  const asOfText = typeof r.asOf === 'string' ? null : `${r.asOf.date} (${r.asOf.basis})`
  const statement =
    r.class === 'non-lead' ? nonLeadStatement(asOfText) : CLASS_STATEMENT[r.class]

  const result: LookupResult = {
    state: 'answer',
    statement,
    class: r.class,
    matchedAddress: quoted(r.matchedAddress, MATCHED_ADDRESS_CAP),
    sourceName: quoted(r.sourceName, SOURCE_NAME_CAP),
    sourceKey: quoted(r.source, SOURCE_NAME_CAP),
    recordCount: r.recordCount,
    asOf,
    wholeLine: r.wholeLine === 'not-published' ? { note: NOT_PUBLISHED } : mapPart(r.wholeLine),
    utilitySide: mapSide(r.utilitySide),
    homeSide: mapSide(r.homeSide),
    notice: NOTICE,
  }
  const link = httpsLink(r.sourceUrl)
  if (link !== null) result.sourceLink = link
  return result
}

function mapReply(r: LookupReply): LookupResult {
  switch (r.state) {
    case 'answer':
      return mapAnswer(r)
    case 'confirm-address':
      return {
        state: r.state,
        statement: CONFIRM_NEXT,
        nextStep: CONFIRM_NEXT,
        choices: r.choices.map((c) => quoted(c, CHOICE_CAP)),
        notice: NOTICE,
      }
    case 'more-than-one-address': {
      const cut = r.choicesCut === true
      return {
        state: r.state,
        statement: cut ? CUT_NEXT : PICK_NEXT,
        nextStep: PICK_NEXT,
        choices: r.choices.slice(0, 10).map((c) => quoted(c, CHOICE_CAP)),
        choicesCut: cut,
        notice: NOTICE,
      }
    }
    case 'not-covered': {
      const result: LookupResult = {
        state: r.state,
        statement: STATE_STATEMENT['not-covered'],
        notice: NOTICE,
      }
      if (r.waterSystems !== undefined && r.waterSystems.length > 0) {
        result.waterSystems = r.waterSystems.slice(0, 3).map((w) => ({
          id: quoted(w.id, WATER_SYSTEM_ID_CAP),
          name: quoted(w.name, WATER_SYSTEM_NAME_CAP),
        }))
      }
      return result
    }
    case 'could-not-confirm-utility':
      return {
        state: r.state,
        statement: STATE_STATEMENT['could-not-confirm-utility'],
        utilities: r.utilities.slice(0, 10).map((u) => {
          const out: { name: QuotedText; link?: string } = {
            name: quoted(u.name, UTILITY_NAME_CAP),
          }
          const link = httpsLink(u.publisherPage)
          if (link !== null) out.link = link
          return out
        }),
        notice: NOTICE,
      }
    case 'source-changed':
      return { state: r.state, statement: SOURCE_CHANGED, notice: NOTICE }
    case 'address-not-found':
    case 'no-exact-match':
    case 'could-not-confirm-unique-match':
    case 'source-unavailable':
      return { state: r.state, statement: STATE_STATEMENT[r.state], notice: NOTICE }
  }
}

export function mapLookup(outcome: ApiOutcome): LookupResult {
  if (outcome.kind !== 'json') return serviceResult(outcome.waitSeconds)
  try {
    const parsed = lookupReply.safeParse(outcome.value)
    if (!parsed.success) return serviceResult()
    return mapReply(parsed.data)
  } catch {
    return serviceResult()
  }
}

const q = renderQuoted

function partLines(prefix: string, p: PartOut): string[] {
  return [
    `${prefix} ${L.field}: ${q(p.field)}`,
    `${prefix} ${L.role}: ${p.role}`,
    `${prefix} ${L.raw}: ${p.raw === null ? L.noRawValue : q(p.raw)}`,
    `${prefix} ${L.partClass}: ${p.class}`,
  ]
}

function sideLines(label: string, side: SideOut): string[] {
  if ('class' in side) {
    return [`${label}: ${side.class}`, ...side.parts.flatMap((p) => partLines(`  ${label}`, p))]
  }
  const head = `${label}: ${side.note}`
  return 'parts' in side
    ? [head, ...side.parts.flatMap((p) => partLines(`  ${label}`, p))]
    : [head]
}

export function renderLookup(result: LookupResult): string {
  const lines: string[] = [result.statement]
  if (result.class !== undefined) lines.push(`${L.class}: ${result.class}`)
  if (result.matchedAddress) lines.push(`${L.matchedAddress}: ${q(result.matchedAddress)}`)
  if (result.sourceName) lines.push(`${L.source}: ${q(result.sourceName)}`)
  if (result.sourceKey) lines.push(`${L.sourceKey}: ${q(result.sourceKey)}`)
  if (result.sourceLink) lines.push(`${L.sourceLink}: ${result.sourceLink}`)
  if (result.recordCount !== undefined) lines.push(`${L.recordCount}: ${result.recordCount}`)
  if (result.asOf) {
    lines.push(
      `${L.asOf}: ${'note' in result.asOf ? result.asOf.note : `${result.asOf.date} (${result.asOf.basis})`}`,
    )
  }
  if (result.wholeLine) {
    if ('note' in result.wholeLine) lines.push(`${L.wholeLine}: ${result.wholeLine.note}`)
    else lines.push(...partLines(L.wholeLine, result.wholeLine))
  }
  if (result.utilitySide) lines.push(...sideLines(L.utilitySide, result.utilitySide))
  if (result.homeSide) lines.push(...sideLines(L.homeSide, result.homeSide))
  for (const c of result.choices ?? []) lines.push(`${L.choice}: ${q(c)}`)
  for (const w of result.waterSystems ?? []) {
    lines.push(`${L.waterSystem}: ${q(w.id)} ${q(w.name)}`)
  }
  for (const u of result.utilities ?? []) {
    lines.push(`${L.utility}: ${q(u.name)}`)
    if (u.link) lines.push(`${L.link}: ${u.link}`)
  }
  if (result.nextStep && result.nextStep !== result.statement) lines.push(result.nextStep)
  lines.push(result.notice)
  return lines.join('\n')
}

export function toolReply(result: LookupResult): ToolReply {
  return {
    content: [{ type: 'text', text: renderLookup(result) }],
    structuredContent: result,
  }
}

// The caller has already parsed `input` with lookupInput. Any failure here is the plain non-answer.
export async function runLookup(
  fetchImpl: typeof fetch,
  input: LookupInput,
  timeoutMs?: number,
): Promise<ToolReply> {
  try {
    const outcome = await callApi(fetchImpl, buildLookupRequest(input, timeoutMs))
    return toolReply(mapLookup(outcome))
  } catch {
    return toolReply(serviceResult())
  }
}
