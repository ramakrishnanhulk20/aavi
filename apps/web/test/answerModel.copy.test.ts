// Does not cover: layout, colour values or the order things are drawn in. It checks the words only.
// Each case starts from a saved live reply. Where no building gave a form (the "record date" basis and
// "date unavailable"), one field of a saved reply is changed and nothing else.
import { describe, expect, it } from 'vitest'
import type { AnswerBody } from '../src/client/types'
import { buildAnswerView } from '../src/ui/answerModel'
import { readLiveByName } from './helpers/liveFixtures'

const answer = (name: string) => readLiveByName(name).body as AnswerBody

const lead = answer('lead-detroit-store')
const grr = answer('galvanized-detroit-alumni-house')
const unknown = answer('unknown-detroit-caymc')
const nonLeadDated = answer('nonlead-norfolk-cityhall')
const nonLeadUndated = answer('nonlead-dc-wilson')
const akron = answer('split-akron-cityhall')

describe('answer copy, word for word', () => {
  it('opens with the overline and the matched address', () => {
    const view = buildAnswerView(lead)
    expect(view.overline).toBe("YOUR UTILITY'S RECORD FOR")
    expect(view.matchedAddress).toBe(lead.matchedAddress)
  })

  it('prints the class word for each class', () => {
    expect(buildAnswerView(lead).classWord).toEqual({ primary: 'LEAD' })
    expect(buildAnswerView(grr).classWord).toEqual({ primary: 'GALVANIZED', secondary: 'REQUIRING REPLACEMENT' })
    expect(buildAnswerView(unknown).classWord).toEqual({ primary: 'UNKNOWN' })
    expect(buildAnswerView(nonLeadDated).classWord).toEqual({ primary: 'NON-LEAD' })
  })

  it('names the colour of each class', () => {
    expect(buildAnswerView(lead).classColor).toBe('lead')
    expect(buildAnswerView(grr).classColor).toBe('grr')
    expect(buildAnswerView(unknown).classColor).toBe('unknown')
    expect(buildAnswerView(nonLeadDated).classColor).toBe('nonlead')
  })

  it('states what the record says for each class', () => {
    expect(buildAnswerView(lead).statement).toBe("The utility's record says lead.")
    expect(buildAnswerView(grr).statement).toBe("The utility's record says galvanized, requiring replacement.")
    expect(buildAnswerView(unknown).statement).toBe(
      "The utility's record does not classify this line as lead or non-lead. This is the most common answer.",
    )
  })

  it('dates the non-lead statement when the record has a date', () => {
    expect(nonLeadDated.asOf).toEqual({ date: '2026-12-03', basis: 'dataset last updated' })
    expect(buildAnswerView(nonLeadDated).statement).toBe("The utility's record says non-lead, as of Dec 3, 2026.")
  })

  it('says the utility publishes no date when it publishes none', () => {
    expect(nonLeadUndated.asOf).toBe('date not published')
    expect(buildAnswerView(nonLeadUndated).statement).toBe(
      "The utility's record says non-lead. The utility publishes no date for this record.",
    )
  })

  it('does not say the utility publishes no date when the date only failed to load', () => {
    const view = buildAnswerView({ ...nonLeadUndated, asOf: 'date unavailable' })
    expect(view.statement).toBe("The utility's record says non-lead. The record's date could not be read just now.")
  })

  it('explains what each class means', () => {
    expect(buildAnswerView(lead).meaning).toBe('A lead service line can put lead into the water that reaches your tap.')
    expect(buildAnswerView(grr).meaning).toBe(
      'Galvanized pipe that is, or once was, downstream of a lead pipe can hold lead and release it into your water. That is why the federal rule counts it as needing replacement.',
    )
    expect(buildAnswerView(unknown).meaning).toBe(
      'Unknown means the utility has not confirmed what this line is made of, even where its record lists a material. Some or all of it could be lead. You can often find out yourself at the water meter.',
    )
    expect(buildAnswerView(nonLeadDated).meaning).toBe('Old faucets and solder inside a home can still add lead.')
  })

  it('carries the notice on every class', () => {
    for (const body of [lead, grr, unknown, nonLeadDated]) {
      expect(buildAnswerView(body).notice).toBe("This is the water utility's own record, not a water test.")
    }
  })

  it('titles and explains the two sides', () => {
    const view = buildAnswerView(akron)
    expect(view.sidesTitle).toBe('BOTH SIDES OF THE LINE')
    expect(view.sidesExplainer).toBe(
      'The record splits the pipe in two: the part the utility owns, from the water main, and the part the property owner owns, into the home. Where one ends depends on the city.',
    )
    expect(view.sides.map((s) => s.label)).toEqual(['UTILITY SIDE', 'HOME SIDE'])
  })

  it('writes a side with a class of its own in that class word and colour, with no note', () => {
    const view = buildAnswerView(akron)
    expect(view.sides[0]).toMatchObject({ classWord: 'NON-LEAD', classColor: 'nonlead', note: null })
    expect(view.sides[1]).toMatchObject({ classWord: 'UNKNOWN', classColor: 'unknown', note: null })
  })

  it('writes a side with no class of its own as not classified', () => {
    const side = buildAnswerView(lead).sides[0]
    expect(side).toMatchObject({
      classWord: 'NOT CLASSIFIED',
      classColor: null,
      note: 'The utility does not classify this side on its own. The whole-line class applies.',
    })
  })

  it('writes a side the utility does not publish as not published, with no rows', () => {
    const side = buildAnswerView({ ...akron, homeSide: 'not-published' }).sides[1]
    expect(side).toEqual({
      label: 'HOME SIDE',
      classWord: 'NOT PUBLISHED',
      classColor: null,
      note: 'The utility does not publish this part.',
      rows: [],
    })
  })

  it('writes each part row with its field, its quoted value, its class chip and its note', () => {
    const row = buildAnswerView(akron).sides[0]?.rows[0]
    expect(row).toEqual({
      field: 'Material_S',
      rawText: '"OT"',
      classChip: 'non-lead',
      chipWord: 'NON-LEAD',
      chipColor: 'nonlead',
      note: 'Official class',
    })
    const extra = buildAnswerView(lead).sides[0]?.rows[0]
    expect(extra?.note).toBe('Extra detail. The chip shows what this value means on its own, not the class of the line. It can make the answer more serious, never less.')
    expect(extra?.rawText).toBe('"PB"')
  })

  it('shows the whole line card only when the utility publishes one', () => {
    expect(buildAnswerView(lead).wholeLine).toEqual({
      label: 'WHOLE LINE',
      row: {
        field: 'FEDERALCLASSIFICATION',
        rawText: '"Lead"',
        classChip: 'lead',
        chipWord: 'LEAD',
        chipColor: 'lead',
        note: 'Official class',
      },
    })
    expect(buildAnswerView(akron).wholeLine).toBeUndefined()
  })

  it('links the source by name, in a new tab, with noopener and noreferrer', () => {
    expect(buildAnswerView(akron).source).toEqual({
      label: 'SOURCE',
      text: 'City of Akron ↗',
      href: akron.sourceUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
    })
  })

  it('words the record date for each basis', () => {
    const view = (basis: 'record date' | 'layer last edited' | 'dataset last updated') =>
      buildAnswerView({ ...akron, asOf: { date: '2024-10-16', basis } })
    expect(buildAnswerView(akron).recordDateLabel).toBe('RECORD DATE')
    expect(view('record date').recordDateText).toBe('Oct 16, 2024, the date on the record')
    expect(view('layer last edited').recordDateText).toBe('Oct 16, 2024, when the utility last edited its map layer')
    expect(view('dataset last updated').recordDateText).toBe('Oct 16, 2024, when the utility last updated its dataset')
  })

  it('words the record date when there is none', () => {
    expect(buildAnswerView(lead).recordDateText).toBe('The utility publishes no date for this record.')
    expect(buildAnswerView({ ...lead, asOf: 'date unavailable' }).recordDateText).toBe(
      "The record's date could not be read just now.",
    )
  })

  it('formats a day without shifting it across a time zone', () => {
    const view = (date: string) => buildAnswerView({ ...akron, asOf: { date, basis: 'record date' } }).recordDateText
    expect(view('2025-01-01')).toBe('Jan 1, 2025, the date on the record')
    expect(view('2023-12-31')).toBe('Dec 31, 2023, the date on the record')
    expect(view('2024-02-29')).toBe('Feb 29, 2024, the date on the record')
  })

  it('names the way back', () => {
    expect(buildAnswerView(lead).buttonText).toBe('Look up another address')
  })
})
