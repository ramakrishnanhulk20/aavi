// Does not cover: the GSAP calls or anything on a real page. camera.ts reads this plan and drives the
// elements. The times here are typed from items 6 and 12 of the brief.
import { describe, expect, it } from 'vitest'
import { FRAMINGS, buildCameraPlan, buildReturnPlan, segmentLook, visibleRect, type CameraStep } from '../src/ui/cameraPlan'

const step = (steps: CameraStep[], id: string) => {
  const found = steps.find((s) => s.id === id)
  if (found === undefined) throw new Error(`no step ${id}`)
  return found
}
const window = (s: CameraStep) => [s.start, s.start + s.duration]

describe('the four framings', () => {
  it('are the view boxes of the brief', () => {
    expect(FRAMINGS.desktopIdle.viewBox).toBe('0 0 1520 1050')
    expect(FRAMINGS.smallIdle.viewBox).toBe('520 470 860 470')
    expect(FRAMINGS.desktopAnswer.viewBox).toBe('200 450 1160 470')
    expect(FRAMINGS.smallAnswer.viewBox).toBe('560 440 680 480')
  })

  it('pin the desktop idle framing to the bottom and centre the other three', () => {
    expect(FRAMINGS.desktopIdle.preserveAspectRatio).toBe('xMidYMax slice')
    expect(FRAMINGS.smallIdle.preserveAspectRatio).toBe('xMidYMid slice')
    expect(FRAMINGS.desktopAnswer.preserveAspectRatio).toBe('xMidYMid slice')
    expect(FRAMINGS.smallAnswer.preserveAspectRatio).toBe('xMidYMid slice')
  })

  it('give the scene its answer heights', () => {
    expect(FRAMINGS.desktopAnswer.height).toBe('62svh')
    expect(FRAMINGS.smallAnswer.height).toBe('48svh')
  })
})

describe('visibleRect', () => {
  // A fixed bottom-pinned framing, so these hand-worked answers do not move when the Lab retunes the real one.
  const pinned = { ...FRAMINGS.desktopIdle, viewBox: '0 0 1600 1000' }

  it('is the view box itself when the box and the view box have the same shape', () => {
    expect(visibleRect(pinned, 1600, 1000)).toEqual({ x: 0, y: 0, width: 1600, height: 1000 })
  })

  it('keeps the bottom edge and trims the top on a wide desktop screen', () => {
    // 1600 by 800: the scale is 1, so 800 of the 1000 units show, measured up from y = 1000.
    expect(visibleRect(pinned, 1600, 800)).toEqual({ x: 0, y: 200, width: 1600, height: 800 })
  })

  it('trims both sides evenly on a tall screen', () => {
    // 800 by 1000: the scale is 1, so 800 of the 1600 units show, centred on x = 800.
    expect(visibleRect(pinned, 800, 1000)).toEqual({ x: 400, y: 0, width: 800, height: 1000 })
  })

  it('centres the small framing both ways', () => {
    // 860 by 235: the scale is 1, so 235 of the 470 units show, centred on y = 705.
    expect(visibleRect(FRAMINGS.smallIdle, 860, 235)).toEqual({ x: 520, y: 587.5, width: 860, height: 235 })
  })
})

describe('the answer timeline', () => {
  const plan = buildCameraPlan({ reducedMotion: false, utility: 'lead', home: 'lead' })

  it('sends the text column away from 0 to 450 ms', () => {
    expect(window(step(plan.steps, 'column-leave'))).toEqual([0, 450])
    expect(step(plan.steps, 'column-leave').ease).toBe('poster')
  })

  it('moves the camera from 0 to 1600 ms with power3.inOut', () => {
    expect(window(step(plan.steps, 'camera-move'))).toEqual([0, 1600])
    expect(step(plan.steps, 'camera-move').ease).toBe('power3.inOut')
  })

  it('draws the utility side from 900 to 1500 ms and the home side from 1500 to 2100 ms, with power2.out', () => {
    expect(window(step(plan.steps, 'draw-utility'))).toEqual([900, 1500])
    expect(window(step(plan.steps, 'draw-home'))).toEqual([1500, 2100])
    expect(step(plan.steps, 'draw-utility').ease).toBe('power2.out')
    expect(step(plan.steps, 'draw-home').ease).toBe('power2.out')
  })

  it('brings the panel in from 1400 to 2100 ms and moves focus at 2100 ms', () => {
    expect(window(step(plan.steps, 'panel-enter'))).toEqual([1400, 2100])
    expect(step(plan.steps, 'panel-enter').ease).toBe('poster')
    expect(window(step(plan.steps, 'focus'))).toEqual([2100, 2100])
    expect(plan.focusAt).toBe(2100)
  })

  it('lets a key or a click jump to the end at any time from 0 to 2100 ms', () => {
    expect(plan.jumpWindow).toEqual([0, 2100])
    expect(plan.endAt).toBe(2100)
  })

  it('repeats nothing before 2100 ms', () => {
    expect(plan.steps.filter((s) => s.repeat).every((s) => s.start === 2100)).toBe(true)
  })
})

describe('the effect of each class from 2100 ms', () => {
  const effect = (cls: 'lead' | 'galvanized-requiring-replacement' | 'unknown' | 'non-lead') =>
    step(buildCameraPlan({ reducedMotion: false, utility: cls, home: 'unknown' }).steps, 'effect-utility')

  it('pulses the glow of a lead segment between 0.35 and 0.85 every 1800 ms, back and forth', () => {
    expect(effect('lead')).toMatchObject({ start: 2100, duration: 1800, ease: 'ease-in-out', repeat: true, alternate: true })
    expect(segmentLook('lead', false)).toMatchObject({ color: 'lead', effect: 'lead-glow', glowFrom: 0.35, glowTo: 0.85, overlayOpacity: 1 })
  })

  it('marches a second stroke along a galvanized segment every 1200 ms', () => {
    expect(effect('galvanized-requiring-replacement')).toMatchObject({ start: 2100, duration: 1200, ease: 'linear', repeat: true, alternate: false })
    expect(segmentLook('galvanized-requiring-replacement', false)).toMatchObject({
      color: 'grr',
      effect: 'grr-dash',
      secondStroke: { dasharray: '2 10', dashoffsetTo: -24, opacity: 0.6 },
      flakes: true,
    })
  })

  it('flickers an unknown segment on a 2600 ms loop', () => {
    expect(effect('unknown')).toMatchObject({ start: 2100, duration: 2600, ease: 'linear', repeat: true, alternate: false })
    expect(segmentLook('unknown', false)).toMatchObject({ color: 'unknown', effect: 'unknown-flicker', overlayDasharray: null })
  })

  it('holds a non-lead segment at 0.9 with nothing repeating on it', () => {
    expect(effect('non-lead')).toMatchObject({ start: 2100, duration: 0, repeat: false })
    expect(segmentLook('non-lead', false)).toMatchObject({ color: 'nonlead', effect: 'nonlead-hold', overlayOpacity: 0.9 })
  })

  it('runs the pulse again on a 4800 ms loop only when the whole line is non-lead', () => {
    const whole = buildCameraPlan({ reducedMotion: false, utility: 'non-lead', home: 'non-lead' })
    expect(step(whole.steps, 'pulse')).toMatchObject({ start: 2100, duration: 4800, ease: 'linear', repeat: true })
    const mixed = buildCameraPlan({ reducedMotion: false, utility: 'non-lead', home: 'unknown' })
    expect(mixed.steps.some((s) => s.id === 'pulse')).toBe(false)
  })
})

describe('under reduced motion', () => {
  const plan = buildCameraPlan({ reducedMotion: true, utility: 'unknown', home: 'lead' })

  it('is one 200 ms crossfade with nothing repeating', () => {
    expect(plan.steps).toEqual([{ id: 'crossfade', start: 0, duration: 200, ease: 'ease-out', repeat: false, alternate: false }])
    expect(plan.endAt).toBe(200)
    expect(plan.focusAt).toBe(200)
  })

  it('shows unknown as a still dash of 6 and 8, lead with a still glow, and rust with no flakes', () => {
    expect(segmentLook('unknown', true)).toMatchObject({ effect: 'still', overlayDasharray: '6 8' })
    expect(segmentLook('lead', true)).toMatchObject({ effect: 'still', overlayDasharray: null })
    expect(segmentLook('galvanized-requiring-replacement', true)).toMatchObject({
      effect: 'still',
      secondStroke: { dasharray: '2 10', dashoffsetTo: 0, opacity: 0.6 },
      flakes: false,
    })
  })
})

describe('the way back', () => {
  const plan = buildReturnPlan(false)

  it('sends the panel away in 300 ms and fades the ghost in 400 ms, from the same tick', () => {
    expect(window(step(plan.steps, 'panel-leave'))).toEqual([0, 300])
    expect(window(step(plan.steps, 'ghost-fade'))).toEqual([0, 400])
  })

  it('returns the camera over 1000 ms with power3.inOut', () => {
    expect(step(plan.steps, 'camera-return').duration).toBe(1000)
    expect(step(plan.steps, 'camera-return').ease).toBe('power3.inOut')
  })

  it('brings the text column back from 600 to 1100 ms', () => {
    expect(window(step(plan.steps, 'column-back'))).toEqual([600, 1100])
    expect(plan.endAt).toBe(1100)
  })

  it('is one 200 ms crossfade under reduced motion', () => {
    expect(buildReturnPlan(true).steps).toEqual([{ id: 'crossfade', start: 0, duration: 200, ease: 'ease-out', repeat: false, alternate: false }])
  })
})
