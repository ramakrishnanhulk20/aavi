import type { AnswerBody, AsOfBody, Class, PartBody, SideBody } from '../client/types'
import { formatDay } from './dayText'

export type ClassColor = 'lead' | 'grr' | 'unknown' | 'nonlead'

// Scene points, in world units: where the pipe meets the meter, and the curb stop.
export const METER_POINT: [number, number] = [1014, 740]
export const CURB_STOP_POINT: [number, number] = [820, 770]

export interface PartRow {
  field: string
  // The value in quotes as the utility wrote it, or "(blank in the record)".
  rawText: string
  classChip: Class
  chipWord: string
  chipColor: ClassColor
  note: 'Official class' | 'Extra detail. It can make the answer more serious, never less.'
}

export interface SideView {
  label: 'UTILITY SIDE' | 'HOME SIDE'
  classWord: string
  classWordSecond?: string
  // null when the side has no class of its own. Such a side never borrows a class colour.
  classColor: ClassColor | null
  note: string | null
  rows: PartRow[]
}

export interface AnswerView {
  overline: string
  matchedAddress: string
  classWord: { primary: string; secondary?: string }
  classColor: ClassColor
  statement: string
  meaning: string
  notice: string
  recordsLine?: string
  sidesTitle: string
  sidesExplainer: string
  sides: [SideView, SideView]
  wholeLine?: { label: 'WHOLE LINE'; row: PartRow }
  source: { label: 'SOURCE'; text: string; href: string; target: '_blank'; rel: 'noopener noreferrer' }
  recordDateLabel: 'RECORD DATE'
  recordDateText: string
  // The class each half of the drawn pipe takes.
  segments: { utility: Class; home: Class }
  ghost: { show: boolean; emitter: [number, number] }
  buttonText: string
}

const COLOR: Record<Class, ClassColor> = {
  lead: 'lead',
  'galvanized-requiring-replacement': 'grr',
  unknown: 'unknown',
  'non-lead': 'nonlead',
}

export const WORD: Record<Class, { primary: string; secondary?: string }> = {
  lead: { primary: 'LEAD' },
  'galvanized-requiring-replacement': { primary: 'GALVANIZED', secondary: 'REQUIRING REPLACEMENT' },
  unknown: { primary: 'UNKNOWN' },
  'non-lead': { primary: 'NON-LEAD' },
}

const MEANING: Record<Class, string> = {
  lead: 'A lead service line can put lead into the water that reaches your tap.',
  'galvanized-requiring-replacement':
    'Galvanized pipe that is, or once was, downstream of a lead pipe can hold lead and release it into your water. That is why the federal rule counts it as needing replacement.',
  unknown:
    'Unknown means nobody has recorded what the pipe is made of. It could be lead. You can often find out yourself at the water meter.',
  'non-lead': 'Old faucets and solder inside a home can still add lead.',
}

// The record's own words only, as of its own date. Nothing here says what the water is like.
function statement(cls: Class, asOf: AsOfBody): string {
  switch (cls) {
    case 'lead':
      return "The utility's record says lead."
    case 'galvanized-requiring-replacement':
      return "The utility's record says galvanized, requiring replacement."
    case 'unknown':
      return "The utility's record does not say what this line is made of. This is the most common answer."
    case 'non-lead':
      if (asOf === 'date not published') {
        return "The utility's record says non-lead. The utility publishes no date for this record."
      }
      // A date that failed to load is not a utility that publishes none.
      if (asOf === 'date unavailable') {
        return "The utility's record says non-lead. The record's date could not be read just now."
      }
      return `The utility's record says non-lead, as of ${formatDay(asOf.date)}.`
  }
}

function recordDateText(asOf: AsOfBody): string {
  if (asOf === 'date not published') return 'The utility publishes no date for this record.'
  if (asOf === 'date unavailable') return "The record's date could not be read just now."
  const day = formatDay(asOf.date)
  switch (asOf.basis) {
    case 'record date':
      return `${day}, the date on the record`
    case 'layer last edited':
      return `${day}, when the utility last edited its map layer`
    case 'dataset last updated':
      return `${day}, when the utility last updated its dataset`
  }
}

function chipWord(cls: Class): string {
  const word = WORD[cls]
  return word.secondary === undefined ? word.primary : `${word.primary} ${word.secondary}`
}

function partRow(part: PartBody): PartRow {
  return {
    field: part.field,
    rawText: part.raw === null || part.raw === '' ? '(blank in the record)' : `"${part.raw}"`,
    classChip: part.class,
    chipWord: chipWord(part.class),
    chipColor: COLOR[part.class],
    note: part.role === 'official' ? 'Official class' : 'Extra detail. It can make the answer more serious, never less.',
  }
}

function sideView(label: SideView['label'], side: SideBody | 'not-published'): SideView {
  if (side === 'not-published') {
    return { label, classWord: 'NOT PUBLISHED', classColor: null, note: 'The utility does not publish this part.', rows: [] }
  }
  const rows = side.parts.map(partRow)
  if (side.class === null) {
    return {
      label,
      classWord: 'NOT CLASSIFIED',
      classColor: null,
      note: 'The utility does not classify this side on its own. The whole-line class applies.',
      rows,
    }
  }
  const word = WORD[side.class]
  const view: SideView = { label, classWord: word.primary, classColor: COLOR[side.class], note: null, rows }
  if (word.secondary !== undefined) view.classWordSecond = word.secondary
  return view
}

// A side with its own class is drawn in it. A side with none takes the whole-line answer.
function segmentClass(side: SideBody | 'not-published', answerClass: Class): Class {
  return side !== 'not-published' && side.class !== null ? side.class : answerClass
}

export function buildAnswerView(answer: AnswerBody): AnswerView {
  const utility = segmentClass(answer.utilitySide, answer.class)
  const home = segmentClass(answer.homeSide, answer.class)

  const view: AnswerView = {
    overline: "YOUR UTILITY'S RECORD FOR",
    matchedAddress: answer.matchedAddress,
    classWord: { ...WORD[answer.class] },
    classColor: COLOR[answer.class],
    statement: statement(answer.class, answer.asOf),
    meaning: MEANING[answer.class],
    notice: "This is the water utility's own record, not a water test.",
    sidesTitle: 'BOTH SIDES OF THE LINE',
    sidesExplainer:
      'The record splits the pipe in two: the part the utility owns, from the water main, and the part the property owner owns, into the home. Where one ends depends on the city.',
    sides: [sideView('UTILITY SIDE', answer.utilitySide), sideView('HOME SIDE', answer.homeSide)],
    source: {
      label: 'SOURCE',
      text: `${answer.sourceName} ↗`,
      href: answer.sourceUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
    },
    recordDateLabel: 'RECORD DATE',
    recordDateText: recordDateText(answer.asOf),
    segments: { utility, home },
    ghost: {
      show: utility === 'lead' || home === 'lead',
      emitter: home === 'lead' ? [...METER_POINT] : [...CURB_STOP_POINT],
    },
    buttonText: 'Look up another address',
  }

  if (answer.recordCount > 1) {
    view.recordsLine = `The utility lists ${answer.recordCount} records at this address. Aavi shows the most serious one.`
  }
  if (answer.wholeLine !== 'not-published') {
    view.wholeLine = { label: 'WHOLE LINE', row: partRow(answer.wholeLine) }
  }
  return view
}
