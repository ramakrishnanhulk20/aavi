// Does not cover: replies the live site has not given for these buildings, or how the view is drawn.
// The expected classes are read from the raw saved files, never from the model.
import { describe, expect, it } from 'vitest'
import type { AnswerBody } from '../src/client/types'
import { buildAnswerView } from '../src/ui/answerModel'
import { readLiveByName, readLiveLookups, stateOf } from './helpers/liveFixtures'

const answer = (name: string) => readLiveByName(name).body as AnswerBody

type RawSide = 'not-published' | { class: string | null }

// The segment rule, written from Requirement 13.2: the side's own class when it has one, else the answer's.
function segment(side: RawSide, answerClass: string): string {
  return typeof side === 'object' && side.class !== null ? side.class : answerClass
}

describe('the answer view of the saved live answers', () => {
  it('gives Akron City Hall a non-lead utility side and an unknown home side', () => {
    const body = answer('split-akron-cityhall')
    expect((body.utilitySide as { class: string }).class).toBe('non-lead')
    expect((body.homeSide as { class: string }).class).toBe('unknown')
    const view = buildAnswerView(body)
    expect(view.segments).toEqual({ utility: 'non-lead', home: 'unknown' })
    expect(view.ghost.show).toBe(false)
    expect(view.classWord).toEqual({ primary: 'UNKNOWN' })
    expect(view.recordsLine).toBe('The utility lists 2 records at this address. Aavi shows the most serious one.')
    expect(view.wholeLine).toBeUndefined()
  })

  it('gives the Detroit store lead on both sides, from the whole-line class', () => {
    const body = answer('lead-detroit-store')
    expect((body.utilitySide as { class: null }).class).toBeNull()
    expect((body.homeSide as { class: null }).class).toBeNull()
    expect(body.class).toBe('lead')
    const view = buildAnswerView(body)
    expect(view.segments).toEqual({ utility: 'lead', home: 'lead' })
    expect(view.ghost).toEqual({ show: true, emitter: [1014, 740] })
    expect(view.sides.map((s) => s.classWord)).toEqual(['NOT CLASSIFIED', 'NOT CLASSIFIED'])
    expect(view.wholeLine?.row.rawText).toBe('"Lead"')
    expect(view.recordsLine).toBeUndefined()
  })

  it('shows the blank value in the DC building as blank in the record', () => {
    const body = answer('nonlead-dc-wilson')
    const blank = (body.homeSide as { parts: { raw: string | null }[] }).parts.find((p) => p.raw === '')
    expect(blank).toBeDefined()
    const view = buildAnswerView(body)
    const home = view.sides.find((s) => s.label === 'HOME SIDE')
    expect(home?.rows.map((r) => r.rawText)).toEqual(['"NON-LEAD"', '(blank in the record)'])
    expect(home?.rows[1]?.note).toBe('Extra detail. It can make the answer more serious, never less.')
  })

  it('shows a missing value in the galvanized Detroit building as blank in the record', () => {
    const view = buildAnswerView(answer('galvanized-detroit-alumni-house'))
    expect(view.classWord).toEqual({ primary: 'GALVANIZED', secondary: 'REQUIRING REPLACEMENT' })
    expect(view.segments).toEqual({ utility: 'galvanized-requiring-replacement', home: 'galvanized-requiring-replacement' })
    expect(view.sides.flatMap((s) => s.rows.map((r) => r.rawText))).toEqual(['(blank in the record)', '(blank in the record)'])
    expect(view.ghost.show).toBe(false)
  })

  const answers = readLiveLookups().filter((f) => stateOf(f.body) === 'answer')

  it.each(answers.map((f) => [f.name, f.body as AnswerBody] as const))('%s follows the segment rule of its raw file', (_name, body) => {
    const view = buildAnswerView(body)
    const utility = segment(body.utilitySide as RawSide, body.class)
    const home = segment(body.homeSide as RawSide, body.class)
    expect(view.segments).toEqual({ utility, home })
    expect(view.ghost.show).toBe(utility === 'lead' || home === 'lead')
    expect(view.matchedAddress).toBe(body.matchedAddress)
    expect(view.source.href).toBe(body.sourceUrl)
  })
})
