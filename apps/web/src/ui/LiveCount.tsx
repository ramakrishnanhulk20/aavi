'use client'

import { useEffect, useMemo, useState } from 'react'
import type { CitiesBody, CountBody } from '../client/types'
import { COUNT_FAILED_NOTE, COUNT_LOADING_LABEL, COUNT_UP_MS, buildCountView, countUpValue, type Load } from './countModel'

interface LoadedProps {
  count: CountBody
  cities: CitiesBody | null
  reducedMotion: boolean
}

function LoadedCount({ count, cities, reducedMotion }: LoadedProps) {
  const view = useMemo(
    () => buildCountView(count, cities, new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone),
    [count, cities],
  )
  const [counted, setCounted] = useState(0)
  const { percent } = view

  useEffect(() => {
    if (reducedMotion) return
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const elapsed = now - start
      if (elapsed >= COUNT_UP_MS) {
        setCounted(percent)
        return
      }
      setCounted(countUpValue(percent, elapsed))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [percent, reducedMotion])

  const shown = reducedMotion ? percent : counted

  return (
    <>
      <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
        <p className="t-display-number c-unknown m-0">
          <span aria-hidden="true">{`${shown}%`}</span>
          <span className="sr-only">{`${percent}%`}</span>
        </p>
        <p className="t-body text-ink-2 max-w-[30ch] m-0 pb-2">{view.sentence}</p>
      </div>
      <p className="t-label text-ink-3 mt-3 mb-0">{view.readLine}</p>
      <p className="t-label text-ink-3 mt-1 mb-0">{view.recordDateLine}</p>
    </>
  )
}

export function LiveCount({
  count,
  cities,
  reducedMotion,
}: {
  count: Load<CountBody>
  cities: Load<CitiesBody>
  reducedMotion: boolean
}) {
  if (count.status === 'failed') {
    return (
      <div className="live-count">
        <p className="t-note text-ink-3 m-0">{COUNT_FAILED_NOTE}</p>
      </div>
    )
  }

  // Waiting for the cities too keeps the city name from changing after the number shows.
  if (count.status === 'loading' || cities.status === 'loading') {
    return (
      <div className="live-count">
        <p className="t-label text-ink-3 m-0">{COUNT_LOADING_LABEL}</p>
        <div className="t-display-number min-h-[0.9em]" aria-hidden="true" />
      </div>
    )
  }

  return (
    <div className="live-count">
      <LoadedCount count={count.value} cities={cities.status === 'ok' ? cities.value : null} reducedMotion={reducedMotion} />
    </div>
  )
}
