// The numbers behind the ghost, its steam and the rust flakes. No canvas and no DOM: ghost.ts draws
// what these functions return. Lengths are scene world units, times are milliseconds.

export const GHOST_R = 34
export const RISE_MS = 1800
export const FADE_OUT_MS = 400
export const BURST_COUNT = 40
export const WISP_RATE = 90
export const WISP_RATE_PHONE = 45
export const WISP_CAP = 400
export const WISP_CAP_PHONE = 180
export const FLAKE_RATE = 30
export const FLAKE_CAP = 120

export type Random = () => number
export type Point = [number, number]

export interface Wisp {
  x: number
  y: number
  vx: number
  vy: number
  bornAt: number
  lifeMs: number
  radius: number
}

export interface Flake {
  x: number
  y: number
  vx: number
  vy: number
  bornAt: number
  lifeMs: number
  size: number
  spin: number
  angle: number
}

export type PathStep =
  | ['M', number, number]
  | ['A', number, number, number, number, number]
  | ['L', number, number]
  | ['Q', number, number, number, number]
  | ['Z']

// Exact at both ends, so a draw of 0 or 1 gives the stated limit and not a rounding neighbour.
function between(min: number, max: number, r: number): number {
  return min * (1 - r) + max * r
}

export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t))
  return 1 - (1 - clamped) ** 3
}

export function hemDip(r: number, tSeconds: number, i: number): number {
  return 0.22 * r + 0.08 * r * Math.sin(tSeconds * 3.2 + i * 1.3)
}

// The body around the head centre: a half circle, sides that flare, and a hem of four scallops.
export function ghostBodyPath(r: number, tSeconds = 0): PathStep[] {
  const hemY = 1.7 * r
  const half = 1.08 * r
  const step = (2 * half) / 4
  const path: PathStep[] = [
    ['M', -r, 0],
    ['A', 0, 0, r, Math.PI, 2 * Math.PI],
    ['L', half, hemY],
  ]
  for (let i = 0; i < 4; i += 1) {
    const from = half - step * i
    path.push(['Q', from - step / 2, hemY + hemDip(r, tSeconds, i), from - step, hemY])
  }
  path.push(['Z'])
  return path
}

export interface GhostPose {
  x: number
  y: number
  scale: number
  alpha: number
}

// From just under the emitter, small and unseen, to above it at full size, over 1800 ms.
export function ghostRisePosition(elapsedMs: number, emitter: Point): GhostPose {
  const e = easeOutCubic(elapsedMs / RISE_MS)
  const startY = emitter[1] + 0.6 * GHOST_R
  return {
    x: emitter[0] - 10 * e,
    y: startY + (emitter[1] - 210 - startY) * e,
    scale: 0.25 + 0.75 * e,
    alpha: e,
  }
}

export function idleOffset(sinceRiseMs: number): { dx: number; dy: number; rotation: number } {
  const sway = Math.sin((2 * Math.PI * sinceRiseMs) / 5200)
  return {
    dx: 5 * sway,
    dy: 7 * Math.sin((2 * Math.PI * sinceRiseMs) / 3600),
    rotation: 0.05 * sway,
  }
}

const BLINK_CLOSE_MS = 70
const BLINK_OPEN_MS = 90

// The eye's vertical radius: 0.19R open, down to 0.02R in 70 ms, back in 90 ms.
export function eyeRadiusY(sinceBlinkMs: number | null, r: number): number {
  const open = 0.19 * r
  const shut = 0.02 * r
  if (sinceBlinkMs === null || sinceBlinkMs < 0 || sinceBlinkMs >= BLINK_CLOSE_MS + BLINK_OPEN_MS) return open
  if (sinceBlinkMs <= BLINK_CLOSE_MS) return between(open, shut, sinceBlinkMs / BLINK_CLOSE_MS)
  return between(shut, open, (sinceBlinkMs - BLINK_CLOSE_MS) / BLINK_OPEN_MS)
}

export function nextBlinkDelay(random: Random): number {
  return between(3800, 6200, random())
}

export function wispAlpha(ageMs: number, lifeMs: number): number {
  const t = ageMs / lifeMs
  if (t <= 0 || t >= 1) return 0
  return t < 0.2 ? 0.4 * (t / 0.2) : 0.4 * (1 - (t - 0.2) / 0.8)
}

export function flakeAlpha(ageMs: number, lifeMs: number): number {
  const t = ageMs / lifeMs
  if (t >= 1) return 0
  return 0.7 * (1 - Math.max(0, t))
}

export function makeWisp(random: Random, at: Point, now: number): Wisp {
  return {
    x: at[0],
    y: at[1],
    vx: between(-6, 6, random()),
    vy: between(-10, -24, random()),
    bornAt: now,
    lifeMs: between(1400, 2600, random()),
    radius: between(1.4, 3.2, random()),
  }
}

// The first puff of steam. It leaves the emitter faster and wider than the steady wisps do.
export function burstWisps(random: Random, emitter: Point, now: number): Wisp[] {
  const burst: Wisp[] = []
  for (let i = 0; i < BURST_COUNT; i += 1) {
    const wisp = makeWisp(random, emitter, now)
    wisp.vx *= 3
    wisp.vy *= 2.2
    burst.push(wisp)
  }
  return burst
}

export function makeFlake(random: Random, at: Point, now: number): Flake {
  return {
    x: at[0],
    y: at[1],
    vx: between(-3, 3, random()),
    vy: between(8, 18, random()),
    bornAt: now,
    lifeMs: between(1200, 2200, random()),
    size: between(1.5, 3, random()),
    spin: between(-1.2, 1.2, random()),
    angle: between(0, Math.PI, random()),
  }
}

export interface ParticleField<P> {
  particles: P[]
  // The part of a particle still owed from earlier frames, so a rate holds across short frames.
  carry: number
}

export interface FieldFrame {
  now: number
  dtMs: number
  ratePerSecond: number
  cap: number
  random: Random
  spawn: (random: Random) => Point
}

interface Moving {
  x: number
  y: number
  vx: number
  vy: number
  bornAt: number
  lifeMs: number
}

// One frame: drop what has lived its life, keep at most the cap, move the rest, then emit what is due.
function stepField<P extends Moving>(
  field: ParticleField<P>,
  frame: FieldFrame,
  make: (random: Random, at: Point, now: number) => P,
  turn: (particle: P, seconds: number) => void,
): ParticleField<P> {
  const alive = field.particles.filter((p) => frame.now - p.bornAt < p.lifeMs)
  const kept = alive.length > frame.cap ? alive.slice(alive.length - frame.cap) : alive
  const seconds = frame.dtMs / 1000
  for (const p of kept) {
    p.x += p.vx * seconds
    p.y += p.vy * seconds
    turn(p, seconds)
  }
  let carry = field.carry + (frame.ratePerSecond * frame.dtMs) / 1000
  const due = Math.floor(carry)
  carry -= due
  const born = Math.min(due, frame.cap - kept.length)
  for (let i = 0; i < born; i += 1) kept.push(make(frame.random, frame.spawn(frame.random), frame.now))
  return { particles: kept, carry }
}

export function stepWisps(field: ParticleField<Wisp>, frame: FieldFrame): ParticleField<Wisp> {
  return stepField(field, frame, makeWisp, () => undefined)
}

export function stepFlakes(field: ParticleField<Flake>, frame: FieldFrame): ParticleField<Flake> {
  return stepField(field, frame, makeFlake, (flake, seconds) => {
    flake.angle += flake.spin * seconds
  })
}
