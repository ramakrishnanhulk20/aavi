// Does not cover: how the diagram looks, the drawing animation, or replies the live site has not given.
// It reads the diagram model for every saved live answer and checks it against the raw reply.
import { describe, expect, it } from 'vitest'
import { parseLookupReply } from '../src/client/lookupReply'
import type { AnswerBody, Class } from '../src/client/types'
import { WORD, buildAnswerView, type AnswerView } from '../src/ui/answerModel'
import { loadFixtures } from '../src/ui/loadFixtures'
import {
  CLASS_TOKEN,
  IDLE_DIAGRAM_LABEL,
  diagramLabel,
  hasGalvanized,
  hasLead,
  segmentTokens,
  segmentWords,
} from '../src/site/diagramModel'
import { LIVE_DIR } from './helpers/liveFixtures'

// Written out here, not imported, so the model is checked against the brief and not against itself.
const TOKEN_OF: Record<Class, string> = {
  lead: 'lead',
  'galvanized-requiring-replacement': 'grr',
  unknown: 'unknown',
  'non-lead': 'nonlead',
}

interface SavedAnswer {
  name: string
  body: AnswerBody
  view: AnswerView
}

const answers: SavedAnswer[] = loadFixtures(LIVE_DIR)
  .fixtures.filter((f) => f.request.path === '/api/lookup')
  .flatMap((f) => {
    const reply = parseLookupReply(f.status, f.retryAfter ?? null, f.body)
    return reply.state === 'answer' ? [{ name: f.name, body: reply, view: buildAnswerView(reply) }] : []
  })

// A side with no class of its own takes the whole-line class, which is what the drawn pipe shows.
function segmentClasses(body: AnswerBody): { utility: Class; home: Class } {
  const side = (s: AnswerBody['utilitySide']): Class => (s !== 'not-published' && s.class !== null ? s.class : body.class)
  return { utility: side(body.utilitySide), home: side(body.homeSide) }
}

describe('the diagram model', () => {
  it('has the four class tokens', () => {
    expect(CLASS_TOKEN).toEqual(TOKEN_OF)
  })

  it('reads at least one lead answer and one galvanized answer from the saved replies', () => {
    expect(answers.length).toBeGreaterThan(0)
    expect(answers.some((a) => hasLead(a.view).utility || hasLead(a.view).home)).toBe(true)
    expect(answers.some((a) => hasGalvanized(a.view).utility || hasGalvanized(a.view).home)).toBe(true)
  })

  it('gives the idle label as one sentence about the main, the curb stop and the service line', () => {
    expect(IDLE_DIAGRAM_LABEL).toBe(
      'Diagram: the water main under the street, the curb stop, and the service line into a home.',
    )
  })

  it.each(answers.map((a) => [a.name, a] as const))('%s paints each side in its own class token', (_name, a) => {
    const classes = segmentClasses(a.body)
    expect(segmentTokens(a.view)).toEqual({
      utility: `var(--ap-${TOKEN_OF[classes.utility]})`,
      home: `var(--ap-${TOKEN_OF[classes.home]})`,
    })
  })

  it.each(answers.map((a) => [a.name, a] as const))('%s names the class each segment is painted', (_name, a) => {
    const utility = WORD[a.view.segments.utility].primary
    const home = WORD[a.view.segments.home].primary
    expect(segmentWords(a.view)).toEqual({ utility, home })
  })

  it.each(answers.map((a) => [a.name, a] as const))('%s labels the diagram with the segment words', (_name, a) => {
    const utility = WORD[a.view.segments.utility].primary
    const home = WORD[a.view.segments.home].primary
    expect(diagramLabel(a.view)).toBe(`Diagram: utility side ${utility}, home side ${home}.`)
  })

  it('names LEAD on both halves of the whole-line lead record, though its side cards are not classified', () => {
    const lead = answers.find((a) => a.name === 'lead-detroit-store')
    if (lead === undefined) throw new Error('no saved lead-detroit-store answer')
    expect(lead.view.sides[0].classWord).toBe('NOT CLASSIFIED')
    expect(segmentWords(lead.view)).toEqual({ utility: 'LEAD', home: 'LEAD' })
    expect(diagramLabel(lead.view)).toBe('Diagram: utility side LEAD, home side LEAD.')
  })

  it('names GALVANIZED on both halves of the whole-line galvanized record', () => {
    const galvanized = answers.find((a) => a.name === 'galvanized-detroit-alumni-house')
    if (galvanized === undefined) throw new Error('no saved galvanized-detroit-alumni-house answer')
    expect(galvanized.view.sides[0].classWord).toBe('NOT CLASSIFIED')
    expect(segmentWords(galvanized.view)).toEqual({ utility: 'GALVANIZED', home: 'GALVANIZED' })
  })

  it.each(answers.map((a) => [a.name, a] as const))('%s marks lead and galvanized from the drawn segments', (_name, a) => {
    const classes = segmentClasses(a.body)
    expect(hasLead(a.view)).toEqual({ utility: classes.utility === 'lead', home: classes.home === 'lead' })
    expect(hasGalvanized(a.view)).toEqual({
      utility: classes.utility === 'galvanized-requiring-replacement',
      home: classes.home === 'galvanized-requiring-replacement',
    })
  })
})
