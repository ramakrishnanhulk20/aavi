// Feature: site-hero, Property 13: Wisp and flake population caps
// Does not cover: what a particle looks like, or the real frame clock of a browser.
// The reference keeps its own emission carry and counts with plain arithmetic. It reads only the birth
// time and the life the module gave each particle, and never calls the module's step to predict it.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  FLAKE_CAP,
  WISP_CAP,
  WISP_CAP_PHONE,
  stepFlakes,
  stepWisps,
  type Flake,
  type ParticleField,
  type Wisp,
} from '../src/ui/ghostMath'
import { mulberry32 } from './helpers/seeded'

interface Frame {
  dtMs: number
  ratePerSecond: number
}

const frames = fc.array(
  fc.record({
    dtMs: fc.oneof(fc.integer({ min: 0, max: 50 }), fc.integer({ min: 0, max: 4000 })),
    ratePerSecond: fc.oneof(fc.constantFrom(0, 30, 45, 90), fc.integer({ min: 0, max: 20_000 })),
  }),
  { minLength: 1, maxLength: 40 },
)

const startingWisps = fc.array(
  fc.record({
    x: fc.constant(0),
    y: fc.constant(0),
    vx: fc.constant(0),
    vy: fc.constant(-12),
    bornAt: fc.integer({ min: -3000, max: 0 }),
    lifeMs: fc.integer({ min: 1400, max: 2600 }),
    radius: fc.constant(2),
  }),
  { maxLength: 700 },
)

const startingFlakes = fc.array(
  fc.record({
    x: fc.constant(0),
    y: fc.constant(0),
    vx: fc.constant(0),
    vy: fc.constant(10),
    bornAt: fc.integer({ min: -3000, max: 0 }),
    lifeMs: fc.integer({ min: 1200, max: 2200 }),
    size: fc.constant(2),
    spin: fc.constant(0),
    angle: fc.constant(0),
  }),
  { maxLength: 300 },
)

type Particle = { bornAt: number; lifeMs: number }

function run<P extends Particle>(
  start: P[],
  sequence: Frame[],
  cap: number,
  step: (field: ParticleField<P>, frame: { now: number; dtMs: number; ratePerSecond: number; cap: number }) => ParticleField<P>,
) {
  let field: ParticleField<P> = { particles: start.map((p) => ({ ...p })), carry: 0 }
  let now = 0
  let carry = 0
  for (const frame of sequence) {
    now += frame.dtMs
    const before = field.particles
    const lives = new Map(before.map((p) => [p, { bornAt: p.bornAt, lifeMs: p.lifeMs }] as const))

    // The reference, in plain arithmetic.
    const alive = before.filter((p) => now - p.bornAt < p.lifeMs).length
    const kept = Math.min(alive, cap)
    carry += (frame.ratePerSecond * frame.dtMs) / 1000
    const due = Math.floor(carry)
    carry -= due
    const expected = Math.min(cap, kept + due)

    field = step(field, { now, dtMs: frame.dtMs, ratePerSecond: frame.ratePerSecond, cap })

    expect(field.particles.length).toBe(expected)
    expect(field.particles.length).toBeLessThanOrEqual(cap)
    for (const p of field.particles) expect(now - p.bornAt).toBeLessThan(p.lifeMs)
    for (const p of before) {
      const was = lives.get(p) as Particle
      if (now - was.bornAt >= was.lifeMs) expect(field.particles.includes(p)).toBe(false)
      // A particle's birth and life are never rewritten to keep it on screen.
      expect({ bornAt: p.bornAt, lifeMs: p.lifeMs }).toEqual(was)
    }
  }
}

describe('Feature: site-hero, Property 13: Wisp and flake population caps', () => {
  it('never holds more than 400 wisps, or 180 on a phone, and drops each wisp at the end of its life', () => {
    fc.assert(
      fc.property(startingWisps, frames, fc.boolean(), fc.integer(), (start, sequence, phone, seed) => {
        const random = mulberry32(seed)
        const cap = phone ? WISP_CAP_PHONE : WISP_CAP
        run<Wisp>(start, sequence, cap, (field, frame) => stepWisps(field, { ...frame, random, spawn: () => [0, 0] }))
      }),
      { numRuns: 150 },
    )
  })

  it('never holds more than 120 flakes and drops each flake at the end of its life', () => {
    fc.assert(
      fc.property(startingFlakes, frames, fc.integer(), (start, sequence, seed) => {
        const random = mulberry32(seed)
        run<Flake>(start, sequence, FLAKE_CAP, (field, frame) => stepFlakes(field, { ...frame, random, spawn: () => [0, 0] }))
      }),
      { numRuns: 150 },
    )
  })

  it('moves a living wisp by its speed and leaves its life alone', () => {
    const wisp: Wisp = { x: 10, y: 100, vx: 4, vy: -20, bornAt: 0, lifeMs: 2000, radius: 2 }
    const next = stepWisps({ particles: [wisp], carry: 0 }, { now: 500, dtMs: 500, ratePerSecond: 0, cap: 400, random: () => 0, spawn: () => [0, 0] })
    expect(next.particles).toHaveLength(1)
    expect(next.particles[0]?.x).toBeCloseTo(12, 6)
    expect(next.particles[0]?.y).toBeCloseTo(90, 6)
    expect(next.particles[0]?.lifeMs).toBe(2000)
  })

  it('emits at the stated rate: 90 a second is 9 in 100 ms', () => {
    const next = stepWisps({ particles: [], carry: 0 }, { now: 100, dtMs: 100, ratePerSecond: 90, cap: 400, random: mulberry32(1), spawn: () => [7, 8] })
    expect(next.particles).toHaveLength(9)
    expect(next.particles.every((p) => p.x === 7 && p.y === 8 && p.bornAt === 100)).toBe(true)
  })
})
