// Does not cover: the canvas drawing, the frame loop or the screen conversion. Those are in ghost.test.ts.
// Every expected number is worked out by hand from item 13 of the brief, with R = 34.
import { describe, expect, it } from 'vitest'
import {
  BURST_COUNT,
  FLAKE_CAP,
  FLAKE_RATE,
  GHOST_R,
  WISP_CAP,
  WISP_CAP_PHONE,
  WISP_RATE,
  WISP_RATE_PHONE,
  burstWisps,
  eyeRadiusY,
  flakeAlpha,
  ghostBodyPath,
  ghostRisePosition,
  idleOffset,
  makeFlake,
  makeWisp,
  nextBlinkDelay,
  wispAlpha,
} from '../src/ui/ghostMath'
import { mulberry32 } from './helpers/seeded'

const close = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 4)

describe('the fixed numbers', () => {
  it('are the ones in the brief', () => {
    expect(GHOST_R).toBe(34)
    expect([WISP_RATE, WISP_RATE_PHONE]).toEqual([90, 45])
    expect([WISP_CAP, WISP_CAP_PHONE]).toEqual([400, 180])
    expect([FLAKE_RATE, FLAKE_CAP]).toEqual([30, 120])
    expect(BURST_COUNT).toBe(40)
  })
})

describe('ghostBodyPath', () => {
  const path = ghostBodyPath(34, 0)

  it('starts at the left of the head and draws a half circle of radius R over the top', () => {
    expect(path[0]).toEqual(['M', -34, 0])
    expect(path[1]).toEqual(['A', 0, 0, 34, Math.PI, 2 * Math.PI])
  })

  it('flares the sides to plus and minus 1.08R at y = 1.7R', () => {
    const [cmd, x, y] = path[2] as ['L', number, number]
    expect(cmd).toBe('L')
    close(x, 36.72)
    close(y, 57.8)
    const last = path[6] as ['Q', number, number, number, number]
    close(last[3], -36.72)
    close(last[4], 57.8)
    expect(path[7]).toEqual(['Z'])
  })

  it('hems the bottom with four scallops of the dip 0.22R + 0.08R * sin(t * 3.2 + i * 1.3)', () => {
    const scallops = path.slice(3, 7) as ['Q', number, number, number, number][]
    expect(scallops).toHaveLength(4)
    // 7.48 + 2.72 * sin(i * 1.3) for i = 0..3 at t = 0.
    const dips = [7.48, 10.10088, 8.88216, 5.60928]
    // Four equal steps of 0.54R = 18.36 from right to left.
    const ends = [18.36, 0, -18.36, -36.72]
    const mids = [27.54, 9.18, -9.18, -27.54]
    scallops.forEach((q, i) => {
      expect(q[0]).toBe('Q')
      close(q[1], mids[i] as number)
      close(q[2], 57.8 + (dips[i] as number))
      close(q[3], ends[i] as number)
      close(q[4], 57.8)
    })
  })

  it('moves the hem with time', () => {
    const later = ghostBodyPath(34, 0.5) as ['Q', number, number, number, number][]
    // i = 0 at t = 0.5: 7.48 + 2.72 * sin(1.6) = 7.48 + 2.71884.
    close((later[3] as ['Q', number, number, number, number])[2], 57.8 + 10.19884)
  })
})

describe('ghostRisePosition', () => {
  const meter: [number, number] = [1014, 740]

  it('starts under the emitter at scale 0.25 and alpha 0', () => {
    const p = ghostRisePosition(0, meter)
    close(p.x, 1014)
    close(p.y, 760.4)
    close(p.scale, 0.25)
    close(p.alpha, 0)
  })

  it('is seven eighths of the way after 900 ms, by easeOutCubic', () => {
    const p = ghostRisePosition(900, meter)
    close(p.x, 1005.25)
    close(p.y, 558.8)
    close(p.scale, 0.90625)
    close(p.alpha, 0.875)
  })

  it('ends at the emitter plus (-10, -210) at scale 1 and alpha 1, and stays there', () => {
    for (const ms of [1800, 1801, 60_000]) {
      const p = ghostRisePosition(ms, meter)
      close(p.x, 1004)
      close(p.y, 530)
      close(p.scale, 1)
      close(p.alpha, 1)
    }
  })

  it('rises from the curb stop the same way', () => {
    const p = ghostRisePosition(1800, [820, 770])
    close(p.x, 810)
    close(p.y, 560)
  })
})

describe('idleOffset', () => {
  it('is still at the start', () => {
    expect(idleOffset(0)).toEqual({ dx: 0, dy: 0, rotation: 0 })
  })

  it('bobs 7 units on a 3.6 s cycle', () => {
    close(idleOffset(900).dy, 7)
    close(idleOffset(1800).dy, 0)
    close(idleOffset(2700).dy, -7)
  })

  it('sways 5 units and turns 0.05 rad on a 5.2 s cycle', () => {
    close(idleOffset(1300).dx, 5)
    close(idleOffset(1300).rotation, 0.05)
    close(idleOffset(3900).dx, -5)
    close(idleOffset(3900).rotation, -0.05)
  })
})

describe('the eyes', () => {
  it('are 0.19R tall when open', () => {
    close(eyeRadiusY(null, 34), 6.46)
    close(eyeRadiusY(0, 34), 6.46)
    close(eyeRadiusY(161, 34), 6.46)
  })

  it('close to 0.02R over 70 ms and open again over 90 ms', () => {
    close(eyeRadiusY(35, 34), 3.57)
    close(eyeRadiusY(70, 34), 0.68)
    close(eyeRadiusY(115, 34), 3.57)
    close(eyeRadiusY(160, 34), 6.46)
  })

  it('blink again after 3800 to 6200 ms', () => {
    expect(nextBlinkDelay(() => 0)).toBe(3800)
    close(nextBlinkDelay(() => 0.5), 5000)
    expect(nextBlinkDelay(() => 0.999999)).toBeLessThan(6200)
    const random = mulberry32(11)
    for (let i = 0; i < 500; i += 1) {
      const delay = nextBlinkDelay(random)
      expect(delay).toBeGreaterThanOrEqual(3800)
      expect(delay).toBeLessThanOrEqual(6200)
    }
  })
})

describe('wisps', () => {
  it('fade in to 0.4 over the first fifth of their life, then out to 0', () => {
    close(wispAlpha(0, 2000), 0)
    close(wispAlpha(200, 2000), 0.2)
    close(wispAlpha(400, 2000), 0.4)
    close(wispAlpha(1200, 2000), 0.2)
    close(wispAlpha(2000, 2000), 0)
    close(wispAlpha(2500, 2000), 0)
  })

  it('are born with the speeds, life and radius of the brief', () => {
    const random = mulberry32(3)
    for (let i = 0; i < 500; i += 1) {
      const w = makeWisp(random, [100, 200], 5000)
      expect(w.x).toBe(100)
      expect(w.y).toBe(200)
      expect(w.bornAt).toBe(5000)
      expect(w.vy).toBeLessThanOrEqual(-10)
      expect(w.vy).toBeGreaterThanOrEqual(-24)
      expect(Math.abs(w.vx)).toBeLessThanOrEqual(6)
      expect(w.lifeMs).toBeGreaterThanOrEqual(1400)
      expect(w.lifeMs).toBeLessThanOrEqual(2600)
      expect(w.radius).toBeGreaterThanOrEqual(1.4)
      expect(w.radius).toBeLessThanOrEqual(3.2)
    }
  })

  it('take the ends of each range at the ends of the random draw', () => {
    const low = makeWisp(() => 0, [0, 0], 0)
    expect([low.vx, low.vy, low.lifeMs, low.radius]).toEqual([-6, -10, 1400, 1.4])
    const high = makeWisp(() => 1, [0, 0], 0)
    expect([high.vx, high.vy, high.lifeMs, high.radius]).toEqual([6, -24, 2600, 3.2])
  })

  it('burst 40 at once from the emitter', () => {
    const burst = burstWisps(mulberry32(5), [820, 770], 9000)
    expect(burst).toHaveLength(40)
    for (const w of burst) {
      expect([w.x, w.y, w.bornAt]).toEqual([820, 770, 9000])
      expect(w.vy).toBeLessThan(0)
      expect(w.lifeMs).toBeGreaterThanOrEqual(1400)
      expect(w.lifeMs).toBeLessThanOrEqual(2600)
    }
  })
})

describe('rust flakes', () => {
  it('fade from 0.7 to 0 over their life', () => {
    close(flakeAlpha(0, 2000), 0.7)
    close(flakeAlpha(1000, 2000), 0.35)
    close(flakeAlpha(2000, 2000), 0)
    close(flakeAlpha(2600, 2000), 0)
  })

  it('are born with the size, speeds and life of the brief', () => {
    const random = mulberry32(4)
    for (let i = 0; i < 500; i += 1) {
      const f = makeFlake(random, [640, 770], 100)
      expect([f.x, f.y, f.bornAt]).toEqual([640, 770, 100])
      expect(f.size).toBeGreaterThanOrEqual(1.5)
      expect(f.size).toBeLessThanOrEqual(3)
      expect(f.vy).toBeGreaterThanOrEqual(8)
      expect(f.vy).toBeLessThanOrEqual(18)
      expect(Math.abs(f.vx)).toBeLessThanOrEqual(3)
      expect(f.lifeMs).toBeGreaterThanOrEqual(1200)
      expect(f.lifeMs).toBeLessThanOrEqual(2200)
      expect(Math.abs(f.spin)).toBeLessThanOrEqual(1.2)
    }
  })

  it('take the ends of each range at the ends of the random draw', () => {
    const low = makeFlake(() => 0, [0, 0], 0)
    expect([low.vx, low.vy, low.lifeMs, low.size]).toEqual([-3, 8, 1200, 1.5])
    const high = makeFlake(() => 1, [0, 0], 0)
    expect([high.vx, high.vy, high.lifeMs, high.size]).toEqual([3, 18, 2200, 3])
  })
})
