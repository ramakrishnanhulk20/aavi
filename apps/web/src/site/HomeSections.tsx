'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { CountBody } from '../client/types'
import { cityNameFor, type Load } from '../ui/countModel'
import { Motif } from '../ui/Motif'
import { Reveal } from './Reveal'
import { SourceLink } from './SourceLink'
import './pages.css'
import './home-sections.css'

const EPIC_URL = 'https://www.policyinnovation.org/insights/what-best-available-data-tells-us-about-lead-service-lines'
const EPA_LEAD_LINES_URL = 'https://www.epa.gov/ground-water-and-drinking-water/lead-service-lines'
const PHILLY_URL = 'https://water.phila.gov/blog/another-year-of-pwd-customer-survey-results/'
const CDC_URL = 'https://www.cdc.gov/lead-prevention/about/index.html'

const STEPS = [
  { title: 'You type an address', text: 'Nothing is saved. The address is used once, for this one lookup.' },
  {
    title: 'The US Census finds it',
    text: 'Aavi checks the address with the Census geocoder. If it could be two places, Aavi asks which one. It never guesses.',
  },
  {
    title: "Your utility's record is read live",
    text: "Aavi asks the utility's own published inventory about that one address, at that moment.",
  },
  {
    title: "You see both sides, in EPA's four classes",
    text: 'Lead, galvanized requiring replacement, unknown or non-lead, with the raw value, the date and a link to the source.',
  },
] as const

type NumberRowData =
  | { key: string; kind: 'fact'; number: string; sentence: string; source: ReactNode }
  | { key: string; kind: 'waiting' }

// One decimal, from the live count. A count with no lines has no share to show, so the row is left out.
function unknownShare(count: CountBody): string | null {
  if (!(count.total > 0)) return null
  return ((count.counts.unknown / count.total) * 100).toFixed(1)
}

function numberRows(count: Load<CountBody>): NumberRowData[] {
  const first: NumberRowData = {
    key: 'epic',
    kind: 'fact',
    number: '23.5 million',
    sentence: 'US service lines had no known material when utilities first reported to EPA, about 1 in 4 of all lines.',
    source: <SourceLink href={EPIC_URL}>Environmental Policy Innovation Center, from EPA data</SourceLink>,
  }
  const second: NumberRowData = {
    key: 'epa',
    kind: 'fact',
    number: '4 million',
    sentence: "lead service lines are still in the ground, by EPA's estimate.",
    source: <SourceLink href={EPA_LEAD_LINES_URL}>EPA</SourceLink>,
  }
  const last: NumberRowData = {
    key: 'philadelphia',
    kind: 'fact',
    number: '27%',
    sentence:
      "of Philadelphia Water Department customers surveyed in 2025 said they know how to check their own pipe's material at the meter.",
    source: <SourceLink href={PHILLY_URL}>Philadelphia Water Department</SourceLink>,
  }

  if (count.status === 'loading') return [first, second, { key: 'live', kind: 'waiting' }, last]
  if (count.status === 'failed') return [first, second, last]

  const share = unknownShare(count.value)
  if (share === null) return [first, second, last]
  const live: NumberRowData = {
    key: 'live',
    kind: 'fact',
    number: `${share}%`,
    sentence: `of ${cityNameFor(count.value, null)}'s ${count.value.total.toLocaleString('en-US')} service lines are unknown in its own record today.`,
    source: (
      <Link href="/cities" className="ap-cite">
        See every city
      </Link>
    ),
  }
  return [first, second, live, last]
}

function Eyebrow({ children }: { children: string }) {
  return (
    <p className="ap-eyebrow">
      <Motif width={12} height={7} />
      {children}
    </p>
  )
}

function NumberRow({ row, index }: { row: NumberRowData; index: number }) {
  return (
    <Reveal delay={0.08 * index} className="ap-hs-row">
      {row.kind === 'waiting' ? (
        <>
          <span className="ap-skel ap-hs-skel-number" aria-hidden="true" />
          <span className="ap-skel ap-hs-skel-line" aria-hidden="true" />
        </>
      ) : (
        <>
          <p className="ap-hs-number">{row.number}</p>
          <p className="ap-hs-sentence">{row.sentence}</p>
          <p className="ap-hs-source">{row.source}</p>
        </>
      )}
    </Reveal>
  )
}

function Problem({ count }: { count: Load<CountBody> }) {
  return (
    <section id="problem" className="ap-wrap ap-section" aria-labelledby="problem-title">
      <div className="ap-hs-problem">
        <Reveal>
          <Eyebrow>Why this exists</Eyebrow>
          <h2 id="problem-title" className="ap-h2">
            Most families do not know what their water pipe is made of. Often, neither does the city.
          </h2>
          <p className="ap-text ap-hs-lede">
            Since October 2024 every US water utility has had to keep a public record of what each service line is made of. Millions of
            those lines say unknown. The records are public, but they sit in map apps and spreadsheets that most parents never find.
          </p>
          <figure className="ap-hs-quote">
            <blockquote>No safe blood lead level in children has been identified.</blockquote>
            <figcaption>
              <SourceLink href={CDC_URL}>CDC</SourceLink>
            </figcaption>
          </figure>
        </Reveal>
        <div className="ap-hs-rows">
          {numberRows(count).map((row, index) => (
            <NumberRow key={row.key} row={row} index={index} />
          ))}
        </div>
      </div>
    </section>
  )
}

// The pulse only runs while the steps are on screen, so it never spends frames out of sight.
function HowSteps() {
  const ref = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState(false)

  useEffect(() => {
    const node = ref.current
    if (node === null || typeof IntersectionObserver === 'undefined') return
    const watcher = new IntersectionObserver((entries) => setLive(entries[entries.length - 1]?.isIntersecting === true), {
      threshold: 0.2,
    })
    watcher.observe(node)
    return () => watcher.disconnect()
  }, [])

  return (
    <div ref={ref} className={live ? 'ap-hs-steps ap-hs-live' : 'ap-hs-steps'} role="list">
      <div className="ap-hs-pipe" aria-hidden="true">
        <span className="ap-hs-dot" />
      </div>
      {STEPS.map((step, index) => (
        <div key={step.title} className="ap-hs-step" role="listitem" style={{ '--ap-hs-n': index + 1 } as CSSProperties}>
          <div className="ap-hs-marker" aria-hidden="true">
            {index + 1}
          </div>
          <div className="ap-hs-step-copy">
            <h3 className="ap-h3">{step.title}</h3>
            <p className="ap-muted ap-hs-step-text">{step.text}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

function How() {
  return (
    <section id="how" className="ap-wrap ap-section" aria-labelledby="how-title">
      <Reveal className="ap-hs-how-head">
        <Eyebrow>How Aavi answers</Eyebrow>
        <h2 id="how-title" className="ap-h2">
          One address, the utility's own record, in about three seconds
        </h2>
      </Reveal>
      <Reveal delay={0.1} className="ap-hs-steps-wrap">
        <HowSteps />
      </Reveal>
    </section>
  )
}

function Next() {
  return (
    <section id="next" className="ap-wrap ap-section">
      <div className="ap-hs-next">
        <Reveal className="ap-hs-fill">
          <Link href="/meter" className="ap-tile ap-tile--link ap-hs-meter">
            <div>
              <Eyebrow>At the meter</Eyebrow>
              <h2 className="ap-h2">Record says unknown? Find out yourself in two minutes.</h2>
              <p className="ap-text">
                EPA's coin and magnet check, one question at a time, with a one-page report for your utility.
              </p>
            </div>
            <div className="ap-hs-meter-foot">
              <span className="ap-button">
                Check your pipe{' '}
                <span className="ap-hs-arrow" aria-hidden="true">
                  →
                </span>
              </span>
              <Motif width={96} height={56} className="ap-hs-meter-mark" />
            </div>
          </Link>
        </Reveal>
        <div className="ap-hs-side">
          <Reveal delay={0.08} className="ap-hs-fill">
            <Link href="/accuracy" className="ap-tile ap-tile--link ap-hs-small">
              <h3 className="ap-h3">
                Check our work{' '}
                <span className="ap-hs-arrow" aria-hidden="true">
                  →
                </span>
              </h3>
              <p className="ap-muted">Draw five random records from any city and see the raw value next to Aavi's class.</p>
            </Link>
          </Reveal>
          <Reveal delay={0.16} className="ap-hs-fill">
            <Link href="/utilities" className="ap-tile ap-tile--link ap-hs-small">
              <h3 className="ap-h3">
                For utilities{' '}
                <span className="ap-hs-arrow" aria-hidden="true">
                  →
                </span>
              </h3>
              <p className="ap-muted">Turn unknown lines into evidence your customers send you.</p>
            </Link>
          </Reveal>
        </div>
      </div>
    </section>
  )
}

export function HomeSections({ count }: { count: Load<CountBody> }) {
  return (
    <>
      <Problem count={count} />
      <How />
      <Next />
    </>
  )
}
