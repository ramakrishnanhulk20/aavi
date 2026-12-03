'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { DataSource } from '../../../src/client/types'
import { Home, CHIPS, type HomeControls } from '../../../src/ui/Home'
import {
  CONFIRM_CLICK_MS,
  isConfirmedName,
  isFixedName,
  plannedAddress,
  submitAtMs,
  typingSchedule,
} from '../../../src/ui/labFrameScript'
import { createLabSource } from '../../../src/ui/labSource'
import type { FixtureSet } from '../../../src/ui/loadFixtures'
import { ReducedMotionProvider } from '../../../src/ui/ReducedMotion'

export function FrameDriver({
  set,
  file,
  delayMs,
  motion,
}: {
  set: FixtureSet
  file: string
  delayMs: number
  motion: 'full' | 'reduced'
}) {
  const controls = useRef<HomeControls | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const started = useRef(false)
  const choiceScheduled = useRef(false)

  const base = useMemo(
    () => createLabSource(set, { delayMs, fixed: isFixedName(file) ? file : undefined }),
    [set, delayMs, file],
  )

  const address = useMemo(() => plannedAddress(set, file, CHIPS[0].submits), [set, file])

  const source = useMemo<DataSource>(
    () => ({
      count: () => base.count(),
      cities: () => base.cities(),
      async lookup(requested, confirm) {
        const outcome = await base.lookup(requested, confirm)
        if (
          isConfirmedName(file) &&
          !choiceScheduled.current &&
          (outcome.state === 'confirm-address' || outcome.state === 'more-than-one-address')
        ) {
          choiceScheduled.current = true
          const choice = outcome.choices[0]
          timers.current.push(setTimeout(() => controls.current?.choose(choice), CONFIRM_CLICK_MS))
        }
        return outcome
      },
    }),
    [base, file],
  )

  const begin = useCallback(() => {
    if (started.current || controls.current === null || address === null) return
    started.current = true
    for (const step of typingSchedule(address)) {
      timers.current.push(setTimeout(() => controls.current?.setInput(step.value), step.atMs))
    }
    timers.current.push(setTimeout(() => controls.current?.submit(), submitAtMs(address)))
  }, [address])

  const onControls = useCallback(
    (given: HomeControls) => {
      controls.current = given
      begin()
    },
    [begin],
  )

  // In development React mounts, unmounts and mounts again. The cleanup resets the flags so the second
  // mount starts the script afresh, and the begin call here covers a Home that does not hand its controls over twice.
  useEffect(() => {
    begin()
    return () => {
      for (const timer of timers.current) clearTimeout(timer)
      timers.current = []
      started.current = false
      choiceScheduled.current = false
    }
  }, [begin])

  return (
    <ReducedMotionProvider forced={motion === 'reduced'}>
      <Home source={source} onControls={onControls} />
    </ReducedMotionProvider>
  )
}
