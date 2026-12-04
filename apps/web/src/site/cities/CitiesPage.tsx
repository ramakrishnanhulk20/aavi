'use client'

import { useInView } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Class } from '../../client/types'
import type { Load } from '../../ui/countModel'
import { formatDay } from '../../ui/dayText'
import { Motif } from '../../ui/Motif'
import { CLASS_ORDER, CLASS_TAG, CLASS_TONE } from '../classWords'
import { CREW_URL } from '../nav'
import { PageFrame } from '../PageFrame'
import { Reveal } from '../Reveal'
import { SourceLink } from '../SourceLink'
import {
  dayTotal,
  health,
  latestOk,
  parseCityEntries,
  share,
  sortForPage,
  totals,
  unknownTrend,
  type CityEntry,
  type CityHealth,
} from './citiesModel'
import './cities.css'
import { Sparkline } from './Sparkline'

const FETCH_MS = 8_000
const BAR_GAP_PX = 2
const BAR_STAGGER_MS = 80

const HEALTH_TAG: Readonly<Record<CityHealth, { className: string; text: string }>> = {
  healthy: { className: 'ap-tag--ok', text: 'Healthy' },
  stale: { className: 'ap-tag--warn', text: 'Stale' },
  failed: { className: 'ap-tag--bad', text: 'Last count failed' },
  empty: { className: 'ap-tag--quiet', text: 'No counts yet' },
}

function countText(n: number): string {
  return n.toLocaleString('en-US')
}

function percentText(percent: number): string {
  return `${percent.toFixed(1)}%`
}

// takenAt is a UTC stamp such as 2026-12-03T06:49:19.716Z, so its first ten characters are the day.
function lastCounted(takenAt: string | null): string {
  if (takenAt === null) return 'Not counted yet'
  return `Last counted ${formatDay(takenAt.slice(0, 10))}, ${takenAt.slice(11, 16)} UTC`
}

function dayList(days: readonly string[]): string {
  return days.map(formatDay).join(', ')
}

function changeText(change: number, firstDay: string): string {
  const since = formatDay(firstDay)
  if (change < 0) return `Down ${countText(Math.abs(change))} since ${since}`
  if (change > 0) return `Up ${countText(change)} since ${since}`
  return `No change since ${since}`
}

function useCities(): { load: Load<CityEntry[]>; retry: () => void } {
  const [load, setLoad] = useState<Load<CityEntry[]>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FETCH_MS)
    let live = true
    fetch('/api/cities', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (response.status !== 200) return null
        return parseCityEntries(await response.json())
      })
      .then((entries) => {
        if (live) setLoad(entries === null ? { status: 'failed' } : { status: 'ok', value: entries })
      })
      .catch(() => {
        if (live) setLoad({ status: 'failed' })
      })
      .finally(() => clearTimeout(timer))
    return () => {
      live = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [attempt])

  const retry = useCallback(() => {
    setLoad({ status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  return { load, retry }
}

// Segments are sized from the bar's width minus the gaps, so the gaps never push the last segment out.
// A class with no lines is left out, because a gap beside an empty segment would show as a stray break.
function StackedBar({ counts, total, small }: { counts: Record<Class, number>; total: number; small?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useInView(ref, { once: true, amount: 0.5 })
  const shown = CLASS_ORDER.filter((cls) => counts[cls] > 0)
  const gaps = BAR_GAP_PX * Math.max(0, shown.length - 1)
  return (
    <div
      ref={ref}
      className={small ? 'ap-cities-bar ap-cities-bar--small' : 'ap-cities-bar'}
      data-drawn={seen ? 'true' : 'false'}
      aria-hidden="true"
    >
      {shown.map((cls, i) => (
        <span
          key={cls}
          className={`ap-cities-seg ap-cities-tone--${CLASS_TONE[cls]}`}
          style={{
            flexBasis: `calc((100% - ${gaps}px) * ${share(counts[cls], total) / 100})`,
            transitionDelay: `${i * BAR_STAGGER_MS}ms`,
          }}
        />
      ))}
    </div>
  )
}

function Totals({ entries }: { entries: readonly CityEntry[] }) {
  const sum = totals(entries)
  return (
    <Reveal className="ap-section">
      <section className="ap-panel" aria-labelledby="cities-totals-title">
        <h2 id="cities-totals-title" className="ap-h3 ap-cities-sentence">
          {`${share(sum.counts.unknown, sum.total).toFixed(1)}% of these ${countText(sum.total)} lines have no recorded material.`}
        </h2>
        <p className="ap-cities-bignum">
          <span className="ap-cities-bignum-n">{countText(sum.total)}</span>
          <span className="ap-cities-bignum-label">service lines on record</span>
        </p>
        <StackedBar counts={sum.counts} total={sum.total} />
        <ul className="ap-cities-legend">
          {CLASS_ORDER.map((cls) => (
            <li key={cls}>
              <span className={`ap-cities-swatch ap-cities-tone--${CLASS_TONE[cls]}`} aria-hidden="true" />
              <span className="ap-cities-legend-word">{CLASS_TAG[cls]}</span>
              <span className="ap-cities-legend-count">{countText(sum.counts[cls])}</span>
              <span className="ap-cities-legend-pct">{percentText(share(sum.counts[cls], sum.total))}</span>
            </li>
          ))}
        </ul>
        <p className="ap-fine ap-cities-fine">
          {`Sum of each utility's latest daily count, ${sum.cities} of ${entries.length} utilities. Counts use each utility's own classes.`}
        </p>
      </section>
    </Reveal>
  )
}

function StaleNote({ entries }: { entries: readonly CityEntry[] }) {
  const needLook = entries.filter((entry) => {
    const state = health(entry)
    return state === 'stale' || state === 'failed'
  }).length
  if (needLook === 0) return null
  return (
    <Reveal className="ap-cities-note-wrap">
      <div className="ap-panel ap-cities-note" role="status">
        <span className="ap-tag ap-tag--warn">Needs a look</span>
        <p className="ap-cities-note-text">
          {`${needLook} of ${entries.length} sources have no fresh count in the last 36 hours. Lookups still read each utility live.`}
        </p>
      </div>
    </Reveal>
  )
}

function CityTile({ entry }: { entry: CityEntry }) {
  const day = latestOk(entry)
  const counts = day === null ? null : day.counts
  const whole = day === null ? 0 : dayTotal(day)
  const trend = unknownTrend(entry)
  const tag = HEALTH_TAG[health(entry)]
  const title = entry.city !== null ? `${entry.city}, ${entry.state}` : entry.name
  return (
    <article className="ap-tile ap-cities-tile" data-city={entry.key}>
      <div className="ap-cities-row1">
        <h3 className="ap-h3">{title}</h3>
        <span className={`ap-tag ${tag.className}`}>{tag.text}</span>
      </div>
      <p className="ap-muted ap-cities-row2">
        {/* A source with no single city (a state, a county) is already titled by its publisher, so this line names the state instead of repeating it. */}
        <span>{entry.city !== null ? entry.name : entry.state}</span>
        <span aria-hidden="true">·</span>
        <SourceLink href={entry.publisherPage}>Source</SourceLink>
      </p>

      {counts === null ? (
        <p className="ap-muted ap-cities-nocount">No count yet.</p>
      ) : (
        <>
          <dl className="ap-cities-stats">
            {CLASS_ORDER.map((cls) => (
              <div key={cls} className="ap-cities-stat">
                <dt>
                  <span className={`ap-cities-dot ap-cities-tone--${CLASS_TONE[cls]}`} aria-hidden="true" />
                  {CLASS_TAG[cls]}
                </dt>
                <dd className="ap-cities-stat-n">{countText(counts[cls])}</dd>
                <dd className="ap-cities-stat-share">{percentText(share(counts[cls], whole))}</dd>
              </div>
            ))}
          </dl>
          <StackedBar counts={counts} total={whole} small />
        </>
      )}

      {trend !== null ? (
        <div className="ap-cities-trend">
          <p className="ap-fine">{`Unknown lines, ${formatDay(trend.firstDay)} to ${formatDay(trend.lastDay)}`}</p>
          <Sparkline
            points={trend.points}
            label={`Unknown lines went from ${countText(trend.points[0] ?? 0)} on ${formatDay(trend.firstDay)} to ${countText(trend.points[trend.points.length - 1] ?? 0)} on ${formatDay(trend.lastDay)}.`}
          />
          <p className="ap-fine">{changeText(trend.change, trend.firstDay)}</p>
        </div>
      ) : counts === null ? null : (
        <div className="ap-cities-trend">
          <p className="ap-fine">One day counted so far.</p>
        </div>
      )}

      <div className="ap-cities-foot">
        <p className="ap-fine">{lastCounted(entry.takenAt)}</p>
        {entry.fieldsChangedOn.length > 0 ? (
          <p className="ap-fine ap-cities-flag">
            <span className="ap-tag ap-tag--quiet">Field list changed</span>
            <span>{dayList(entry.fieldsChangedOn)}</span>
          </p>
        ) : null}
        {entry.countDrops.length > 0 ? (
          <p className="ap-fine ap-cities-flag">
            <span className="ap-tag ap-tag--warn">Count fell sharply</span>
            <span>{dayList(entry.countDrops)}</span>
          </p>
        ) : null}
      </div>
    </article>
  )
}

// The list part of the page, from the totals down. It takes the entries as they came from the route.
export function CitiesView({ entries }: { entries: readonly CityEntry[] }) {
  const ordered = sortForPage(entries)
  return (
    <>
      <Totals entries={entries} />
      <StaleNote entries={entries} />
      <section className="ap-section" aria-labelledby="cities-list-title">
        <Reveal>
          <h2 id="cities-list-title" className="ap-h2">
            City by city
          </h2>
          <p className="ap-muted ap-cities-sorted">Sorted by how many lines are still unknown.</p>
        </Reveal>
        <ul className="ap-cities-grid">
          {ordered.map((entry, index) => (
            <li key={entry.key} className="ap-cities-item">
              <Reveal className="ap-cities-cell" delay={0.05 * (index % 2)}>
                <CityTile entry={entry} />
              </Reveal>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

function CitiesSkeleton() {
  return (
    <div aria-busy="true">
      <div className="ap-section">
        <div className="ap-panel">
          <span className="ap-skel ap-cities-skel-sentence" />
          <span className="ap-skel ap-cities-skel-bar" />
          <span className="ap-skel ap-cities-skel-legend" />
        </div>
      </div>
      <ul className="ap-cities-grid ap-cities-grid--loading">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="ap-cities-item">
            <div className="ap-tile ap-cities-tile">
              <span className="ap-skel ap-cities-skel-title" />
              <span className="ap-skel ap-cities-skel-sub" />
              <span className="ap-skel ap-cities-skel-stats" />
              <span className="ap-skel ap-cities-skel-thin" />
              <span className="ap-skel ap-cities-skel-spark" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Exported so the render test can read the failed panel without a failing network.
export function CitiesFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="ap-section">
      <div className="ap-panel" role="status">
        <h2 className="ap-h3">The city list did not load.</h2>
        <p className="ap-muted ap-cities-failed-text">Aavi could not reach its count store just now. Try again in a minute.</p>
        <button type="button" className="ap-button ap-button--quiet ap-cities-retry" onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  )
}

function HowItWorks() {
  return (
    <Reveal className="ap-section">
      <section className="ap-cities-how" aria-labelledby="cities-how-title">
        <div className="ap-cities-how-text">
          <h2 id="cities-how-title" className="ap-h2">
            How the daily count works
          </h2>
          <p className="ap-text">
            Every morning a scheduled job in the Crew App asks each utility&apos;s feed for its total and its count in each
            class, with the same field map the lookup uses. It stores those counts and a fingerprint of the feed&apos;s list of
            fields. It never stores an address.
          </p>
          <p className="ap-text">
            A source with no good count for 36 hours turns stale here. A changed field list is marked on its card, because a
            renamed field is how a feed silently breaks.
          </p>
          <SourceLink href={CREW_URL} className="ap-cities-how-link">
            The Crew App on GitHub
          </SourceLink>
        </div>
      </section>
    </Reveal>
  )
}

export function CitiesPage() {
  const { load, retry } = useCities()
  const title =
    load.status === 'ok'
      ? `${load.value.length} water utilities, counted every day`
      : 'Water utilities, counted every day'
  return (
    <PageFrame current="cities">
      <div className="ap-wrap">
        <Reveal>
          <header className="ap-page-head">
            <p className="ap-eyebrow">
              <Motif width={12} height={7} />
              Cities
            </p>
            <h1 className="ap-page-title">{title}</h1>
            <p className="ap-page-lead">
              Aavi reads each utility&apos;s own service line inventory live when you look up an address. Once a day the Crew App
              also counts every record in every inventory, so you can see what each city knows, how that changes, and whether a
              source has gone quiet.
            </p>
          </header>
        </Reveal>

        {load.status === 'ok' ? (
          <CitiesView entries={load.value} />
        ) : load.status === 'failed' ? (
          <CitiesFailed onRetry={retry} />
        ) : (
          <CitiesSkeleton />
        )}

        <HowItWorks />
      </div>
    </PageFrame>
  )
}
