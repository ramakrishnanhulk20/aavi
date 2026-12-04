import type { Class } from '../client/types'
import { WORD, type AnswerView, type ClassColor } from '../ui/answerModel'

// The custom property name on `.site` that holds each class colour.
export const CLASS_TOKEN: Record<Class, ClassColor> = {
  lead: 'lead',
  'galvanized-requiring-replacement': 'grr',
  unknown: 'unknown',
  'non-lead': 'nonlead',
}

export const IDLE_DIAGRAM_LABEL =
  'Diagram: the water main under the street, the curb stop, and the service line into a home.'

function tokenVar(cls: Class): string {
  return `var(--ap-${CLASS_TOKEN[cls]})`
}

// Each half of the drawn pipe takes the class the answer model gave that segment.
export function segmentTokens(view: AnswerView): { utility: string; home: string } {
  return { utility: tokenVar(view.segments.utility), home: tokenVar(view.segments.home) }
}

// The word a segment's label shows is the class the segment is painted, not the side card's word. A
// whole-line record paints both halves in its class while its side cards read NOT CLASSIFIED.
export function segmentWords(view: AnswerView): { utility: string; home: string } {
  return { utility: WORD[view.segments.utility].primary, home: WORD[view.segments.home].primary }
}

export function diagramLabel(view: AnswerView): string {
  const words = segmentWords(view)
  return `Diagram: utility side ${words.utility}, home side ${words.home}.`
}

export function hasLead(view: AnswerView): { utility: boolean; home: boolean } {
  return { utility: view.segments.utility === 'lead', home: view.segments.home === 'lead' }
}

export function hasGalvanized(view: AnswerView): { utility: boolean; home: boolean } {
  const grr: Class = 'galvanized-requiring-replacement'
  return { utility: view.segments.utility === grr, home: view.segments.home === grr }
}
