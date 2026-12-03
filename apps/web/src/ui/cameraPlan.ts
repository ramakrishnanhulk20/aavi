import type { Class } from '../client/types'
import type { ClassColor } from './answerModel'

export interface Framing {
  viewBox: string
  preserveAspectRatio: 'xMidYMax slice' | 'xMidYMid slice'
  height: string | null
}

export const FRAMINGS: { desktopIdle: Framing; smallIdle: Framing; desktopAnswer: Framing; smallAnswer: Framing } = {
  desktopIdle: { viewBox: '0 0 1520 1050', preserveAspectRatio: 'xMidYMax slice', height: '100svh' },
  smallIdle: { viewBox: '520 470 860 470', preserveAspectRatio: 'xMidYMid slice', height: null },
  desktopAnswer: { viewBox: '200 450 1160 470', preserveAspectRatio: 'xMidYMid slice', height: '62svh' },
  smallAnswer: { viewBox: '560 440 680 480', preserveAspectRatio: 'xMidYMid slice', height: '48svh' },
}

export function framingFor(layout: 'desktop' | 'small', view: 'idle' | 'answer'): Framing {
  if (layout === 'desktop') return view === 'idle' ? FRAMINGS.desktopIdle : FRAMINGS.desktopAnswer
  return view === 'idle' ? FRAMINGS.smallIdle : FRAMINGS.smallAnswer
}

// "slice" scales the view box until it covers the whole box, then trims what spills over.
export function visibleRect(framing: Framing, boxWidth: number, boxHeight: number): { x: number; y: number; width: number; height: number } {
  const [vx = 0, vy = 0, vw = 1, vh = 1] = framing.viewBox.split(' ').map(Number)
  const scale = Math.max(boxWidth / vw, boxHeight / vh)
  const width = boxWidth / scale
  const height = boxHeight / scale
  const x = vx + (vw - width) / 2
  const y = framing.preserveAspectRatio === 'xMidYMax slice' ? vy + vh - height : vy + (vh - height) / 2
  return { x, y, width, height }
}

export type Ease = 'poster' | 'power3.inOut' | 'power2.out' | 'ease-in-out' | 'ease-out' | 'linear'

export interface CameraStep {
  id: string
  start: number
  duration: number
  ease: Ease
  repeat: boolean
  alternate: boolean
}

export interface CameraPlan {
  steps: CameraStep[]
  endAt: number
  focusAt: number
  jumpWindow: [number, number]
}

const EFFECT_TIMING: Record<Class, { duration: number; ease: Ease; repeat: boolean; alternate: boolean }> = {
  lead: { duration: 1800, ease: 'ease-in-out', repeat: true, alternate: true },
  'galvanized-requiring-replacement': { duration: 1200, ease: 'linear', repeat: true, alternate: false },
  unknown: { duration: 2600, ease: 'linear', repeat: true, alternate: false },
  'non-lead': { duration: 0, ease: 'linear', repeat: false, alternate: false },
}

function step(id: string, start: number, duration: number, ease: Ease): CameraStep {
  return { id, start, duration, ease, repeat: false, alternate: false }
}

function crossfade(): CameraStep {
  return step('crossfade', 0, 200, 'ease-out')
}

export function buildCameraPlan(options: { reducedMotion: boolean; utility: Class; home: Class }): CameraPlan {
  if (options.reducedMotion) {
    return { steps: [crossfade()], endAt: 200, focusAt: 200, jumpWindow: [0, 200] }
  }

  const steps: CameraStep[] = [
    step('column-leave', 0, 450, 'poster'),
    step('camera-move', 0, 1600, 'power3.inOut'),
    step('draw-utility', 900, 600, 'power2.out'),
    step('panel-enter', 1400, 700, 'poster'),
    step('draw-home', 1500, 600, 'power2.out'),
    step('focus', 2100, 0, 'linear'),
    { id: 'effect-utility', start: 2100, ...EFFECT_TIMING[options.utility] },
    { id: 'effect-home', start: 2100, ...EFFECT_TIMING[options.home] },
  ]
  if (options.utility === 'non-lead' && options.home === 'non-lead') {
    steps.push({ id: 'pulse', start: 2100, duration: 4800, ease: 'linear', repeat: true, alternate: false })
  }
  return { steps, endAt: 2100, focusAt: 2100, jumpWindow: [0, 2100] }
}

export interface SecondStroke {
  dasharray: string
  dashoffsetTo: number
  opacity: number
}

export type Effect = 'lead-glow' | 'grr-dash' | 'unknown-flicker' | 'nonlead-hold' | 'still'

export interface SegmentLook {
  color: ClassColor
  effect: Effect
  overlayOpacity: number
  overlayDasharray: string | null
  glowFrom: number
  glowTo: number
  secondStroke: SecondStroke | null
  flakes: boolean
}

export function segmentLook(cls: Class, reducedMotion: boolean): SegmentLook {
  if (reducedMotion) {
    const still = { effect: 'still' as const, glowFrom: 0.6, glowTo: 0.6, flakes: false }
    switch (cls) {
      case 'lead':
        return { ...still, color: 'lead', overlayOpacity: 1, overlayDasharray: null, secondStroke: null }
      case 'galvanized-requiring-replacement':
        return {
          ...still,
          color: 'grr',
          overlayOpacity: 1,
          overlayDasharray: null,
          secondStroke: { dasharray: '2 10', dashoffsetTo: 0, opacity: 0.6 },
        }
      case 'unknown':
        return { ...still, color: 'unknown', overlayOpacity: 1, overlayDasharray: '6 8', secondStroke: null }
      case 'non-lead':
        return { ...still, color: 'nonlead', overlayOpacity: 0.9, overlayDasharray: null, secondStroke: null }
    }
  }

  switch (cls) {
    case 'lead':
      return {
        color: 'lead',
        effect: 'lead-glow',
        overlayOpacity: 1,
        overlayDasharray: null,
        glowFrom: 0.35,
        glowTo: 0.85,
        secondStroke: null,
        flakes: false,
      }
    case 'galvanized-requiring-replacement':
      return {
        color: 'grr',
        effect: 'grr-dash',
        overlayOpacity: 1,
        overlayDasharray: null,
        glowFrom: 0.6,
        glowTo: 0.6,
        secondStroke: { dasharray: '2 10', dashoffsetTo: -24, opacity: 0.6 },
        flakes: true,
      }
    case 'unknown':
      return {
        color: 'unknown',
        effect: 'unknown-flicker',
        overlayOpacity: 1,
        overlayDasharray: null,
        glowFrom: 0.6,
        glowTo: 0.6,
        secondStroke: null,
        flakes: false,
      }
    case 'non-lead':
      return {
        color: 'nonlead',
        effect: 'nonlead-hold',
        overlayOpacity: 0.9,
        overlayDasharray: null,
        glowFrom: 0.6,
        glowTo: 0.6,
        secondStroke: null,
        flakes: false,
      }
  }
}

export interface ReturnPlan {
  steps: CameraStep[]
  endAt: number
}

export function buildReturnPlan(reducedMotion: boolean): ReturnPlan {
  if (reducedMotion) return { steps: [crossfade()], endAt: 200 }
  return {
    steps: [
      step('panel-leave', 0, 300, 'ease-out'),
      step('ghost-fade', 0, 400, 'linear'),
      step('camera-return', 100, 1000, 'power3.inOut'),
      step('column-back', 600, 500, 'poster'),
    ],
    endAt: 1100,
  }
}
