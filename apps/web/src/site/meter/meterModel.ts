import type { Class } from '../../client/types'
import type { MeterHandoff } from '../guide/handoff'
import { FINDINGS, LOOK_TEXT, RESULT_COPY, SCRATCH_TEXT } from './meterCopy'

export type StepId = 'start' | 'meter' | 'line' | 'look' | 'scratch' | 'magnet' | 'photos' | 'result'

export type Answers = {
  meter?: 'found' | 'not-found'
  line?: 'found' | 'not-found'
  look?: 'plastic' | 'copper' | 'grey' | 'cant-tell'
  scratch?: 'soft' | 'hard' | 'copper'
  magnet?: 'sticks' | 'no-stick'
}

export type Finding = 'lead' | 'galvanized' | 'copper' | 'plastic' | 'unclear' | 'cant-tell' | 'not-reached'

export const STEP_ORDER: readonly StepId[] = ['start', 'meter', 'line', 'look', 'scratch', 'magnet', 'photos', 'result']

// A step that is left on its own when it has no answer yet, so a missing answer can never skip ahead.
export function nextStep(step: StepId, answers: Answers): StepId {
  switch (step) {
    case 'start':
      return 'meter'
    case 'meter':
      if (answers.meter === 'found') return 'line'
      return answers.meter === 'not-found' ? 'photos' : 'meter'
    case 'line':
      if (answers.line === 'found') return 'look'
      return answers.line === 'not-found' ? 'photos' : 'line'
    case 'look':
      if (answers.look === 'plastic' || answers.look === 'cant-tell') return 'photos'
      if (answers.look === 'copper') return 'magnet'
      return answers.look === 'grey' ? 'scratch' : 'look'
    case 'scratch':
      return 'magnet'
    case 'magnet':
      return 'photos'
    case 'photos':
      return 'result'
    case 'result':
      return 'result'
  }
}

// EPA's reading of the visible pipe. The scratch answer only counts for a grey pipe, so an answer left
// over from before the look was changed cannot change the result.
export function finding(answers: Answers): Finding | null {
  if (answers.meter === 'not-found') return 'not-reached'
  if (answers.meter === undefined) return null
  if (answers.line === 'not-found') return 'not-reached'
  if (answers.line === undefined) return null
  if (answers.look === 'plastic') return 'plastic'
  if (answers.look === 'cant-tell') return 'cant-tell'
  if (answers.look === undefined || answers.magnet === undefined) return null
  const colour = answers.look === 'copper' ? 'copper' : answers.scratch
  if (colour === undefined) return null
  const sticks = answers.magnet === 'sticks'
  if (colour === 'copper') return sticks ? 'unclear' : 'copper'
  if (colour === 'soft') return sticks ? 'unclear' : 'lead'
  return sticks ? 'galvanized' : 'unclear'
}

const QUESTION_ORDER = ['meter', 'line', 'look', 'scratch', 'magnet'] as const

// Going back and answering differently must not leave answers of the old path behind.
export function clearAfter(step: StepId, answers: Answers): Answers {
  const at = QUESTION_ORDER.findIndex((key) => key === step)
  if (at === -1) return { ...answers }
  const kept: Answers = {}
  for (const key of QUESTION_ORDER.slice(0, at + 1)) {
    const value = answers[key]
    if (value !== undefined) Object.assign(kept, { [key]: value })
  }
  return kept
}

// The step before this one on the path the answers took, so Back never lands on a step that was skipped.
export function previousStep(step: StepId, answers: Answers): StepId | null {
  if (step === 'start') return null
  let walker: StepId = 'start'
  for (let moves = 0; moves < STEP_ORDER.length; moves += 1) {
    const next = nextStep(walker, answers)
    if (next === step) return walker
    if (next === walker) return null
    walker = next
  }
  return null
}

export function stepNumber(step: StepId): number {
  return STEP_ORDER.indexOf(step) + 1
}

export type RailState = 'done' | 'current' | 'skipped' | 'future'

export function railStates(step: StepId, answers: Answers): Record<StepId, RailState> {
  const visited = new Set<StepId>()
  let walker: StepId = 'start'
  while (walker !== step && !visited.has(walker)) {
    visited.add(walker)
    const next = nextStep(walker, answers)
    if (next === walker) break
    walker = next
  }
  const reached = walker === step
  const at = STEP_ORDER.indexOf(step)
  const states = {} as Record<StepId, RailState>
  STEP_ORDER.forEach((id, index) => {
    if (index === at) states[id] = 'current'
    else if (index > at) states[id] = 'future'
    else states[id] = !reached || visited.has(id) ? 'done' : 'skipped'
  })
  return states
}

export function findingSentence(found: Finding): string {
  const word = FINDINGS[found].word
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
}

const NAMED: readonly Finding[] = ['lead', 'galvanized', 'copper', 'plastic']

// The one line under the comparison: is the check new evidence, a disagreement, or just one more record.
export function comparisonLine(record: Class, found: Finding): string {
  const named = NAMED.includes(found)
  if (record === 'unknown' && named) return RESULT_COPY.newEvidence
  const recordSaysLead = record === 'lead' || record === 'galvanized-requiring-replacement'
  if (recordSaysLead && (found === 'copper' || found === 'plastic')) return RESULT_COPY.disagree
  if (record === 'non-lead' && (found === 'lead' || found === 'galvanized')) return RESULT_COPY.disagree
  return RESULT_COPY.addToFile
}

// The visitor's own calendar day, not the UTC day, so an evening check is not dated tomorrow.
export function localDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export interface ReportInput {
  date: string
  address: string | null
  utility: string | null
  handoff: MeterHandoff | null
  answers: Answers
  finding: Finding
  sendTo: { url: string | null; phone: string | null }
}

function given(text: string | null): string {
  const trimmed = text === null ? '' : text.trim()
  return trimmed === '' ? 'Not given' : trimmed
}

// The answer card's date text is a phrase when the record has a date ("Oct 16, 2024, the date on the record") and a
// whole sentence when it has none ("The utility publishes no date for this record."). This makes either one a sentence.
export function recordDateLine(recordDate: string): string {
  return recordDate.endsWith('.') ? recordDate : `As of ${recordDate}.`
}

// The nine facts of the report, in the order they are printed. The finding line holds the word, a line
// break, then the sentence, so the PDF can set the word large and the sentence small.
export function reportLines(input: ReportInput): { label: string; value: string }[] {
  const { answers, handoff } = input
  const found = FINDINGS[input.finding]
  const scratch = answers.look === 'grey' ? answers.scratch : undefined
  let meter = 'Not asked'
  if (answers.meter === 'found') meter = 'Yes'
  else if (answers.meter === 'not-found') meter = 'No'
  let line = 'Not asked'
  if (answers.line === 'found') line = 'Yes'
  else if (answers.line === 'not-found') line = 'No'
  let magnet = 'Not done'
  if (answers.magnet === 'sticks') magnet = 'It stuck'
  else if (answers.magnet === 'no-stick') magnet = 'It did not stick'
  return [
    { label: 'Address', value: given(input.address) },
    { label: 'Water utility', value: given(input.utility) },
    {
      label: "The utility's record",
      value:
        handoff === null
          ? 'Not looked up with Aavi'
          : `${handoff.recordWords}. ${recordDateLine(handoff.recordDate)} Looked up ${input.date}. Source: ${handoff.sourceUrl}`,
    },
    { label: 'What the check found', value: `${found.word}\n${found.paragraphs[0] ?? ''}` },
    { label: 'Water meter found', value: meter },
    { label: 'Pipe found', value: line },
    { label: 'How it looked', value: answers.look === undefined ? 'Not asked' : LOOK_TEXT[answers.look] },
    { label: 'Scratch test', value: scratch === undefined ? 'Not done' : SCRATCH_TEXT[scratch] },
    { label: 'Magnet test', value: magnet },
  ]
}

// A photo is shrunk only when its long side is over the limit, and never to nothing.
export function downscaleSize(width: number, height: number, max: number): { width: number; height: number } {
  const long = Math.max(width, height)
  if (long <= max) return { width, height }
  const scale = max / long
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

// The largest size that fits inside the box with the same shape. It grows a small picture too.
export function scaleToFit(
  width: number,
  height: number,
  boxWidth: number,
  boxHeight: number,
): { width: number; height: number } {
  if (boxWidth * height <= boxHeight * width) return { width: boxWidth, height: (height * boxWidth) / width }
  return { width: (width * boxHeight) / height, height: boxHeight }
}
