// Feature: site-hero, Property 15: Camera plan ordering and reduced-motion collapse
// Does not cover: what GSAP does with the plan, or the look of each effect.
// The reference timeline is built here from the written times of item 12 of the brief.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { Class } from '../src/client/types'
import { buildCameraPlan } from '../src/ui/cameraPlan'
import { classArb } from './helpers/answerArb'

type Row = [id: string, start: number, duration: number, repeat: boolean]

const EFFECT: Record<Class, [duration: number, repeat: boolean]> = {
  lead: [1800, true],
  'galvanized-requiring-replacement': [1200, true],
  unknown: [2600, true],
  'non-lead': [0, false],
}

function reference(utility: Class, home: Class, reducedMotion: boolean): Row[] {
  if (reducedMotion) return [['crossfade', 0, 200, false]]
  const rows: Row[] = [
    ['column-leave', 0, 450, false],
    ['camera-move', 0, 1600, false],
    ['draw-utility', 900, 600, false],
    ['panel-enter', 1400, 700, false],
    ['draw-home', 1500, 600, false],
    ['focus', 2100, 0, false],
    ['effect-utility', 2100, ...EFFECT[utility]],
    ['effect-home', 2100, ...EFFECT[home]],
  ]
  if (utility === 'non-lead' && home === 'non-lead') rows.push(['pulse', 2100, 4800, true])
  return rows
}

describe('Feature: site-hero, Property 15: Camera plan ordering and reduced-motion collapse', () => {
  it('matches the written times for every pair of classes, in order, and collapses under reduced motion', () => {
    fc.assert(
      fc.property(classArb, classArb, fc.boolean(), (utility, home, reducedMotion) => {
        const plan = buildCameraPlan({ reducedMotion, utility, home })
        const rows = plan.steps.map((s): Row => [s.id, s.start, s.duration, s.repeat])
        expect(rows).toEqual(reference(utility, home, reducedMotion))

        for (let i = 1; i < plan.steps.length; i += 1) {
          expect((plan.steps[i] as { start: number }).start).toBeGreaterThanOrEqual((plan.steps[i - 1] as { start: number }).start)
        }
        for (const s of plan.steps) {
          expect(s.start).toBeGreaterThanOrEqual(0)
          expect(s.duration).toBeGreaterThanOrEqual(0)
        }
        if (reducedMotion) {
          expect(plan.steps).toHaveLength(1)
          expect(plan.steps.some((s) => s.repeat)).toBe(false)
          expect(plan.endAt).toBe(200)
        } else {
          expect(plan.endAt).toBe(2100)
          expect(plan.steps.filter((s) => !s.repeat).every((s) => s.start + s.duration <= 2100)).toBe(true)
        }
      }),
      { numRuns: 200 },
    )
  })
})
