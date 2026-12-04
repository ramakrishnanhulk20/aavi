'use client'

import { useEffect, useState } from 'react'
import type { CitiesBody, CountBody } from '../client/types'
import { cityNameFor, COUNT_UP_MS, countUpValue, type Load } from '../ui/countModel'
import { useReducedMotion } from '../ui/ReducedMotion'

export type RecordFacts =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; city: string; leadLines: number; readAt: string }

// Waits for the cities too, so the city name never changes after the number shows.
export function recordFacts(count: Load<CountBody>, cities: Load<CitiesBody>): RecordFacts {
  if (count.status === 'failed') return { kind: 'failed' }
  if (count.status === 'loading' || cities.status === 'loading') return { kind: 'loading' }
  return {
    kind: 'ready',
    city: cityNameFor(count.value, cities.status === 'ok' ? cities.value : null),
    leadLines: count.value.counts.lead,
    readAt: count.value.askedAt,
  }
}

// The time the live number was read: two-digit hours and minutes, then the word UTC. Null when the time does not
// parse, so the caller leaves it out.
export function utcClock(readAt: string): string | null {
  const when = new Date(readAt)
  if (Number.isNaN(when.getTime())) return null
  const hh = String(when.getUTCHours()).padStart(2, '0')
  const mm = String(when.getUTCMinutes()).padStart(2, '0')
  return `${hh}:${mm} UTC`
}

const grouped = new Intl.NumberFormat('en-US')

function ReadyRecord({ city, leadLines, readAt }: { city: string; leadLines: number; readAt: string }) {
  const reduced = useReducedMotion()
  const [counted, setCounted] = useState(0)

  useEffect(() => {
    if (reduced) return
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const elapsed = now - start
      if (elapsed >= COUNT_UP_MS) {
        setCounted(leadLines)
        return
      }
      setCounted(countUpValue(leadLines, elapsed))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [leadLines, reduced])

  const shown = reduced ? leadLines : counted
  const clock = utcClock(readAt)

  return (
    <>
      <span className="ap-rec-city">{clock === null ? `${city.toUpperCase()} RECORD` : `${city.toUpperCase()} RECORD · ${clock}`}</span>
      <span className="ap-rec-row">
        <span className="ap-rec-dot" />
        <span className="ap-rec-text">
          <span className="ap-rec-count">
            <span className="ap-rec-sizer">{grouped.format(leadLines)}</span>
            <span>{grouped.format(shown)}</span>
          </span>
          <span className="ap-rec-unit">{' lead lines'}</span>
        </span>
      </span>
    </>
  )
}

// A small live record card set inside the headline. It is decoration, so readers get the count from the hidden sentence instead.
export function RecordChip({ facts }: { facts: RecordFacts }) {
  if (facts.kind === 'failed') return null
  return (
    <span className="ap-chip-rec" aria-hidden="true">
      <span className="ap-rec">
        {facts.kind === 'loading' ? (
          <>
            <span className="ap-rec-city">READING</span>
            <span className="ap-rec-wait" />
          </>
        ) : (
          <ReadyRecord city={facts.city} leadLines={facts.leadLines} readAt={facts.readAt} />
        )}
      </span>
    </span>
  )
}
