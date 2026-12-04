// Covers the meter check's rules for any order of answers: every path ends at the result in seven moves
// or fewer with a finding, the rail always has one current step, report lines always hold the nine
// labels in order, and the size helpers never leave their box. It does not cover the page or the PDF.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { STEP_COPY } from '../src/site/meter/meterCopy'
import {
  STEP_ORDER,
  downscaleSize,
  finding,
  nextStep,
  previousStep,
  railStates,
  reportLines,
  scaleToFit,
  type Answers,
  type Finding,
  type StepId,
} from '../src/site/meter/meterModel'

type QuestionStep = 'meter' | 'line' | 'look' | 'scratch' | 'magnet'
const QUESTIONS: readonly QuestionStep[] = ['meter', 'line', 'look', 'scratch', 'magnet']
const FINDINGS: readonly Finding[] = ['lead', 'galvanized', 'copper', 'plastic', 'unclear', 'cant-tell', 'not-reached']

function isQuestion(step: StepId): step is QuestionStep {
  return (QUESTIONS as readonly StepId[]).includes(step)
}

// Each pick is an index into the step's own options, so any list of picks is a real visitor.
const picksArb = fc.array(fc.nat({ max: 3 }), { minLength: 8, maxLength: 8 })

function walk(picks: readonly number[]): { moves: number; answers: Answers; visited: StepId[] } {
  let step: StepId = 'start'
  const answers: Record<string, string> = {}
  const visited: StepId[] = ['start']
  let moves = 0
  while (step !== 'result' && moves < 20) {
    if (isQuestion(step)) {
      const options = STEP_COPY[step].options
      const pick = options[(picks[moves] ?? 0) % options.length]
      if (pick === undefined) throw new Error('step without options')
      answers[step] = pick.value
    }
    step = nextStep(step, answers as Answers)
    visited.push(step)
    moves += 1
  }
  return { moves, answers: answers as Answers, visited }
}

describe('any order of answers', () => {
  it('reaches the result in at most seven moves with a finding', () => {
    fc.assert(
      fc.property(picksArb, (picks) => {
        const { moves, answers, visited } = walk(picks)
        expect(visited[visited.length - 1]).toBe('result')
        expect(moves).toBeLessThanOrEqual(7)
        expect(finding(answers)).not.toBeNull()
      }),
      { numRuns: 500 },
    )
  })

  it('always passes through the photos on the way to the result', () => {
    fc.assert(
      fc.property(picksArb, (picks) => {
        const { visited } = walk(picks)
        expect(visited[visited.length - 2]).toBe('photos')
      }),
      { numRuns: 300 },
    )
  })

  it('marks one current step and no step both before and after it', () => {
    fc.assert(
      fc.property(picksArb, fc.integer({ min: 0, max: 7 }), (picks, upTo) => {
        const { answers, visited } = walk(picks)
        const step = visited[Math.min(upTo, visited.length - 1)] ?? 'start'
        const states = railStates(step, answers)
        const current = STEP_ORDER.filter((s) => states[s] === 'current')
        expect(current).toEqual([step])
        const at = STEP_ORDER.indexOf(step)
        STEP_ORDER.forEach((s, index) => {
          if (index < at) expect(['done', 'skipped']).toContain(states[s])
          if (index > at) expect(states[s]).toBe('future')
        })
      }),
      { numRuns: 400 },
    )
  })

  it('marks as done exactly the steps the path visited', () => {
    fc.assert(
      fc.property(picksArb, (picks) => {
        const { answers, visited } = walk(picks)
        const states = railStates('result', answers)
        for (const step of STEP_ORDER) {
          if (step === 'result') continue
          expect(states[step] === 'done', step).toBe(visited.includes(step))
        }
      }),
      { numRuns: 300 },
    )
  })
})

describe('going back', () => {
  it('lands on the step the path came from, and walking forward again returns to the same step', () => {
    fc.assert(
      fc.property(picksArb, (picks) => {
        const { answers, visited } = walk(picks)
        for (let index = 1; index < visited.length; index += 1) {
          const step = visited[index] as StepId
          const before = previousStep(step, answers)
          expect(before).toBe(visited[index - 1])
          expect(nextStep(before as StepId, answers)).toBe(step)
        }
      }),
      { numRuns: 300 },
    )
  })
})

describe('reportLines for any input', () => {
  const answersArb = fc.record(
    {
      meter: fc.constantFrom('found', 'not-found' as const),
      line: fc.constantFrom('found', 'not-found' as const),
      look: fc.constantFrom('plastic', 'copper', 'grey', 'cant-tell' as const),
      scratch: fc.constantFrom('soft', 'hard', 'copper' as const),
      magnet: fc.constantFrom('sticks', 'no-stick' as const),
    },
    { requiredKeys: [] },
  )
  const handoffArb = fc.option(
    fc.record({
      matchedAddress: fc.string({ minLength: 1 }),
      sourceKey: fc.string({ minLength: 1 }),
      utility: fc.string({ minLength: 1 }),
      recordClass: fc.constantFrom('lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead' as const),
      recordWords: fc.string({ minLength: 1 }),
      recordDate: fc.string({ minLength: 1 }),
      sourceUrl: fc.string({ minLength: 1 }),
      lookedUpAt: fc.string({ minLength: 1 }),
    }),
    { nil: null },
  )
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

  it('holds the nine labels in order, each with a value', () => {
    fc.assert(
      fc.property(
        answersArb,
        handoffArb,
        fc.constantFrom(...FINDINGS),
        fc.option(fc.string(), { nil: null }),
        fc.option(fc.string(), { nil: null }),
        (answers, handoff, found, address, utility) => {
          const lines = reportLines({
            date: '2026-12-04',
            address,
            utility,
            handoff,
            answers,
            finding: found,
            sendTo: { url: null, phone: null },
          })
          expect(lines.map((line) => line.label)).toEqual(LABELS)
          for (const line of lines) expect(typeof line.value).toBe('string')
          expect(lines[3]?.value.split('\n')).toHaveLength(2)
        },
      ),
      { numRuns: 400 },
    )
  })
})

describe('the size helpers for any size', () => {
  const sizeArb = fc.integer({ min: 1, max: 20000 })

  it('downscaleSize never exceeds the limit and never grows a photo', () => {
    fc.assert(
      fc.property(sizeArb, sizeArb, (width, height) => {
        const out = downscaleSize(width, height, 1600)
        expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(1600)
        expect(out.width).toBeLessThanOrEqual(width)
        expect(out.height).toBeLessThanOrEqual(height)
        expect(out.width).toBeGreaterThanOrEqual(1)
        expect(out.height).toBeGreaterThanOrEqual(1)
      }),
      { numRuns: 400 },
    )
  })

  it('scaleToFit stays inside the box', () => {
    fc.assert(
      fc.property(sizeArb, sizeArb, fc.integer({ min: 20, max: 400 }), (width, height, box) => {
        const out = scaleToFit(width, height, box, box)
        expect(out.width).toBeLessThanOrEqual(box + 1e-9)
        expect(out.height).toBeLessThanOrEqual(box + 1e-9)
        expect(Math.max(out.width, out.height)).toBeCloseTo(box, 6)
      }),
      { numRuns: 400 },
    )
  })
})
