'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { Load } from '../../ui/countModel'
import { Motif } from '../../ui/Motif'
import { PageFrame } from '../PageFrame'
import { Reveal } from '../Reveal'
import { AccuracyRun } from './AccuracyRun'
import './accuracy.css'
import { BreakIt } from './BreakIt'
import { parseCityList, type CityListEntry } from './checkReply'
import { SampleDraw } from './SampleDraw'

const CITIES_TIMEOUT_MS = 8_000

export function AccuracyPage() {
  const [cities, setCities] = useState<Load<CityListEntry[]>>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), CITIES_TIMEOUT_MS)
    void (async () => {
      let next: Load<CityListEntry[]> = { status: 'failed' }
      try {
        const response = await fetch('/api/cities', { signal: controller.signal })
        const list = response.status === 200 ? parseCityList(await response.json()) : null
        if (list !== null) next = { status: 'ok', value: list }
      } catch {
        next = { status: 'failed' }
      }
      clearTimeout(timer)
      if (!cancelled) setCities(next)
    })()
    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [])

  return (
    <PageFrame current="accuracy">
      <div className="ap-wrap">
        <Reveal>
          <header className="ap-page-head">
            <p className="ap-eyebrow">
              <Motif width={12} height={7} />
              Check our work
            </p>
            <h1 className="ap-page-title">Every answer, next to the city&apos;s own record</h1>
            <p className="ap-page-lead">
              Aavi never writes its own verdict. It reads the utility&apos;s record and maps it to EPA&apos;s four classes. Watch it do that on records drawn at random, right now, and see how the last full test went.
            </p>
          </header>
        </Reveal>

        <Reveal className="ap-section">
          <SampleDraw cities={cities} />
        </Reveal>

        <Reveal className="ap-section">
          <AccuracyRun cities={cities} />
        </Reveal>

        <Reveal className="ap-section">
          <BreakIt />
        </Reveal>

        <Reveal className="ap-section">
          <section aria-labelledby="acc-limits-title">
            <h2 id="acc-limits-title" className="ap-h3">
              What this page cannot show
            </h2>
            <p className="ap-text ap-acc-limits-text">
              A record can be wrong at the source. Aavi shows what the utility wrote and cannot see the pipe in the ground. That is what the check at the meter is for.
            </p>
            <Link className="ap-cite ap-acc-limits-link" href="/meter">
              Check your pipe
            </Link>
          </section>
        </Reveal>
      </div>
    </PageFrame>
  )
}
