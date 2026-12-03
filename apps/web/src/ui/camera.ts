import { gsap } from 'gsap'
import { CustomEase } from 'gsap/CustomEase'
import type { AnswerView } from './answerModel'
import { buildCameraPlan, buildReturnPlan, framingFor, segmentLook, visibleRect } from './cameraPlan'
import type { CameraStep, Ease, SegmentLook } from './cameraPlan'
import type { GhostHandle, GhostOptions } from './ghost'

export type Layout = 'desktop' | 'small'

export interface CameraElements {
  root: HTMLElement
  hero: HTMLElement
  box: HTMLElement
  svg: SVGSVGElement
  canvas: HTMLCanvasElement
  column: HTMLElement
  strip: HTMLElement
  headerNote: HTMLElement
}

export interface CameraOptions {
  elements: CameraElements
  layout: Layout
  reducedMotion: boolean
  mountedAt: number
  loadGhost: () => Promise<{ startGhost(options: GhostOptions): GhostHandle }>
}

export interface AnswerTargets {
  view: AnswerView
  panel: HTMLElement
  heading: HTMLElement
  phone: boolean
}

export interface Camera {
  setRunning(running: boolean): void
  setDim(dim: boolean): void
  setLayout(layout: Layout): void
  setReducedMotion(reduced: boolean): void
  playAnswer(targets: AnswerTargets): void
  jumpToEnd(): void
  reverse(): Promise<void>
  destroy(): void
}

type Side = 'utility' | 'home'
type EaseValue = NonNullable<gsap.TweenVars['ease']>
type GhostModule = { startGhost(options: GhostOptions): GhostHandle }

interface SideParts {
  overlay: SVGPathElement
  glow: SVGPathElement
  fx: SVGPathElement
}

interface Block {
  height: number
  paddingTop: number
  paddingBottom: number
}

interface Saved {
  heroHeight?: number
  column?: Block
  strip?: Block
}

const SIDES: Side[] = ['utility', 'home']
const EFFECT_CLASSES = ['fx-lead-glow', 'fx-grr-dash', 'fx-unknown']

const PULSE_FROM = 1028
const PULSE_SECONDS = 3.6
const PULSE_START_MS = 1300
const PULSE_LOOKUP_MS = 1400
const PULSE_ANSWER_MS = 4800
const PULSE_ANSWER_OPACITY = 0.7
const DRAW_LENGTH = 1000
const SKYLINE_ANSWER_OPACITY = 0.35
const BACKLIGHT_IDLE = { cx: 1130, cy: 380 }
const BACKLIGHT_ANSWER = { cx: 1020, cy: 600 }
const COLUMN_LEAVE_Y = -24
const COLUMN_LEAVE_BLUR = 'blur(6px)'
const PANEL_ENTER_Y = 32
const PANEL_LEAVE_Y = 16
const SMALL_BOX_HEIGHT = { narrow: 300, wide: 360 }
const WIDE_QUERY = '(min-width: 640px)'

let customEases: { poster: EaseValue; easeOut: EaseValue; easeInOut: EaseValue } | null = null

function easeTable(): Record<Ease, EaseValue> {
  gsap.registerPlugin(CustomEase)
  customEases ??= {
    poster: CustomEase.create('poster', '0.16,1,0.3,1'),
    easeOut: CustomEase.create('ease-out', '0,0,0.58,1'),
    easeInOut: CustomEase.create('ease-in-out', '0.42,0,0.58,1'),
  }
  return {
    poster: customEases.poster,
    'power3.inOut': 'power3.inOut',
    'power2.out': 'power2.out',
    'ease-in-out': customEases.easeInOut,
    'ease-out': customEases.easeOut,
    linear: 'none',
  }
}

function find<T extends Element>(svg: SVGSVGElement, id: string): T {
  const found = svg.querySelector<T>(`#${id}`)
  if (found === null) throw new Error(`The scene has no element with the id ${id}`)
  return found
}

function planStep(steps: CameraStep[], id: string): CameraStep {
  const found = steps.find((candidate) => candidate.id === id)
  if (found === undefined) throw new Error(`The camera plan has no step called ${id}`)
  return found
}

function viewBoxOf(rect: { x: number; y: number; width: number; height: number }): string {
  return `${rect.x} ${rect.y} ${rect.width} ${rect.height}`
}

function answerHeight(layout: Layout): { css: string; fraction: number } {
  const css = framingFor(layout, 'answer').height
  if (css === null) throw new Error('The answer framing has no height')
  return { css, fraction: Number.parseFloat(css) / 100 }
}

function measure(el: HTMLElement): Block {
  const style = getComputedStyle(el)
  return {
    height: el.offsetHeight,
    paddingTop: Number.parseFloat(style.paddingTop),
    paddingBottom: Number.parseFloat(style.paddingBottom),
  }
}

function paint(el: SVGPathElement, look: SegmentLook, opacity: number) {
  el.style.stroke = `var(--color-${look.color})`
  el.style.opacity = String(opacity)
}

function applyEffect(part: SideParts, look: SegmentLook) {
  switch (look.effect) {
    case 'lead-glow':
      part.glow.classList.add('fx-lead-glow')
      break
    case 'grr-dash': {
      const second = look.secondStroke
      if (second === null) break
      paint(part.fx, look, second.opacity)
      part.fx.setAttribute('stroke-dasharray', second.dasharray)
      part.fx.classList.add('fx-grr-dash')
      break
    }
    case 'unknown-flicker':
      part.overlay.classList.add('fx-unknown')
      break
    default:
      break
  }
}

export function createCamera(options: CameraOptions): Camera {
  const { root, hero, box, svg, canvas, column, strip, headerNote } = options.elements
  const eases = easeTable()

  const skyline = find<SVGGElement>(svg, 'skyline')
  const backlight = find<SVGCircleElement>(svg, 'backlight-circle')
  const pulsePath = find<SVGPathElement>(svg, 'pulse-path')
  const partsFor = (side: Side): SideParts => ({
    overlay: find<SVGPathElement>(svg, `overlay-${side}`),
    glow: find<SVGPathElement>(svg, `glow-${side}`),
    fx: find<SVGPathElement>(svg, `fx-${side}`),
  })
  const parts: Record<Side, SideParts> = { utility: partsFor('utility'), home: partsFor('home') }
  const drawnPaths: SVGPathElement[] = SIDES.flatMap((side) => [parts[side].overlay, parts[side].glow, parts[side].fx])

  let layout = options.layout
  let reducedMotion = options.reducedMotion
  let stage: 'idle' | 'answer' = 'idle'
  let running = false
  let dimmed = false
  let destroyed = false
  let settled = false
  let runId = 0
  let pulse: gsap.core.Tween | null = null
  let answerTimeline: gsap.core.Timeline | null = null
  let returnTimeline: gsap.core.Timeline | null = null
  let finishAnswer: (() => void) | null = null
  let handle: GhostHandle | null = null
  let reversing: Promise<void> | null = null
  let saved: Saved = {}
  let panelNow: HTMLElement | null = null

  const at = (step: CameraStep) => step.start / 1000
  const timing = (step: CameraStep) => ({ duration: step.duration / 1000, ease: eases[step.ease] })

  const idlePulseScale = () => (running ? (PULSE_SECONDS * 1000) / PULSE_LOOKUP_MS : 1)

  function startPulse(delayMs: number): gsap.core.Tween {
    const tween = gsap.fromTo(
      pulsePath,
      { strokeDashoffset: PULSE_FROM },
      { strokeDashoffset: 0, duration: PULSE_SECONDS, ease: 'none', repeat: -1, delay: delayMs / 1000 },
    )
    tween.timeScale(idlePulseScale())
    if (dimmed) tween.pause()
    pulse = tween
    return tween
  }

  function killPulse() {
    pulse?.kill()
    pulse = null
    gsap.set(pulsePath, { clearProps: 'strokeDashoffset' })
  }

  function resumeIdlePulse() {
    if (reducedMotion) return
    const tween = pulse ?? startPulse(0)
    tween.timeScale(idlePulseScale())
    tween.paused(dimmed)
  }

  if (!reducedMotion) startPulse(Math.max(0, options.mountedAt + PULSE_START_MS - performance.now()))

  function addJumpListeners() {
    window.addEventListener('keydown', onJump, true)
    window.addEventListener('pointerdown', onJump, true)
  }

  function removeJumpListeners() {
    window.removeEventListener('keydown', onJump, true)
    window.removeEventListener('pointerdown', onJump, true)
  }

  function onJump() {
    jumpToEnd()
  }

  // The ghost is decoration, so a failed download must not break the answer.
  function loadGhostModule(): Promise<GhostModule | null> {
    return options.loadGhost().catch(() => null)
  }

  function startGhostWhenReady(ready: Promise<GhostModule | null>, ghostOptions: GhostOptions) {
    const id = runId
    void ready.then((module) => {
      if (module === null || destroyed || id !== runId) return
      handle = module.startGhost(ghostOptions)
    })
  }

  // Heights are set in svh from here on, so a resize cannot strand the scene at a stale pixel size.
  function applyAnswerSizes(target: Layout) {
    const { css } = answerHeight(target)
    if (target === 'desktop') {
      box.style.removeProperty('height')
      column.style.removeProperty('display')
      strip.style.removeProperty('display')
      hero.style.height = css
      hero.style.minHeight = '0'
      hero.style.overflow = 'hidden'
    } else {
      hero.style.removeProperty('height')
      hero.style.removeProperty('min-height')
      hero.style.removeProperty('overflow')
      box.style.height = css
      column.style.display = 'none'
      strip.style.display = 'none'
    }
  }

  function setAnswerFraming(target: Layout) {
    const framing = framingFor(target, 'answer')
    svg.setAttribute('viewBox', framing.viewBox)
    svg.setAttribute('preserveAspectRatio', framing.preserveAspectRatio)
  }

  function playFull({ view: answer, panel, heading, phone }: AnswerTargets) {
    const looks: Record<Side, SegmentLook> = {
      utility: segmentLook(answer.segments.utility, false),
      home: segmentLook(answer.segments.home, false),
    }
    const plan = buildCameraPlan({ reducedMotion: false, utility: answer.segments.utility, home: answer.segments.home })
    const step = (id: string) => planStep(plan.steps, id)
    const flakePaths = SIDES.filter((side) => looks[side].flakes).map((side) => parts[side].fx)
    const ghostReady = answer.ghost.show || flakePaths.length > 0 ? loadGhostModule() : null

    pulse?.pause()
    const idleRect = visibleRect(framingFor(layout, 'idle'), box.clientWidth, box.clientHeight)
    svg.setAttribute('preserveAspectRatio', 'xMidYMid slice')
    svg.setAttribute('viewBox', viewBoxOf(idleRect))
    gsap.set(panel, { opacity: 0, y: PANEL_ENTER_Y })
    addJumpListeners()

    if (layout === 'desktop') {
      saved.heroHeight = hero.offsetHeight
      gsap.set(hero, { height: saved.heroHeight, minHeight: 0, overflow: 'hidden' })
    } else {
      saved.column = measure(column)
      saved.strip = measure(strip)
      gsap.set(column, { height: saved.column.height, overflow: 'hidden' })
      gsap.set(strip, { height: saved.strip.height, overflow: 'hidden' })
    }

    const timeline = gsap.timeline()
    answerTimeline = timeline

    const leave = step('column-leave')
    timeline.to(
      [column, strip, headerNote],
      { opacity: 0, y: COLUMN_LEAVE_Y, filter: COLUMN_LEAVE_BLUR, ...timing(leave) },
      at(leave),
    )

    const move = step('camera-move')
    const target = answerHeight(layout)
    timeline.to(svg, { attr: { viewBox: framingFor(layout, 'answer').viewBox }, ...timing(move) }, at(move))
    timeline.to(skyline, { opacity: SKYLINE_ANSWER_OPACITY, ...timing(move) }, at(move))
    timeline.to(backlight, { attr: BACKLIGHT_ANSWER, ...timing(move) }, at(move))
    if (layout === 'desktop') {
      timeline.to(hero, { height: document.documentElement.clientHeight * target.fraction, ...timing(move) }, at(move))
    } else {
      timeline.to(box, { height: document.documentElement.clientHeight * target.fraction, ...timing(move) }, at(move))
      timeline.to([column, strip], { height: 0, paddingTop: 0, paddingBottom: 0, ...timing(move) }, at(move))
    }
    timeline.to(pulsePath, { opacity: 0, ...timing(leave) }, at(move))

    for (const side of SIDES) {
      const look = looks[side]
      const part = parts[side]
      for (const el of [part.overlay, part.glow]) {
        el.style.stroke = `var(--color-${look.color})`
        el.setAttribute('stroke-dasharray', String(DRAW_LENGTH))
        el.setAttribute('stroke-dashoffset', String(DRAW_LENGTH))
      }
      part.overlay.style.opacity = String(look.overlayOpacity)
      part.glow.style.opacity = String(look.glowFrom)
      const draw = step(`draw-${side}`)
      timeline.to([part.overlay, part.glow], { attr: { 'stroke-dashoffset': 0 }, ...timing(draw) }, at(draw))
    }

    const enter = step('panel-enter')
    timeline.to(panel, { opacity: 1, y: 0, ...timing(enter) }, at(enter))

    const atFocus = () => {
      if (settled) return
      settled = true
      removeJumpListeners()
      heading.focus({ preventScroll: true })
      for (const side of SIDES) applyEffect(parts[side], looks[side])
      applyAnswerSizes(layout)
      const loop = plan.steps.find((candidate) => candidate.id === 'pulse')
      if (loop !== undefined) {
        gsap.set(pulsePath, { opacity: PULSE_ANSWER_OPACITY })
        const tween = pulse ?? startPulse(0)
        tween.timeScale((PULSE_SECONDS * 1000) / loop.duration)
        tween.paused(false)
      }
      if (ghostReady !== null) {
        startGhostWhenReady(ghostReady, { canvas, svg, ghost: answer.ghost, flakePaths, phone, reducedMotion: false })
      }
    }
    finishAnswer = atFocus
    timeline.call(atFocus, [], at(step('focus')))
  }

  function playReduced({ view: answer, panel, heading, phone }: AnswerTargets) {
    const plan = buildCameraPlan({ reducedMotion: true, utility: answer.segments.utility, home: answer.segments.home })
    const crossfade = planStep(plan.steps, 'crossfade')
    const ghostReady = answer.ghost.show ? loadGhostModule() : null

    setAnswerFraming(layout)
    applyAnswerSizes(layout)
    gsap.set([column, strip, headerNote], { opacity: 0 })
    gsap.set(skyline, { opacity: SKYLINE_ANSWER_OPACITY })
    gsap.set(pulsePath, { opacity: 0 })
    backlight.setAttribute('cx', String(BACKLIGHT_ANSWER.cx))
    backlight.setAttribute('cy', String(BACKLIGHT_ANSWER.cy))

    for (const side of SIDES) {
      const look = segmentLook(answer.segments[side], true)
      const part = parts[side]
      for (const el of [part.overlay, part.glow]) {
        el.setAttribute('stroke-dasharray', String(DRAW_LENGTH))
        el.setAttribute('stroke-dashoffset', '0')
      }
      paint(part.overlay, look, look.overlayOpacity)
      paint(part.glow, look, look.glowFrom)
      if (look.secondStroke !== null) {
        paint(part.fx, look, look.secondStroke.opacity)
        part.fx.setAttribute('stroke-dasharray', look.secondStroke.dasharray)
      } else if (look.overlayDasharray !== null) {
        paint(part.fx, look, look.overlayOpacity)
        part.fx.setAttribute('stroke-dasharray', look.overlayDasharray)
        part.overlay.style.opacity = '0'
      }
    }

    const atEnd = () => {
      if (settled) return
      settled = true
      heading.focus({ preventScroll: true })
      if (ghostReady !== null) {
        startGhostWhenReady(ghostReady, { canvas, svg, ghost: answer.ghost, flakePaths: [], phone, reducedMotion: true })
      }
    }
    finishAnswer = atEnd

    const timeline = gsap.timeline()
    answerTimeline = timeline
    timeline.fromTo([svg, panel], { opacity: 0 }, { opacity: 1, ...timing(crossfade) }, at(crossfade))
    timeline.call(atEnd, [], plan.focusAt / 1000)
  }

  function playAnswer(targets: AnswerTargets) {
    if (destroyed || stage === 'answer') return
    runId += 1
    stage = 'answer'
    settled = false
    saved = {}
    panelNow = targets.panel
    root.dataset.camera = 'answer'
    if (reducedMotion) playReduced(targets)
    else playFull(targets)
  }

  function jumpToEnd() {
    if (answerTimeline === null || finishAnswer === null || settled) return
    answerTimeline.progress(1, true)
    finishAnswer()
  }

  // A running CSS animation beats an inline opacity. The effect classes come off first and
  // the look they were showing is pinned inline, so the fade starts from what the eye sees.
  function pinEffects() {
    for (const el of drawnPaths) {
      if (!EFFECT_CLASSES.some((name) => el.classList.contains(name))) continue
      const style = getComputedStyle(el)
      el.style.opacity = style.opacity
      el.style.strokeDashoffset = style.strokeDashoffset
      el.classList.remove(...EFFECT_CLASSES)
    }
  }

  function endReturn() {
    // Only the properties the camera set are cleared. 'all' would also wipe inline styles
    // that React put on these elements, such as the pulse stroke colour.
    gsap.set(hero, { clearProps: 'height,minHeight,overflow' })
    gsap.set(box, { clearProps: 'height' })
    gsap.set([column, strip], {
      clearProps: 'opacity,y,filter,height,overflow,paddingTop,paddingBottom,display',
    })
    gsap.set(headerNote, { clearProps: 'opacity,y,filter' })
    gsap.set(skyline, { clearProps: 'opacity' })
    gsap.set(pulsePath, { clearProps: 'opacity' })
    gsap.set(svg, { clearProps: 'opacity' })

    const idle = framingFor(layout, 'idle')
    svg.setAttribute('preserveAspectRatio', idle.preserveAspectRatio)
    svg.setAttribute('viewBox', idle.viewBox)
    backlight.setAttribute('cx', String(BACKLIGHT_IDLE.cx))
    backlight.setAttribute('cy', String(BACKLIGHT_IDLE.cy))

    for (const el of drawnPaths) {
      el.classList.remove(...EFFECT_CLASSES)
      el.removeAttribute('stroke-dasharray')
      el.removeAttribute('stroke-dashoffset')
      el.style.removeProperty('stroke')
      el.style.removeProperty('opacity')
      el.style.removeProperty('stroke-dashoffset')
    }

    root.dataset.camera = 'idle'
    handle?.stop()
    handle = null
    stage = 'idle'
    settled = false
    finishAnswer = null
    answerTimeline = null
    returnTimeline = null
    saved = {}
    resumeIdlePulse()
  }

  function runReverse(done: () => void) {
    removeJumpListeners()
    if (!settled) jumpToEnd()
    answerTimeline?.kill()
    answerTimeline = null
    runId += 1

    const plan = buildReturnPlan(reducedMotion)
    const timeline = gsap.timeline()
    returnTimeline = timeline
    const finish = () => {
      endReturn()
      done()
    }

    if (reducedMotion) {
      const crossfade = planStep(plan.steps, 'crossfade')
      if (panelNow !== null) timeline.to(panelNow, { opacity: 0, ...timing(crossfade) }, at(crossfade))
      timeline.call(finish, [], plan.endAt / 1000)
      return
    }

    const panelLeave = planStep(plan.steps, 'panel-leave')
    const ghostFade = planStep(plan.steps, 'ghost-fade')
    const back = planStep(plan.steps, 'camera-return')
    const columnBack = planStep(plan.steps, 'column-back')

    if (panelNow !== null) {
      timeline.to(panelNow, { opacity: 0, y: PANEL_LEAVE_Y, ...timing(panelLeave) }, at(panelLeave))
    }

    pinEffects()
    timeline.call(
      () => {
        void handle?.fadeOut()
      },
      [],
      at(ghostFade),
    )
    timeline.to(drawnPaths, { opacity: 0, ...timing(ghostFade) }, at(ghostFade))

    // On desktop the idle box is the hero, which can be taller than the screen, so its saved height is the target.
    const boxHeight =
      layout === 'desktop'
        ? (saved.heroHeight ?? document.documentElement.clientHeight)
        : window.matchMedia(WIDE_QUERY).matches
          ? SMALL_BOX_HEIGHT.wide
          : SMALL_BOX_HEIGHT.narrow
    const idleRect = visibleRect(framingFor(layout, 'idle'), box.clientWidth, boxHeight)
    timeline.to(svg, { attr: { viewBox: viewBoxOf(idleRect) }, ...timing(back) }, at(back))
    timeline.to(skyline, { opacity: 1, ...timing(back) }, at(back))
    timeline.to(backlight, { attr: BACKLIGHT_IDLE, ...timing(back) }, at(back))
    if (layout === 'desktop') {
      timeline.to(hero, { height: saved.heroHeight ?? document.documentElement.clientHeight, ...timing(back) }, at(back))
    } else {
      timeline.call(
        () => {
          column.style.removeProperty('display')
          strip.style.removeProperty('display')
        },
        [],
        at(back),
      )
      timeline.to(box, { height: boxHeight, ...timing(back) }, at(back))
      if (saved.column !== undefined) timeline.to(column, { ...saved.column, ...timing(back) }, at(back))
      if (saved.strip !== undefined) timeline.to(strip, { ...saved.strip, ...timing(back) }, at(back))
    }

    timeline.to(
      [column, strip, headerNote],
      { opacity: 1, y: 0, filter: 'blur(0px)', ...timing(columnBack) },
      at(columnBack),
    )
    timeline.call(finish, [], plan.endAt / 1000)
  }

  function reverse(): Promise<void> {
    if (reversing !== null) return reversing
    if (destroyed || stage !== 'answer') return Promise.resolve()
    // A reverse cut off by destroy never resolves, so nothing runs against a page that is gone.
    reversing = new Promise<void>((resolve) => {
      runReverse(() => {
        reversing = null
        resolve()
      })
    })
    return reversing
  }

  function setRunning(next: boolean) {
    running = next
    if (stage === 'idle') pulse?.timeScale(idlePulseScale())
  }

  function setDim(next: boolean) {
    dimmed = next
    if (stage === 'idle') pulse?.paused(next)
  }

  function setLayout(next: Layout) {
    layout = next
    if (stage !== 'answer') return
    setAnswerFraming(next)
    applyAnswerSizes(next)
  }

  function setReducedMotion(next: boolean) {
    reducedMotion = next
    if (next) killPulse()
    else if (stage === 'idle' && pulse === null) startPulse(0)
  }

  function destroy() {
    destroyed = true
    removeJumpListeners()
    pulse?.kill()
    pulse = null
    answerTimeline?.kill()
    returnTimeline?.kill()
    const animated: Element[] = [hero, box, svg, column, strip, headerNote, skyline, backlight, pulsePath, ...drawnPaths]
    if (panelNow !== null) animated.push(panelNow)
    gsap.killTweensOf(animated)
    handle?.stop()
    handle = null
  }

  return { setRunning, setDim, setLayout, setReducedMotion, playAnswer, jumpToEnd, reverse, destroy }
}
