'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { DataSource } from '../../../src/client/types'
import { EXAMPLES } from '../../../src/site/examples'
import { Homepage, type HomepageControls } from '../../../src/site/Homepage'
import {
  CONFIRM_CLICK_MS,
  frameNames,
  isConfirmedName,
  isFixedName,
  plannedAddress,
  submitAtMs,
  typingSchedule,
} from '../../../src/ui/labFrameScript'
import { createLabSource } from '../../../src/ui/labSource'
import type { FixtureSet } from '../../../src/ui/loadFixtures'
import { ReducedMotionProvider } from '../../../src/ui/ReducedMotion'

function RecordedLookup({ set, file, delayMs }: { set: FixtureSet; file: string; delayMs: number }) {
  const controls = useRef<HomepageControls | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const started = useRef(false)
  const choiceScheduled = useRef(false)

  const base = useMemo(
    () => createLabSource(set, { delayMs, fixed: isFixedName(file) ? file : undefined }),
    [set, delayMs, file],
  )

  const address = useMemo(() => plannedAddress(set, file, EXAMPLES[0].submits), [set, file])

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
    (given: HomepageControls) => {
      controls.current = given
      begin()
    },
    [begin],
  )

  // In development React mounts, unmounts and mounts again. The cleanup resets the flags so the second
  // mount starts the script afresh, and the begin call here covers a page that does not hand its controls over twice.
  useEffect(() => {
    begin()
    return () => {
      for (const timer of timers.current) clearTimeout(timer)
      timers.current = []
      started.current = false
      choiceScheduled.current = false
    }
  }, [begin])

  return <Homepage source={source} onControls={onControls} />
}

function LabBar({ set, file }: { set: FixtureSet; file: string | null }) {
  const names = useMemo(() => frameNames(set), [set])

  return (
    <div className="ap-labbar">
      <span>Lab, development only</span>
      <select
        className="ap-labbar-select"
        aria-label="Saved lookup"
        value={file ?? ''}
        onChange={(event) => {
          const chosen = event.target.value
          window.location.search = chosen === '' ? '' : `?f=${encodeURIComponent(chosen)}&d=400`
        }}
      >
        <option value="">Live lookups</option>
        {names.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </div>
  )
}

export function SiteDriver({
  set,
  file,
  delayMs,
  motion,
}: {
  set: FixtureSet
  file: string | null
  delayMs: number
  motion: 'full' | 'reduced'
}) {
  return (
    <ReducedMotionProvider forced={motion === 'reduced'}>
      {file === null ? <Homepage /> : <RecordedLookup set={set} file={file} delayMs={delayMs} />}
      <LabBar set={set} file={file} />
    </ReducedMotionProvider>
  )
}
