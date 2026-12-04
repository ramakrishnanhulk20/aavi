// Covers the meter check's pure parts: the step table, the finding table, the rail states, the report
// lines, the copy that must stay word for word, and the size helpers. It does not cover the page
// (meter.page.render.test.ts), the PDF (meter.report.test.ts), or any browser behaviour such as focus,
// the file picker or the download.
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Class } from '../src/client/types'
import type { MeterHandoff } from '../src/site/guide/handoff'
import { FINDINGS, LOOK_TEXT, SCRATCH_TEXT, STEP_COPY, STEP_NAMES } from '../src/site/meter/meterCopy'
import {
  STEP_ORDER,
  clearAfter,
  comparisonLine,
  downscaleSize,
  finding,
  findingSentence,
  localDay,
  nextStep,
  previousStep,
  railStates,
  recordDateLine,
  reportLines,
  scaleToFit,
  stepNumber,
  type Answers,
  type Finding,
  type ReportInput,
  type StepId,
} from '../src/site/meter/meterModel'

const LONG_DASH = String.fromCharCode(0x2014)
// The research notes live outside the repo. Point AAVI_RESEARCH_DIR at their folder to run the quote check.
const FEDERAL = `${process.env.AAVI_RESEARCH_DIR ?? '.missing-research'}/federal.md`

describe('nextStep', () => {
  it('walks the fixed part of the path', () => {
    expect(nextStep('start', {})).toBe('meter')
    expect(nextStep('magnet', {})).toBe('photos')
    expect(nextStep('photos', {})).toBe('result')
    expect(nextStep('result', {})).toBe('result')
    expect(nextStep('scratch', { scratch: 'soft' })).toBe('magnet')
    expect(nextStep('scratch', { scratch: 'hard' })).toBe('magnet')
    expect(nextStep('scratch', { scratch: 'copper' })).toBe('magnet')
  })

  it('skips to the photos when the meter or the pipe cannot be reached', () => {
    expect(nextStep('meter', { meter: 'found' })).toBe('line')
    expect(nextStep('meter', { meter: 'not-found' })).toBe('photos')
    expect(nextStep('line', { meter: 'found', line: 'found' })).toBe('look')
    expect(nextStep('line', { meter: 'found', line: 'not-found' })).toBe('photos')
  })

  it('branches on how the pipe looks', () => {
    const base: Answers = { meter: 'found', line: 'found' }
    expect(nextStep('look', { ...base, look: 'plastic' })).toBe('photos')
    expect(nextStep('look', { ...base, look: 'cant-tell' })).toBe('photos')
    expect(nextStep('look', { ...base, look: 'copper' })).toBe('magnet')
    expect(nextStep('look', { ...base, look: 'grey' })).toBe('scratch')
  })

  it('stays on a question that has no answer yet', () => {
    expect(nextStep('meter', {})).toBe('meter')
    expect(nextStep('line', { meter: 'found' })).toBe('line')
    expect(nextStep('look', { meter: 'found', line: 'found' })).toBe('look')
  })
})

describe('finding', () => {
  const grey = (scratch: 'soft' | 'hard' | 'copper', magnet: 'sticks' | 'no-stick'): Answers => ({
    meter: 'found',
    line: 'found',
    look: 'grey',
    scratch,
    magnet,
  })
  const copper = (magnet: 'sticks' | 'no-stick'): Answers => ({ meter: 'found', line: 'found', look: 'copper', magnet })

  it('is not reached when the meter or the pipe was not found', () => {
    expect(finding({ meter: 'not-found' })).toBe('not-reached')
    expect(finding({ meter: 'found', line: 'not-found' })).toBe('not-reached')
  })

  it('reads plastic and a pipe nobody can tell straight after the look', () => {
    expect(finding({ meter: 'found', line: 'found', look: 'plastic' })).toBe('plastic')
    expect(finding({ meter: 'found', line: 'found', look: 'cant-tell' })).toBe('cant-tell')
  })

  it('reads a copper coloured pipe by the magnet', () => {
    expect(finding(copper('no-stick'))).toBe('copper')
    expect(finding(copper('sticks'))).toBe('unclear')
    expect(finding(grey('copper', 'no-stick'))).toBe('copper')
    expect(finding(grey('copper', 'sticks'))).toBe('unclear')
  })

  it('reads a grey pipe by the scratch and the magnet together', () => {
    expect(finding(grey('soft', 'no-stick'))).toBe('lead')
    expect(finding(grey('hard', 'sticks'))).toBe('galvanized')
    expect(finding(grey('soft', 'sticks'))).toBe('unclear')
    expect(finding(grey('hard', 'no-stick'))).toBe('unclear')
  })

  it('is undecided until the magnet is answered', () => {
    expect(finding({})).toBeNull()
    expect(finding({ meter: 'found' })).toBeNull()
    expect(finding({ meter: 'found', line: 'found' })).toBeNull()
    expect(finding({ meter: 'found', line: 'found', look: 'grey', scratch: 'soft' })).toBeNull()
    expect(finding({ meter: 'found', line: 'found', look: 'copper' })).toBeNull()
  })

  it('ignores a scratch answer left over from before the look was changed', () => {
    expect(finding({ meter: 'found', line: 'found', look: 'copper', scratch: 'soft', magnet: 'no-stick' })).toBe('copper')
    expect(finding({ meter: 'found', line: 'found', look: 'plastic', scratch: 'soft', magnet: 'no-stick' })).toBe('plastic')
    expect(finding({ meter: 'not-found', line: 'found', look: 'grey', scratch: 'soft', magnet: 'no-stick' })).toBe('not-reached')
  })
})

describe('clearAfter', () => {
  const all: Answers = { meter: 'found', line: 'found', look: 'grey', scratch: 'soft', magnet: 'no-stick' }

  it('drops the answers of every later step and keeps the earlier ones', () => {
    expect(clearAfter('look', all)).toEqual({ meter: 'found', line: 'found', look: 'grey' })
    expect(clearAfter('meter', all)).toEqual({ meter: 'found' })
    expect(clearAfter('magnet', all)).toEqual(all)
  })

  it('does not change the object it was given', () => {
    const before = { ...all }
    clearAfter('meter', all)
    expect(all).toEqual(before)
  })
})

describe('previousStep', () => {
  it('has nothing before the first step', () => {
    expect(previousStep('start', {})).toBeNull()
  })

  it('goes back along the path the answers took', () => {
    expect(previousStep('meter', {})).toBe('start')
    expect(previousStep('line', { meter: 'found' })).toBe('meter')
    expect(previousStep('look', { meter: 'found', line: 'found' })).toBe('line')
    expect(previousStep('scratch', { meter: 'found', line: 'found', look: 'grey' })).toBe('look')
    expect(previousStep('magnet', { meter: 'found', line: 'found', look: 'copper' })).toBe('look')
    expect(previousStep('magnet', { meter: 'found', line: 'found', look: 'grey', scratch: 'soft' })).toBe('scratch')
    expect(previousStep('result', { meter: 'not-found' })).toBe('photos')
  })

  it('goes back to the step that sent the visitor to the photos', () => {
    expect(previousStep('photos', { meter: 'not-found' })).toBe('meter')
    expect(previousStep('photos', { meter: 'found', line: 'not-found' })).toBe('line')
    expect(previousStep('photos', { meter: 'found', line: 'found', look: 'plastic' })).toBe('look')
    expect(previousStep('photos', { meter: 'found', line: 'found', look: 'grey', scratch: 'hard', magnet: 'sticks' })).toBe('magnet')
  })

  it('has no step before a step the path never reaches', () => {
    expect(previousStep('scratch', { meter: 'not-found' })).toBeNull()
  })
})

describe('the rail', () => {
  it('numbers the eight steps from one', () => {
    expect(STEP_ORDER).toEqual(['start', 'meter', 'line', 'look', 'scratch', 'magnet', 'photos', 'result'])
    expect(STEP_ORDER.map(stepNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('names the steps as the design gives them', () => {
    expect(STEP_ORDER.map((step) => STEP_NAMES[step])).toEqual([
      'Before you start',
      'Find the meter',
      'Find the pipe',
      'Look at it',
      'Scratch test',
      'Magnet test',
      'Photos',
      'Your result',
    ])
  })

  it('marks the first step current and every other step as ahead', () => {
    expect(railStates('start', {})).toEqual({
      start: 'current',
      meter: 'future',
      line: 'future',
      look: 'future',
      scratch: 'future',
      magnet: 'future',
      photos: 'future',
      result: 'future',
    })
  })

  it('marks the steps a plastic pipe passes over as skipped', () => {
    const states = railStates('photos', { meter: 'found', line: 'found', look: 'plastic' })
    expect(states).toEqual({
      start: 'done',
      meter: 'done',
      line: 'done',
      look: 'done',
      scratch: 'skipped',
      magnet: 'skipped',
      photos: 'current',
      result: 'future',
    })
  })

  it('marks every step after a missing meter as skipped on the way to the photos', () => {
    const states = railStates('photos', { meter: 'not-found' })
    expect(states.line).toBe('skipped')
    expect(states.look).toBe('skipped')
    expect(states.scratch).toBe('skipped')
    expect(states.magnet).toBe('skipped')
    expect(states.meter).toBe('done')
  })

  it('marks a copper pipe as skipping only the scratch test', () => {
    const states = railStates('result', { meter: 'found', line: 'found', look: 'copper', magnet: 'no-stick' })
    expect(states.scratch).toBe('skipped')
    expect(states.magnet).toBe('done')
    expect(states.photos).toBe('done')
    expect(states.result).toBe('current')
  })
})

describe('comparisonLine', () => {
  const NEW = 'Your check is new evidence. Send it to the utility.'
  const DISAGREE = 'Your check and the record disagree. Send the report to the utility and ask them to inspect the line.'
  const ADD = 'Send the report to the utility to add your check to their file.'

  it('calls a check new evidence when the record says unknown and the check named a material', () => {
    for (const found of ['lead', 'galvanized', 'copper', 'plastic'] as const) {
      expect(comparisonLine('unknown', found)).toBe(NEW)
    }
  })

  it('names a disagreement between a lead record and a safe check, and the reverse', () => {
    for (const record of ['lead', 'galvanized-requiring-replacement'] as const) {
      expect(comparisonLine(record, 'copper')).toBe(DISAGREE)
      expect(comparisonLine(record, 'plastic')).toBe(DISAGREE)
    }
    expect(comparisonLine('non-lead', 'lead')).toBe(DISAGREE)
    expect(comparisonLine('non-lead', 'galvanized')).toBe(DISAGREE)
  })

  it('uses the plain line for every other pair', () => {
    const classes: Class[] = ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']
    const found: Finding[] = ['lead', 'galvanized', 'copper', 'plastic', 'unclear', 'cant-tell', 'not-reached']
    const named = ['lead', 'galvanized', 'copper', 'plastic']
    const flagged = (record: Class, f: Finding): boolean =>
      (record === 'unknown' && named.includes(f)) ||
      ((record === 'lead' || record === 'galvanized-requiring-replacement') && (f === 'copper' || f === 'plastic')) ||
      (record === 'non-lead' && (f === 'lead' || f === 'galvanized'))
    for (const record of classes) {
      for (const f of found) {
        if (!flagged(record, f)) expect(comparisonLine(record, f), `${record} ${f}`).toBe(ADD)
      }
    }
  })

  it('writes the finding word in sentence case', () => {
    expect(findingSentence('lead')).toBe('May be lead')
    expect(findingSentence('galvanized')).toBe('Likely galvanized steel')
    expect(findingSentence('cant-tell')).toBe("Can't tell yet")
    expect(findingSentence('not-reached')).toBe('Not checked yet')
  })
})

describe('the findings copy', () => {
  const NOT_CLEAR =
    'This check did not give a clear answer. Your utility can inspect the line for you, and only a water test shows whether lead is in your water.'

  it('gives each finding its word and EPA words, word for word', () => {
    expect(FINDINGS.lead.word).toBe('MAY BE LEAD')
    expect(FINDINGS.lead.paragraphs).toEqual([
      "If your pipe can be easily scratched and a magnet doesn't stick to it then it may be made of lead.",
      'There is no safe level of lead in drinking water.',
    ])
    expect(FINDINGS.galvanized.word).toBe('LIKELY GALVANIZED STEEL')
    expect(FINDINGS.galvanized.paragraphs).toEqual([
      'Galvanized steel pipes can trap lead on their inside surface and periodically release those bits of lead, even after lead plumbing is removed.',
    ])
    expect(FINDINGS.copper.word).toBe('LIKELY COPPER')
    expect(FINDINGS.copper.paragraphs).toEqual([
      'Copper is not a source of lead in drinking water.',
      'You still may have lead elsewhere in your plumbing.',
    ])
    expect(FINDINGS.plastic.word).toBe('PLASTIC')
    expect(FINDINGS.plastic.paragraphs).toEqual([
      'Plastic is not a source of lead in drinking water.',
      'There still might be lead in other parts of your plumbing.',
    ])
  })

  it('gives the three findings that are ours no EPA link', () => {
    expect(FINDINGS.unclear).toMatchObject({ word: 'NOT CLEAR', paragraphs: [NOT_CLEAR], epa: false })
    expect(FINDINGS['cant-tell']).toMatchObject({ word: "CAN'T TELL YET", paragraphs: [NOT_CLEAR], epa: false })
    expect(FINDINGS['not-reached']).toMatchObject({
      word: 'NOT CHECKED YET',
      paragraphs: [
        "You could not reach the pipe this time. Your utility can inspect the line for you, and the steps for tonight still help.",
      ],
      epa: false,
    })
    for (const key of ['lead', 'galvanized', 'copper', 'plastic'] as const) expect(FINDINGS[key].epa).toBe(true)
  })

  it('colours each word as the design names it', () => {
    expect(FINDINGS.lead.tone).toBe('lead')
    expect(FINDINGS.galvanized.tone).toBe('grr')
    expect(FINDINGS.copper.tone).toBe('nonlead')
    expect(FINDINGS.plastic.tone).toBe('nonlead')
    expect(FINDINGS.unclear.tone).toBe('unknown')
    expect(FINDINGS['cant-tell'].tone).toBe('unknown')
    expect(FINDINGS['not-reached'].tone).toBe('unknown')
  })

  it.skipIf(!existsSync(FEDERAL))('quotes each EPA line as it stands in the saved research', () => {
    const research = readFileSync(FEDERAL, 'utf8')
    for (const key of ['lead', 'galvanized', 'copper', 'plastic'] as const) {
      for (const paragraph of FINDINGS[key].paragraphs) expect(research, paragraph).toContain(paragraph)
    }
  })
})

describe('the step copy', () => {
  it('asks each question as the design words it', () => {
    expect(STEP_COPY.start.question).toBe('Before you start')
    expect(STEP_COPY.meter.question).toBe('Can you find your water meter?')
    expect(STEP_COPY.line.question).toBe('Find the pipe that comes in from the street.')
    expect(STEP_COPY.look.question).toBe('What does the pipe look like where it comes in?')
    expect(STEP_COPY.scratch.question).toBe('Scratch it gently with the edge of the coin or key.')
    expect(STEP_COPY.magnet.question).toBe('Now hold the magnet against the pipe. Does it stick?')
    expect(STEP_COPY.photos.question).toBe('Add photos for your report')
  })

  it('gives the help text of the steps that have one', () => {
    expect(STEP_COPY.start.help).toBeNull()
    expect(STEP_COPY.meter.help).toBe(
      'Look in the basement, the crawlspace or the garage. If it is outside, it is usually between the street and the house, under a lid in the sidewalk or the yard.',
    )
    expect(STEP_COPY.line.help).toBe(
      'If your meter is inside, the pipe comes through the wall or the floor next to it. If your meter is outside, the pipe enters the home at the spot closest to it, usually on the side facing the street. It has a valve on it.',
    )
    expect(STEP_COPY.look.help).toBeNull()
    expect(STEP_COPY.scratch.help).toBe('Scratch close to where the pipe comes through the wall or the floor.')
    expect(STEP_COPY.magnet.help).toBeNull()
    expect(STEP_COPY.photos.help).toBe(
      'Optional. One of the pipe where it comes in, and one close-up of the scratch. Photos stay in this browser and go only into your report.',
    )
  })

  it('lists each answer with the value the model reads', () => {
    expect(STEP_COPY.start.options).toEqual([{ value: 'start', text: 'Start the check' }])
    expect(STEP_COPY.meter.options).toEqual([
      { value: 'found', text: 'Yes, I found it' },
      { value: 'not-found', text: "No, or I can't reach it" },
    ])
    expect(STEP_COPY.line.options).toEqual([
      { value: 'found', text: 'Found it' },
      { value: 'not-found', text: "I can't find it" },
    ])
    expect(STEP_COPY.look.options).toEqual([
      { value: 'plastic', text: 'Plastic: white, blue, black or green' },
      { value: 'copper', text: 'Orange-brown metal, like a penny' },
      { value: 'grey', text: 'Dull grey or silver metal' },
      { value: 'cant-tell', text: "I can't tell" },
    ])
    expect(STEP_COPY.scratch.options).toEqual([
      { value: 'soft', text: 'It scratched easily and looks shiny silver underneath' },
      { value: 'hard', text: 'It was hard to scratch' },
      { value: 'copper', text: 'It is orange-brown underneath' },
    ])
    expect(STEP_COPY.magnet.options).toEqual([
      { value: 'sticks', text: 'It sticks' },
      { value: 'no-stick', text: "It doesn't stick" },
    ])
    expect(STEP_COPY.photos.options.map((o) => o.text)).toEqual(['Continue'])
    expect(LOOK_TEXT.grey).toBe('Dull grey or silver metal')
    expect(SCRATCH_TEXT.hard).toBe('It was hard to scratch')
  })

  it('holds no em-dash anywhere in the copy', () => {
    const text = JSON.stringify([STEP_COPY, FINDINGS, STEP_NAMES])
    expect(text).not.toContain(LONG_DASH)
  })
})

describe('recordDateLine', () => {
  it('keeps a sentence the answer card already ends with a full stop', () => {
    expect(recordDateLine('The utility publishes no date for this record.')).toBe('The utility publishes no date for this record.')
    expect(recordDateLine("The record's date could not be read just now.")).toBe("The record's date could not be read just now.")
  })

  it('makes a dated phrase into one sentence', () => {
    expect(recordDateLine('Oct 16, 2024, the date on the record')).toBe('As of Oct 16, 2024, the date on the record.')
    expect(recordDateLine('Dec 3, 2026, when the utility last edited its map layer')).toBe(
      'As of Dec 3, 2026, when the utility last edited its map layer.',
    )
  })
})

describe('reportLines', () => {
  const handoff: MeterHandoff = {
    matchedAddress: '2 WOODWARD AVE, DETROIT, MI, 48226',
    sourceKey: 'detroit',
    utility: 'Detroit Water and Sewerage Department',
    recordClass: 'unknown',
    recordWords: 'UNKNOWN',
    // Detroit's record carries no date, so this is the answer card's own text for that case.
    recordDate: 'The utility publishes no date for this record.',
    sourceUrl: 'https://data.detroitmi.gov/datasets/lead-service-lines',
    lookedUpAt: '2026-12-04T15:00:00.000Z',
  }
  const full: ReportInput = {
    date: '2026-12-04',
    address: '2 Woodward Ave, Detroit',
    utility: 'Detroit Water and Sewerage Department',
    handoff,
    answers: { meter: 'found', line: 'found', look: 'grey', scratch: 'soft', magnet: 'no-stick' },
    finding: 'lead',
    sendTo: { url: null, phone: null },
  }
  const LABELS = [
    'Address',
    'Water utility',
    "The utility's record",
    'What the check found',
    'Water meter found',
    'Pipe found',
    'How it looked',
    'Scratch test',
    'Magnet test',
  ]

  it('holds the nine labels in order', () => {
    expect(reportLines(full).map((line) => line.label)).toEqual(LABELS)
  })

  it('fills every value from a full input', () => {
    const values = Object.fromEntries(reportLines(full).map((line) => [line.label, line.value]))
    expect(values['Address']).toBe('2 Woodward Ave, Detroit')
    expect(values['Water utility']).toBe('Detroit Water and Sewerage Department')
    expect(values["The utility's record"]).toBe(
      'UNKNOWN. The utility publishes no date for this record. Looked up 2026-12-04. Source: https://data.detroitmi.gov/datasets/lead-service-lines',
    )
    expect(values['What the check found']).toBe(
      "MAY BE LEAD\nIf your pipe can be easily scratched and a magnet doesn't stick to it then it may be made of lead.",
    )
    expect(values['Water meter found']).toBe('Yes')
    expect(values['Pipe found']).toBe('Yes')
    expect(values['How it looked']).toBe('Dull grey or silver metal')
    expect(values['Scratch test']).toBe('It scratched easily and looks shiny silver underneath')
    expect(values['Magnet test']).toBe('It did not stick')
  })

  it('says what was not given, not looked up, not asked and not done', () => {
    const empty: ReportInput = {
      ...full,
      address: null,
      utility: null,
      handoff: null,
      answers: { meter: 'not-found' },
      finding: 'not-reached',
    }
    const values = Object.fromEntries(reportLines(empty).map((line) => [line.label, line.value]))
    expect(values['Address']).toBe('Not given')
    expect(values['Water utility']).toBe('Not given')
    expect(values["The utility's record"]).toBe('Not looked up with Aavi')
    expect(values['Water meter found']).toBe('No')
    expect(values['Pipe found']).toBe('Not asked')
    expect(values['How it looked']).toBe('Not asked')
    expect(values['Scratch test']).toBe('Not done')
    expect(values['Magnet test']).toBe('Not done')
    expect(values['What the check found']).toContain('NOT CHECKED YET\nYou could not reach the pipe this time.')
  })

  it('reads the magnet answer in both words', () => {
    const stuck = reportLines({ ...full, answers: { ...full.answers, magnet: 'sticks' } })
    expect(stuck.find((line) => line.label === 'Magnet test')?.value).toBe('It stuck')
  })

  it('uses the first line of the finding for an unclear check', () => {
    const lines = reportLines({ ...full, finding: 'unclear' })
    expect(lines.find((line) => line.label === 'What the check found')?.value).toBe(
      'NOT CLEAR\nThis check did not give a clear answer. Your utility can inspect the line for you, and only a water test shows whether lead is in your water.',
    )
  })
})

describe('the size helpers', () => {
  it('keeps a photo that is already small', () => {
    expect(downscaleSize(800, 600, 1600)).toEqual({ width: 800, height: 600 })
    expect(downscaleSize(1600, 1200, 1600)).toEqual({ width: 1600, height: 1200 })
  })

  it('brings the long side to the limit and keeps the shape', () => {
    expect(downscaleSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 })
    expect(downscaleSize(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 })
  })

  it('never rounds a side to nothing', () => {
    expect(downscaleSize(100000, 10, 1600).height).toBeGreaterThanOrEqual(1)
  })

  it('fits a picture inside a box without changing its shape', () => {
    expect(scaleToFit(1600, 1200, 160, 160)).toEqual({ width: 160, height: 120 })
    expect(scaleToFit(1200, 1600, 160, 160)).toEqual({ width: 120, height: 160 })
    expect(scaleToFit(80, 80, 160, 160)).toEqual({ width: 160, height: 160 })
  })
})

describe('localDay', () => {
  it('writes the visitor local date as year, month and day', () => {
    expect(localDay(new Date(2026, 11, 4, 23, 30))).toBe('2026-12-04')
    expect(localDay(new Date(2026, 0, 9, 0, 5))).toBe('2026-01-09')
  })
})

// Keeps the compiler honest that every step id is in the order list.
const ALL: StepId[] = ['start', 'meter', 'line', 'look', 'scratch', 'magnet', 'photos', 'result']
describe('the step list', () => {
  it('holds every step id once', () => {
    expect([...STEP_ORDER].sort()).toEqual([...ALL].sort())
  })
})
