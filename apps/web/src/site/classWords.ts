import type { Class } from '../client/types'

// Short words for tags, legends and tables. The answer card keeps the full upper-case words in answerModel.
export const CLASS_TAG: Readonly<Record<Class, string>> = {
  lead: 'Lead',
  'galvanized-requiring-replacement': 'Galvanized, needs replacing',
  unknown: 'Unknown',
  'non-lead': 'Non-lead',
}

// The CSS suffix each class uses: ap-tag--lead, ap-tone-grr and so on.
export const CLASS_TONE: Readonly<Record<Class, 'lead' | 'grr' | 'unknown' | 'nonlead'>> = {
  lead: 'lead',
  'galvanized-requiring-replacement': 'grr',
  unknown: 'unknown',
  'non-lead': 'nonlead',
}

// Most severe first, the order EPA's rule and the engine use.
export const CLASS_ORDER: readonly Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']
