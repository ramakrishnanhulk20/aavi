// Draws the steam ghost, its wisps and the rust flakes on a canvas laid over the scene. The numbers
// come from ghostMath.ts. Nothing here runs at import time, so the page can load it on demand.
import {
  FADE_OUT_MS,
  FLAKE_CAP,
  FLAKE_RATE,
  GHOST_R,
  RISE_MS,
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
  nextBlinkDelay,
  stepFlakes,
  stepWisps,
  wispAlpha,
} from './ghostMath'
import type { Flake, ParticleField, Wisp } from './ghostMath'

export interface ScreenMatrix {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

export interface GhostDeps {
  now: () => number
  requestFrame: (callback: () => void) => number
  cancelFrame: (id: number) => void
  random: () => number
  devicePixelRatio: number
  isHidden: () => boolean
  onVisibilityChange: (listener: () => void) => () => void
  observeResize: (element: Element, listener: () => void) => () => void
}

export interface GhostOptions {
  canvas: HTMLCanvasElement
  svg: SVGSVGElement
  ghost: { show: boolean; emitter: [number, number] }
  flakePaths: SVGPathElement[]
  phone: boolean
  reducedMotion: boolean
  deps?: Partial<GhostDeps>
}

export interface GhostHandle {
  stop(): void
  fadeOut(): Promise<void>
}

interface Pose {
  x: number
  y: number
  scale: number
  alpha: number
  rotation: number
}

interface Corner {
  left: number
  top: number
}

const FRAME_STEP_CAP_MS = 100
const FULL_TURN = Math.PI * 2

export function canvasPixelRatio(devicePixelRatio: number): number {
  return Math.min(Math.max(devicePixelRatio, 1), 2)
}

export function worldToScreen(m: ScreenMatrix, rect: Corner, x: number, y: number): [number, number] {
  return [m.a * x + m.c * y + m.e - rect.left, m.b * x + m.d * y + m.f - rect.top]
}

// Each browser handle is read only when it is needed, so a test that passes its own deps never touches window.
function resolveDeps(given: Partial<GhostDeps> = {}): GhostDeps {
  return {
    now: given.now ?? (() => performance.now()),
    requestFrame: given.requestFrame ?? ((callback) => window.requestAnimationFrame(callback)),
    cancelFrame: given.cancelFrame ?? ((id) => window.cancelAnimationFrame(id)),
    random: given.random ?? Math.random,
    devicePixelRatio: given.devicePixelRatio ?? window.devicePixelRatio,
    isHidden: given.isHidden ?? (() => document.visibilityState === 'hidden'),
    onVisibilityChange:
      given.onVisibilityChange ??
      ((listener) => {
        document.addEventListener('visibilitychange', listener)
        return () => document.removeEventListener('visibilitychange', listener)
      }),
    observeResize:
      given.observeResize ??
      ((element, listener) => {
        const observer = new ResizeObserver(() => listener())
        observer.observe(element)
        return () => observer.disconnect()
      }),
  }
}

function drawFlakes(ctx: CanvasRenderingContext2D, m: ScreenMatrix, rect: Corner, flakes: Flake[], now: number, fade: number) {
  if (flakes.length === 0) return
  ctx.fillStyle = '#FF9F43'
  for (const flake of flakes) {
    const [x, y] = worldToScreen(m, rect, flake.x, flake.y)
    const side = flake.size * m.a
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(flake.angle)
    ctx.globalAlpha = flakeAlpha(now - flake.bornAt, flake.lifeMs) * fade
    ctx.fillRect(-side / 2, -side / 2, side, side)
    ctx.restore()
  }
}

function drawWisps(ctx: CanvasRenderingContext2D, m: ScreenMatrix, rect: Corner, wisps: Wisp[], now: number, fade: number) {
  if (wisps.length === 0) return
  ctx.globalCompositeOperation = 'lighter'
  for (const wisp of wisps) {
    const [x, y] = worldToScreen(m, rect, wisp.x, wisp.y)
    ctx.fillStyle = `rgba(220,255,250,${wispAlpha(now - wisp.bornAt, wisp.lifeMs) * fade})`
    ctx.beginPath()
    ctx.arc(x, y, wisp.radius * m.a, 0, FULL_TURN)
    ctx.fill()
  }
  ctx.globalCompositeOperation = 'source-over'
}

function drawGhost(
  ctx: CanvasRenderingContext2D,
  m: ScreenMatrix,
  rect: Corner,
  pose: Pose,
  bodySeconds: number,
  sinceBlink: number | null,
  fade: number,
  ratio: number,
) {
  const [x, y] = worldToScreen(m, rect, pose.x, pose.y)
  const unit = m.a * pose.scale
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(pose.rotation)
  ctx.scale(unit, unit)
  ctx.globalAlpha = pose.alpha * fade

  ctx.beginPath()
  for (const step of ghostBodyPath(GHOST_R, bodySeconds)) {
    switch (step[0]) {
      case 'M':
        ctx.moveTo(step[1], step[2])
        break
      case 'A':
        ctx.arc(step[1], step[2], step[3], step[4], step[5])
        break
      case 'L':
        ctx.lineTo(step[1], step[2])
        break
      case 'Q':
        ctx.quadraticCurveTo(step[1], step[2], step[3], step[4])
        break
      case 'Z':
        ctx.closePath()
        break
    }
  }
  const body = ctx.createLinearGradient(0, -GHOST_R, 0, 1.7 * GHOST_R)
  body.addColorStop(0, 'rgba(236,255,252,0.62)')
  body.addColorStop(1, 'rgba(127,243,225,0)')
  ctx.fillStyle = body
  // shadowBlur is counted in canvas pixels and ignores the transform, so the pixel ratio is applied here.
  ctx.shadowBlur = 24 * unit * ratio
  ctx.shadowColor = 'rgba(127,243,225,0.55)'
  ctx.fill()

  ctx.shadowBlur = 0
  ctx.fillStyle = 'rgba(5,7,11,0.88)'
  const eyeHeight = eyeRadiusY(sinceBlink, GHOST_R)
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.ellipse(side * 0.34 * GHOST_R, -0.12 * GHOST_R, 0.11 * GHOST_R, eyeHeight, 0, 0, FULL_TURN)
    ctx.fill()
  }
  ctx.restore()
}

function inertHandle(): GhostHandle {
  return {
    stop() {},
    fadeOut: () => Promise.resolve(),
  }
}

export function startGhost(options: GhostOptions): GhostHandle {
  if (!options.ghost.show && options.flakePaths.length === 0) return inertHandle()
  const ctx = options.canvas.getContext('2d')
  if (ctx === null) return inertHandle()
  return run(options, ctx)
}

function run(options: GhostOptions, ctx: CanvasRenderingContext2D): GhostHandle {
  const { canvas, svg, ghost, flakePaths, phone, reducedMotion } = options
  const deps = resolveDeps(options.deps)
  const ratio = canvasPixelRatio(deps.devicePixelRatio)
  const emitter = ghost.emitter
  const t0 = deps.now()

  let wisps: ParticleField<Wisp> = { particles: [], carry: 0 }
  let flakes: ParticleField<Flake> = { particles: [], carry: 0 }
  let nextBlinkAt = t0
  let blinkStart: number | null = null
  let flakeTurn = 0
  let lastFrameAt = t0
  let pending: number | null = null
  let stopped = false
  let fadeStartedAt: number | null = null
  let fadeDone: Promise<void> | null = null
  let finishFade: () => void = () => {}
  let offVisibility: () => void = () => {}
  let offResize: () => void = () => {}

  if (ghost.show && !reducedMotion) {
    wisps = { particles: burstWisps(deps.random, emitter, t0), carry: 0 }
    nextBlinkAt = t0 + nextBlinkDelay(deps.random)
  }

  // Setting a canvas size clears it, so the next frame paints it again.
  function resize() {
    const rect = canvas.getBoundingClientRect()
    canvas.width = Math.round(rect.width * ratio)
    canvas.height = Math.round(rect.height * ratio)
  }

  function risenPose(elapsedMs: number): Pose {
    const base = ghostRisePosition(elapsedMs, emitter)
    if (elapsedMs < RISE_MS) return { ...base, rotation: 0 }
    const idle = idleOffset(elapsedMs - RISE_MS)
    return { ...base, x: base.x + idle.dx, y: base.y + idle.dy, rotation: idle.rotation }
  }

  function paint(now: number, fade: number, pose: Pose | null, bodySeconds: number, sinceBlink: number | null) {
    const m = svg.getScreenCTM()
    if (m === null) return
    // The canvas moves when the page scrolls, so its corner is read on every paint.
    const rect = canvas.getBoundingClientRect()
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    drawFlakes(ctx, m, rect, flakes.particles, now, fade)
    if (pose === null) return
    drawWisps(ctx, m, rect, wisps.particles, now, fade)
    drawGhost(ctx, m, rect, pose, bodySeconds, sinceBlink, fade, ratio)
  }

  function paintStill() {
    const pose: Pose | null = ghost.show ? { ...ghostRisePosition(RISE_MS, emitter), rotation: 0 } : null
    paint(deps.now(), 1, pose, 0, null)
  }

  function frame() {
    pending = null
    if (stopped) return
    const now = deps.now()
    const dtMs = Math.min(FRAME_STEP_CAP_MS, Math.max(0, now - lastFrameAt))
    lastFrameAt = now
    const fade = fadeStartedAt === null ? 1 : Math.max(0, 1 - (now - fadeStartedAt) / FADE_OUT_MS)
    if (fade <= 0) {
      stop()
      return
    }
    const emitting = fadeStartedAt === null

    const elapsed = now - t0
    const pose = ghost.show ? risenPose(elapsed) : null
    if (pose !== null) {
      wisps = stepWisps(wisps, {
        now,
        dtMs,
        ratePerSecond: emitting ? (phone ? WISP_RATE_PHONE : WISP_RATE) : 0,
        cap: phone ? WISP_CAP_PHONE : WISP_CAP,
        random: deps.random,
        spawn: (random) => [
          pose.x + (random() - 0.5) * 2 * 1.08 * GHOST_R * pose.scale,
          pose.y + 1.7 * GHOST_R * pose.scale,
        ],
      })
      if (now >= nextBlinkAt) {
        blinkStart = now
        nextBlinkAt = now + nextBlinkDelay(deps.random)
      }
    }
    if (flakePaths.length > 0) {
      // One step for the whole field: stepping once per pipe would move every flake once per pipe.
      flakes = stepFlakes(flakes, {
        now,
        dtMs,
        ratePerSecond: emitting ? FLAKE_RATE * flakePaths.length : 0,
        cap: FLAKE_CAP,
        random: deps.random,
        spawn: (random) => {
          const path = flakePaths[flakeTurn % flakePaths.length]
          flakeTurn += 1
          const point = path.getPointAtLength(random() * path.getTotalLength())
          return [point.x, point.y]
        },
      })
    }

    paint(now, fade, pose, elapsed / 1000, blinkStart === null ? null : now - blinkStart)
    schedule()
  }

  function schedule() {
    if (stopped || pending !== null || deps.isHidden()) return
    pending = deps.requestFrame(frame)
  }

  function stop() {
    if (stopped) return
    stopped = true
    if (pending !== null) {
      deps.cancelFrame(pending)
      pending = null
    }
    offVisibility()
    offResize()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    finishFade()
  }

  function fadeOut(): Promise<void> {
    if (stopped) return Promise.resolve()
    if (reducedMotion) {
      stop()
      return Promise.resolve()
    }
    if (fadeDone === null) {
      fadeStartedAt = deps.now()
      fadeDone = new Promise<void>((resolve) => {
        finishFade = resolve
      })
      schedule()
    }
    return fadeDone
  }

  resize()
  if (reducedMotion) {
    paintStill()
    offResize = deps.observeResize(canvas, () => {
      if (stopped) return
      resize()
      paintStill()
    })
  } else {
    offResize = deps.observeResize(canvas, () => {
      if (!stopped) resize()
    })
    offVisibility = deps.onVisibilityChange(schedule)
    schedule()
  }

  return { stop, fadeOut }
}
