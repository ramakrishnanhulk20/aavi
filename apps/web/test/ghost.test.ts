// Does not cover: real canvas pixels, a real ResizeObserver or requestAnimationFrame, or how the ghost looks.
// It checks the calls drawn onto a recording stand-in for the canvas, with a fake clock and a seeded random.
import { describe, expect, it } from 'vitest'
import type { AnswerBody } from '../src/client/types'
import { buildAnswerView } from '../src/ui/answerModel'
import { canvasPixelRatio, startGhost, worldToScreen } from '../src/ui/ghost'
import type { GhostDeps, GhostOptions, ScreenMatrix } from '../src/ui/ghost'
import { mulberry32 } from './helpers/seeded'
import { readLiveByName } from './helpers/liveFixtures'

const MATRIX: ScreenMatrix = { a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 }
const RECT = { left: 4, top: 6, width: 800, height: 600 }
const view = buildAnswerView(readLiveByName('lead-detroit-store').body as AnswerBody)
const GHOST = view.ghost

interface Recorded {
  name: string
  args: unknown[]
  composite: unknown
  fillStyle: unknown
}

function recordingContext() {
  const calls: Recorded[] = []
  const props: Record<string, unknown> = { globalCompositeOperation: 'source-over', globalAlpha: 1, shadowBlur: 0, fillStyle: '#000' }
  const record = (name: string, args: unknown[]) => {
    calls.push({ name, args, composite: props.globalCompositeOperation, fillStyle: props.fillStyle })
  }
  const gradient = { addColorStop: (...args: unknown[]) => record('addColorStop', args) }
  const context = new Proxy({} as Record<string, unknown>, {
    get: (_target, key) => {
      if (typeof key === 'symbol') return undefined
      if (key in props) return props[key]
      return (...args: unknown[]) => {
        record(key, args)
        return key === 'createLinearGradient' ? gradient : undefined
      }
    },
    set: (_target, key, value) => {
      props[key as string] = value
      record(`set ${String(key)}`, [value])
      return true
    },
  })
  return { context, calls, reset: () => calls.splice(0, calls.length) }
}

function stubCanvas() {
  const log = recordingContext()
  const box = { ...RECT }
  const canvas = {
    width: 0,
    height: 0,
    getBoundingClientRect: () => ({ ...box }),
    getContext: (kind: string) => (kind === '2d' ? log.context : null),
  }
  return { canvas: canvas as unknown as HTMLCanvasElement, raw: canvas, box, log }
}

function stubSvg(matrix: ScreenMatrix | null = MATRIX) {
  return { getScreenCTM: () => matrix } as unknown as SVGSVGElement
}

function stubPath(total = 100) {
  const asked: number[] = []
  const path = {
    getTotalLength: () => total,
    getPointAtLength: (length: number) => {
      asked.push(length)
      return { x: length, y: 3 }
    },
  }
  return { path: path as unknown as SVGPathElement, asked }
}

function fakeDeps(overrides: Partial<GhostDeps> = {}) {
  const clock = { t: 0 }
  const queue = new Map<number, () => void>()
  const state = { requests: 0, cancelled: [] as number[], hidden: false, resizeObserved: 0, resizeOffs: 0, visibilityObserved: 0, visibilityOffs: 0 }
  const visibility = new Set<() => void>()
  const resize = new Set<() => void>()
  let nextId = 1
  const deps: GhostDeps = {
    now: () => clock.t,
    requestFrame: (callback) => {
      const id = nextId
      nextId += 1
      queue.set(id, callback)
      state.requests += 1
      return id
    },
    cancelFrame: (id) => {
      state.cancelled.push(id)
      queue.delete(id)
    },
    random: mulberry32(7),
    devicePixelRatio: 2,
    isHidden: () => state.hidden,
    onVisibilityChange: (listener) => {
      visibility.add(listener)
      state.visibilityObserved += 1
      return () => {
        visibility.delete(listener)
        state.visibilityOffs += 1
      }
    },
    observeResize: (_element, listener) => {
      resize.add(listener)
      state.resizeObserved += 1
      return () => {
        resize.delete(listener)
        state.resizeOffs += 1
      }
    },
    ...overrides,
  }
  return {
    deps,
    clock,
    queue,
    state,
    frameAt(time: number) {
      const first = queue.entries().next()
      if (first.done) throw new Error('no frame was requested')
      queue.delete(first.value[0])
      clock.t = time
      first.value[1]()
    },
    fireVisibility() {
      for (const listener of [...visibility]) listener()
    },
    fireResize() {
      for (const listener of [...resize]) listener()
    },
  }
}

function begin(extra: Partial<GhostOptions> = {}, depsOverrides: Partial<GhostDeps> = {}) {
  const env = fakeDeps(depsOverrides)
  const surface = stubCanvas()
  const handle = startGhost({
    canvas: surface.canvas,
    svg: stubSvg(),
    ghost: GHOST,
    flakePaths: [],
    phone: false,
    reducedMotion: false,
    deps: env.deps,
    ...extra,
  })
  return { env, surface, handle, log: surface.log }
}

const named = (calls: Recorded[], name: string) => calls.filter((c) => c.name === name)
function expectArgs(call: Recorded, expected: number[]) {
  expect(call.args).toHaveLength(expected.length)
  expected.forEach((value, i) => expect(call.args[i]).toBeCloseTo(value, 6))
}
const steam = (calls: Recorded[]) => calls.filter((c) => c.name === 'arc' && c.composite === 'lighter')

describe('worldToScreen and canvasPixelRatio', () => {
  it('maps a world point with the scene matrix and takes off the canvas corner', () => {
    expect(worldToScreen(MATRIX, RECT, 100, 50)).toEqual([206, 114])
  })

  it('uses the skew terms b and c', () => {
    expect(worldToScreen({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 }, { left: 0, top: 0 }, 10, 20)).toEqual([75, 106])
  })

  it('caps the ratio at 2 and lifts anything under 1 to 1', () => {
    expect(canvasPixelRatio(3)).toBe(2)
    expect(canvasPixelRatio(0.5)).toBe(1)
    expect(canvasPixelRatio(1.5)).toBe(1.5)
    expect(canvasPixelRatio(2)).toBe(2)
    expect(canvasPixelRatio(1)).toBe(1)
  })
})

describe('the canvas size', () => {
  it('uses the capped ratio on start and on every resize', () => {
    const { env, surface } = begin({}, { devicePixelRatio: 3 })
    expect([surface.raw.width, surface.raw.height]).toEqual([1600, 1200])
    surface.box.width = 400
    surface.box.height = 300
    env.fireResize()
    expect([surface.raw.width, surface.raw.height]).toEqual([800, 600])
  })

  it('keeps a ratio of 1 for a low density screen', () => {
    const { surface } = begin({}, { devicePixelRatio: 0.5 })
    expect([surface.raw.width, surface.raw.height]).toEqual([800, 600])
  })

  it('rounds a fractional box to whole pixels', () => {
    const env = fakeDeps({ devicePixelRatio: 1.5 })
    const surface = stubCanvas()
    surface.box.width = 333.3
    surface.box.height = 100.5
    startGhost({ canvas: surface.canvas, svg: stubSvg(), ghost: GHOST, flakePaths: [], phone: false, reducedMotion: false, deps: env.deps })
    expect([surface.raw.width, surface.raw.height]).toEqual([500, 151])
  })
})

describe('when there is nothing to draw', () => {
  it('requests no frame, watches nothing, and gives a handle that does nothing', async () => {
    const { env, surface, handle } = begin({ ghost: { show: false, emitter: [820, 770] } })
    expect(env.state.requests).toBe(0)
    expect(env.state.resizeObserved).toBe(0)
    expect(env.state.visibilityObserved).toBe(0)
    expect(surface.log.calls).toHaveLength(0)
    handle.stop()
    await expect(handle.fadeOut()).resolves.toBeUndefined()
    expect(env.state.requests).toBe(0)
  })
})

describe('the frame loop', () => {
  it('stops asking for frames while the tab is hidden and asks again when it shows', () => {
    const { env } = begin()
    expect(env.state.requests).toBe(1)
    env.frameAt(16)
    expect(env.state.requests).toBe(2)
    env.state.hidden = true
    env.frameAt(32)
    expect(env.state.requests).toBe(2)
    expect(env.queue.size).toBe(0)
    env.fireVisibility()
    expect(env.state.requests).toBe(2)
    env.state.hidden = false
    env.fireVisibility()
    expect(env.state.requests).toBe(3)
    env.fireVisibility()
    expect(env.state.requests).toBe(3)
    env.frameAt(48)
    expect(env.state.requests).toBe(4)
  })

  it('skips drawing for a frame when the scene has no screen matrix', () => {
    const { env, log } = begin({ svg: stubSvg(null) })
    env.frameAt(16)
    expect(log.calls).toHaveLength(0)
    expect(env.state.requests).toBe(2)
  })

  it('stops by cancelling the frame, removing both listeners and clearing, and is safe twice', () => {
    const { env, log, handle } = begin()
    handle.stop()
    expect(env.state.cancelled).toEqual([1])
    expect(env.queue.size).toBe(0)
    expect([env.state.visibilityOffs, env.state.resizeOffs]).toEqual([1, 1])
    const clears = named(log.calls, 'clearRect')
    expect(clears).toHaveLength(1)
    expect(clears[0].args).toEqual([0, 0, 1600, 1200])
    handle.stop()
    expect(env.state.cancelled).toEqual([1])
    expect([env.state.visibilityOffs, env.state.resizeOffs]).toEqual([1, 1])
    expect(named(log.calls, 'clearRect')).toHaveLength(1)
  })
})

describe('the ghost', () => {
  it('is built for the Detroit store with the meter as its emitter', () => {
    expect(GHOST).toEqual({ show: true, emitter: [1014, 740] })
  })

  it('holds 40 wisps from the burst on the first frame, all at the emitter', () => {
    const { env, log } = begin()
    env.frameAt(0)
    const wisps = steam(log.calls)
    expect(wisps).toHaveLength(40)
    for (const wisp of wisps) {
      expect(wisp.args[0]).toBeCloseTo(2034, 6)
      expect(wisp.args[1]).toBeCloseTo(1494, 6)
      expect(wisp.args[2] as number).toBeGreaterThanOrEqual(1.4 * 2)
      expect(wisp.args[2] as number).toBeLessThanOrEqual(3.2 * 2)
    }
    const composites = named(log.calls, 'set globalCompositeOperation').map((c) => c.args[0])
    expect(composites).toEqual(['lighter', 'source-over'])
    expect(named(log.calls, 'set fillStyle').some((c) => c.args[0] === 'rgba(220,255,250,0)')).toBe(true)
  })

  it('translates to the emitter plus 0.6 R on the first frame, small and unseen', () => {
    const { env, log } = begin()
    env.frameAt(0)
    const [x, y] = worldToScreen(MATRIX, RECT, GHOST.emitter[0], GHOST.emitter[1] + 0.6 * 34)
    const moves = named(log.calls, 'translate')
    expect(moves).toHaveLength(1)
    expect(moves[0].args[0]).toBeCloseTo(x, 6)
    expect(moves[0].args[1]).toBeCloseTo(y, 6)
    expect(moves[0].args[0]).toBeCloseTo(2034, 6)
    expect(moves[0].args[1]).toBeCloseTo(1534.8, 6)
    expectArgs(named(log.calls, 'scale')[0], [0.5, 0.5])
    // 24 world units at scale 0.25 and CTM.a 2 is 12 CSS pixels, which is 24 canvas pixels at ratio 2.
    expect(named(log.calls, 'set shadowBlur').map((c) => c.args[0])).toEqual([24, 0])
    expect(named(log.calls, 'set shadowColor')[0].args[0]).toBe('rgba(127,243,225,0.55)')
    const ghostAlpha = named(log.calls, 'set globalAlpha')
    expect(ghostAlpha[ghostAlpha.length - 1].args[0]).toBe(0)
  })

  it('fills the body with the gradient and draws two eyes with no mouth', () => {
    const { env, log } = begin()
    env.frameAt(0)
    const gradient = named(log.calls, 'createLinearGradient')
    expect(gradient).toHaveLength(1)
    expect(gradient[0].args[0]).toBe(0)
    expect(gradient[0].args[1]).toBe(-34)
    expect(gradient[0].args[2]).toBe(0)
    expect(gradient[0].args[3]).toBeCloseTo(57.8, 6)
    expect(named(log.calls, 'addColorStop').map((c) => c.args)).toEqual([
      [0, 'rgba(236,255,252,0.62)'],
      [1, 'rgba(127,243,225,0)'],
    ])
    const eyes = named(log.calls, 'ellipse')
    expect(eyes).toHaveLength(2)
    expect(eyes[0].args[0]).toBeCloseTo(-0.34 * 34, 6)
    expect(eyes[1].args[0]).toBeCloseTo(0.34 * 34, 6)
    for (const eye of eyes) {
      expect(eye.args[1]).toBeCloseTo(-0.12 * 34, 6)
      expect(eye.args[2]).toBeCloseTo(0.11 * 34, 6)
      expect(eye.args[3]).toBeCloseTo(0.19 * 34, 6)
      expect(eye.fillStyle).toBe('rgba(5,7,11,0.88)')
    }
    expect(named(log.calls, 'arc').filter((c) => c.composite === 'source-over')).toHaveLength(1)
  })

  it('has risen to the emitter plus (-10, -210) at full size after 1800 ms', () => {
    const { env, log } = begin()
    env.frameAt(1800)
    expectArgs(named(log.calls, 'translate')[0], [2014, 1074])
    expectArgs(named(log.calls, 'scale')[0], [2, 2])
    expectArgs(named(log.calls, 'rotate')[0], [0])
  })

  it('sways by the idle offsets once it has risen', () => {
    const { env, log } = begin()
    env.frameAt(1800 + 900)
    const lifted = named(log.calls, 'translate')[0].args[1] as number
    expect(lifted).toBeCloseTo(2 * (530 + 7) + 20 - 6, 6)
    log.reset()
    env.frameAt(1800 + 1300)
    const swayed = named(log.calls, 'translate')[0].args[0] as number
    expect(swayed).toBeCloseTo(2 * (1004 + 5) + 10 - 4, 6)
    expect(named(log.calls, 'rotate')[0].args[0]).toBeCloseTo(0.05, 9)
  })

  it('blinks between 3800 and 6200 ms, closing in 70 ms and opening again within 90 ms', () => {
    const { env, log } = begin()
    const eyeHeight = () => (named(log.calls, 'ellipse')[0].args[3] as number)
    env.frameAt(0)
    expect(eyeHeight()).toBeCloseTo(0.19 * 34, 6)
    log.reset()
    env.frameAt(3799)
    expect(eyeHeight()).toBeCloseTo(0.19 * 34, 6)
    log.reset()
    env.frameAt(6200)
    expect(eyeHeight()).toBeCloseTo(0.19 * 34, 6)
    log.reset()
    env.frameAt(6270)
    expect(eyeHeight()).toBeCloseTo(0.02 * 34, 6)
    log.reset()
    env.frameAt(6400)
    expect(eyeHeight()).toBeCloseTo(0.19 * 34, 6)
  })
})

describe('the steam', () => {
  it('adds 9 wisps in a 100 ms frame, and 4 on a phone', () => {
    const desktop = begin()
    desktop.env.frameAt(0)
    desktop.log.reset()
    desktop.env.frameAt(100)
    expect(steam(desktop.log.calls)).toHaveLength(49)

    const phone = begin({ phone: true })
    phone.env.frameAt(0)
    phone.log.reset()
    phone.env.frameAt(100)
    expect(steam(phone.log.calls)).toHaveLength(44)
  })

  it('caps the time step of a frame at 100 ms', () => {
    const { env, log } = begin()
    env.frameAt(0)
    log.reset()
    env.frameAt(5000)
    expect(steam(log.calls)).toHaveLength(9)
  })
})

describe('the rust flakes', () => {
  it('asks the pipe for points and draws each flake as a rotated square in the galvanized colour', () => {
    const pipe = stubPath(100)
    const { env, log } = begin({ ghost: { show: false, emitter: [820, 770] }, flakePaths: [pipe.path] })
    expect(env.state.requests).toBe(1)
    env.frameAt(0)
    expect(pipe.asked).toHaveLength(0)
    log.reset()
    env.frameAt(100)
    expect(pipe.asked).toHaveLength(3)
    for (const length of pipe.asked) {
      expect(length).toBeGreaterThanOrEqual(0)
      expect(length).toBeLessThan(100)
    }
    const squares = named(log.calls, 'fillRect')
    expect(squares).toHaveLength(3)
    for (const square of squares) {
      expect(square.fillStyle).toBe('#FF9F43')
      expect(square.args[2]).toBe(square.args[3])
      expect(square.args[2] as number).toBeGreaterThanOrEqual(1.5 * 2)
      expect(square.args[2] as number).toBeLessThanOrEqual(3 * 2)
    }
    expect(named(log.calls, 'rotate')).toHaveLength(3)
    expect(steam(log.calls)).toHaveLength(0)
  })

  it('emits for every pipe given, one shared field', () => {
    const first = stubPath(100)
    const second = stubPath(50)
    const { env } = begin({ ghost: { show: false, emitter: [820, 770] }, flakePaths: [first.path, second.path] })
    env.frameAt(0)
    env.frameAt(100)
    expect(first.asked).toHaveLength(3)
    expect(second.asked).toHaveLength(3)
    for (const length of second.asked) expect(length).toBeLessThan(50)
  })
})

describe('fading out', () => {
  it('resolves after 400 ms of fake time, emits nothing while it fades, and asks for no frame after', async () => {
    const { env, log, handle } = begin()
    env.frameAt(0)
    env.frameAt(100)
    let done = false
    const finished = handle.fadeOut().then(() => {
      done = true
    })
    log.reset()
    env.frameAt(200)
    expect(steam(log.calls)).toHaveLength(49)
    await Promise.resolve()
    expect(done).toBe(false)
    env.frameAt(499)
    await Promise.resolve()
    expect(done).toBe(false)
    const asked = env.state.requests
    env.frameAt(500)
    await finished
    expect(done).toBe(true)
    expect(env.state.requests).toBe(asked)
    expect(env.queue.size).toBe(0)
    expect([env.state.visibilityOffs, env.state.resizeOffs]).toEqual([1, 1])
  })

  it('halves the wisp and ghost alpha at the middle of the fade', () => {
    const wispAlphas = (calls: Recorded[]) =>
      named(calls, 'set fillStyle')
        .slice(0, 40)
        .map((c) => Number(/^rgba\(220,255,250,(.+)\)$/.exec(String(c.args[0]))?.[1]))
    const lastAlpha = (calls: Recorded[]) => named(calls, 'set globalAlpha').pop()?.args[0] as number

    const plain = begin()
    plain.env.frameAt(0)
    plain.log.reset()
    plain.env.frameAt(200)

    const fading = begin()
    fading.env.frameAt(0)
    void fading.handle.fadeOut()
    fading.log.reset()
    fading.env.frameAt(200)

    const full = wispAlphas(plain.log.calls)
    const half = wispAlphas(fading.log.calls)
    expect(full).toHaveLength(40)
    expect(full[0]).toBeGreaterThan(0)
    half.forEach((alpha, i) => expect(alpha).toBeCloseTo(full[i] * 0.5, 9))
    expect(lastAlpha(plain.log.calls)).toBeCloseTo(217 / 729, 9)
    expect(lastAlpha(fading.log.calls)).toBeCloseTo(217 / 1458, 9)
  })
})

describe('reduced motion', () => {
  it('draws exactly one risen frame, with no loop, no steam, no flakes and eyes open', async () => {
    const pipe = stubPath(100)
    const { env, log, handle } = begin({ reducedMotion: true, flakePaths: [pipe.path] })
    expect(env.state.requests).toBe(0)
    expect(named(log.calls, 'clearRect')).toHaveLength(1)
    expectArgs(named(log.calls, 'translate')[0], [2014, 1074])
    expectArgs(named(log.calls, 'rotate')[0], [0])
    expect(named(log.calls, 'set globalAlpha').pop()?.args[0]).toBe(1)
    expect(steam(log.calls)).toHaveLength(0)
    expect(pipe.asked).toHaveLength(0)
    expect(named(log.calls, 'fillRect')).toHaveLength(0)
    const eyes = named(log.calls, 'ellipse')
    expect(eyes).toHaveLength(2)
    expect(eyes[0].args[3]).toBeCloseTo(0.19 * 34, 6)
    expect(env.state.requests).toBe(0)

    log.reset()
    env.fireResize()
    expect(named(log.calls, 'clearRect')).toHaveLength(1)
    expect(named(log.calls, 'translate')).toHaveLength(1)
    expect(env.state.requests).toBe(0)

    await expect(handle.fadeOut()).resolves.toBeUndefined()
    expect([env.state.visibilityObserved, env.state.resizeOffs]).toEqual([0, 1])
    expect(env.state.requests).toBe(0)
  })
})
