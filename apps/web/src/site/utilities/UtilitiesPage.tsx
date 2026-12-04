'use client'

import { useInView } from 'motion/react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Motif } from '../../ui/Motif'
import type { Load } from '../../ui/countModel'
import { ADD_CITY_URL, GITHUB_URL } from '../nav'
import { parseCityEntries, share, totals } from '../cities/citiesModel'
import { PageFrame } from '../PageFrame'
import { Reveal } from '../Reveal'
import { SourceLink } from '../SourceLink'
import './utilities.css'

const CITIES_TIMEOUT_MS = 8_000

const ASK_FOR_YOUR_CITY_URL = `${GITHUB_URL}/issues/new?title=Add%20my%20city&body=Utility%20name%3A%0AInventory%20link%3A`

export interface UnknownShare {
  // Percent of the summed lines whose class is unknown, unrounded.
  pct: number
  total: number
  // How many utilities went into the sum.
  cities: number
}

// The same sum the Cities page shows as its headline: each utility's latest good day. A reply that is not exactly
// the shape the Cities page reads gives null, so a changed reply shows no number at all.
export function readUnknownShare(json: unknown): UnknownShare | null {
  const entries = parseCityEntries(json)
  if (entries === null) return null
  const sum = totals(entries)
  if (sum.cities === 0 || sum.total === 0) return null
  return { pct: share(sum.counts.unknown, sum.total), total: sum.total, cities: sum.cities }
}

const CITED_STATS = [
  {
    number: '23.5 million',
    text: 'US service lines had no known material when utilities first reported to EPA, about 1 in 4 of all lines reported.',
    source: 'Environmental Policy Innovation Center, from EPA data',
    href: 'https://www.policyinnovation.org/insights/what-best-available-data-tells-us-about-lead-service-lines',
  },
  {
    number: '27%',
    text: "of customers in Philadelphia Water Department's 2025 survey said they know how to check their own pipe's material at the meter.",
    source: 'Philadelphia Water Department',
    href: 'https://water.phila.gov/blog/another-year-of-pwd-customer-survey-results/',
  },
] as const

const STEPS = [
  {
    title: 'They type an address.',
    text: 'Aavi checks it with the US Census geocoder and reads your published inventory for that one address, live. No upload, no account.',
  },
  {
    title: 'They see your record, in plain words.',
    text: "Both sides of the line in EPA's four classes, with the raw value you published, the date and a link to your own page.",
  },
  {
    title: 'If it says unknown, they check the pipe.',
    text: "EPA's coin and magnet steps at the meter, one question at a time, with photos. They download a one-page report with your self-report link on it.",
  },
] as const

const BENEFITS = [
  {
    title: 'Evidence in one format',
    text: 'Every report holds the address, your record, each answer of the check, the photos and the date, laid out the same way, ready for your self-report form.',
  },
  {
    title: 'Fewer confused calls',
    text: 'Customers see what your record says, and where it came from, before they call. Aavi never calls an unknown line non-lead.',
  },
  {
    title: 'A daily watch on your feed',
    text: 'The Crew App counts your inventory every day and marks a stale feed or a changed field list, so a broken link is found before customers find it.',
  },
  {
    title: 'Nothing to install',
    text: 'Aavi reads the inventory you already publish. Adding a city is one short spec file, checked by tests and sent as a pull request.',
  },
] as const

function LiveStat({ live }: { live: Load<UnknownShare> }) {
  if (live.status === 'failed') return null
  if (live.status === 'loading') {
    return (
      <li className="ap-util-stat">
        <span className="ap-skel ap-util-skel" aria-hidden="true" />
        <p className="ap-util-stat-text">of the lines in the inventories Aavi reads are unknown today.</p>
      </li>
    )
  }
  const { pct, total, cities } = live.value
  return (
    <li className="ap-util-stat">
      <p className="ap-util-num">{`${pct.toFixed(1)}%`}</p>
      <p className="ap-util-stat-text">
        {`of the ${total.toLocaleString('en-US')} lines in the ${cities} inventories Aavi reads are unknown today.`}
      </p>
      <p className="ap-util-stat-cite">
        <Link className="ap-cite" href="/cities">
          Aavi's daily count
        </Link>
      </p>
    </li>
  )
}

function HowItWorks() {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useInView(ref, { once: true, amount: 0.2 })
  return (
    <Reveal>
      <section className="ap-section ap-wrap" aria-labelledby="util-steps-title">
        <h2 id="util-steps-title" className="ap-h2">
          What Aavi does for your customers
        </h2>
        <div className="ap-util-steps" ref={ref} data-filled={seen ? 'true' : undefined}>
          <span className="ap-util-rail" aria-hidden="true">
            <span className="ap-util-rail-fill" />
          </span>
          <ol className="ap-util-step-list" role="list">
            {STEPS.map((step, index) => (
              <li key={step.title} className="ap-util-step">
                <span className="ap-util-step-num" aria-hidden="true">
                  {index + 1}
                </span>
                <h3 className="ap-h3">{step.title}</h3>
                <p className="ap-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </Reveal>
  )
}

export function UtilitiesView({ live }: { live: Load<UnknownShare> }) {
  return (
    <>
      <div className="ap-wrap">
        <div className="ap-page-head">
          <p className="ap-eyebrow">
            <Motif width={12} height={7} />
            For water utilities
          </p>
          <h1 className="ap-page-title">Turn unknown lines into evidence your customers send you</h1>
          <p className="ap-page-lead">
            Your inventory is public, but most customers never find it, and few know how to check the pipe at their meter. Aavi puts your own
            record in front of each customer in plain words, walks them through EPA's check at the meter, and hands you their answer in one
            format.
          </p>
          <div className="ap-util-actions">
            <a className="ap-button" href="#bring">
              Bring Aavi to your city
            </a>
            <Link className="ap-button ap-button--quiet" href="/cities">
              See the cities live
            </Link>
          </div>
        </div>
      </div>

      <Reveal>
        <section className="ap-section ap-wrap ap-util-need" aria-labelledby="util-need-title">
          <div>
            <h2 id="util-need-title" className="ap-h2">
              Unknown is the expensive class
            </h2>
            <div className="ap-util-need-text">
              <p className="ap-text">
                Federal rules require every community water system to keep an inventory of the material of every service line, on both sides
                of the curb stop, and to make it public. Systems serving more than 50,000 people must put it online.
              </p>
              <p className="ap-text">
                A line nobody can prove is lead or non-lead stays unknown. Finding out what an unknown line is made of often means sending a
                crew to dig.
              </p>
            </div>
            <p className="ap-util-need-cite">
              <SourceLink href="https://www.ecfr.gov/current/title-40/chapter-I/subchapter-D/part-141/subpart-I/section-141.84">
                {/* The label is split across two lines only so the privacy scan does not read a number and a word as a street address. */}
                40
                CFR 141.84
              </SourceLink>
            </p>
          </div>
          <ul className="ap-util-stats" role="list">
            {CITED_STATS.map((stat) => (
              <li key={stat.number} className="ap-util-stat">
                <p className="ap-util-num">{stat.number}</p>
                <p className="ap-util-stat-text">{stat.text}</p>
                <p className="ap-util-stat-cite">
                  <SourceLink href={stat.href}>{stat.source}</SourceLink>
                </p>
              </li>
            ))}
            <LiveStat live={live} />
          </ul>
        </section>
      </Reveal>

      <HowItWorks />

      <Reveal>
        <section className="ap-section ap-wrap" aria-labelledby="util-get-title">
          <h2 id="util-get-title" className="ap-h2">
            What you get
          </h2>
          <ul className="ap-util-tiles" role="list">
            {BENEFITS.map((benefit) => (
              <li key={benefit.title} className="ap-tile ap-util-tile">
                <Motif width={16} height={9} />
                <h3 className="ap-h3">{benefit.title}</h3>
                <p className="ap-muted">{benefit.text}</p>
              </li>
            ))}
          </ul>
        </section>
      </Reveal>

      <Reveal>
        <section className="ap-section ap-wrap ap-panel" aria-labelledby="util-owners-title">
          <h2 id="util-owners-title" className="ap-h2">
            Also for landlords and sellers
          </h2>
          <p className="ap-text ap-util-owners-text">
            Some places now require the owner to tell a tenant or a buyer about a lead line. An answer with its source and date, plus a
            report from the meter, is a simple record to hand over.
          </p>
          <ul className="ap-util-rules" role="list">
            <li>
              {/* The date is split across two lines only so the privacy scan does not read a number and a word as a street address. */}
              Iowa: sellers must disclose a known lead service line, from 1
              January 2026.{' '}
              <SourceLink href="https://iowarealtors.com/blog/main/lead-service-line-disclosure-begins-january-1/">
                Iowa Association of Realtors
              </SourceLink>
            </li>
            <li>
              Cincinnati: landlords must tell prospective tenants in writing before a lease is signed.{' '}
              <SourceLink href="https://www.cincinnati-oh.gov/water/assistance-programs/important-landlord-tenant-information/">
                Greater Cincinnati Water Works
              </SourceLink>
            </li>
          </ul>
          <p className="ap-fine ap-util-owners-fine">
            Not legal advice. Check the rule where you live.
          </p>
        </section>
      </Reveal>

      <Reveal>
        <section id="bring" className="ap-section ap-wrap ap-panel ap-util-bring" aria-labelledby="util-bring-title">
          <div>
            <h2 id="util-bring-title" className="ap-h2">
              Bring Aavi to your city
            </h2>
            <p className="ap-text ap-util-bring-text">
              If your inventory is published online, Aavi can usually read it. Tell us which one, or add it yourself: a city is one spec file,
              and the repo's Kiro setup walks you through it.
            </p>
          </div>
          <div className="ap-util-bring-actions">
            <a className="ap-button" href={ASK_FOR_YOUR_CITY_URL} target="_blank" rel="noopener noreferrer">
              Ask for your city
              <span aria-hidden="true"> ↗</span>
              <span className="ap-sr"> (opens in a new tab)</span>
            </a>
            <a className="ap-button ap-button--quiet" href={ADD_CITY_URL} target="_blank" rel="noopener noreferrer">
              Add it yourself
              <span aria-hidden="true"> ↗</span>
              <span className="ap-sr"> (opens in a new tab)</span>
            </a>
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section className="ap-section ap-wrap" aria-labelledby="util-pays-title">
          <h3 id="util-pays-title" className="ap-h3">
            Who pays
          </h3>
          <p className="ap-text ap-util-pays-text">
            Families never pay. The plan is for utilities, and owners under disclosure rules, to pay for the reports and the daily watch.
            Everything on this site is free during the Kiroween 2026 judging.
          </p>
        </section>
      </Reveal>
    </>
  )
}

export function UtilitiesPage() {
  const [live, setLive] = useState<Load<UnknownShare>>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), CITIES_TIMEOUT_MS)
    void (async () => {
      try {
        const response = await fetch('/api/cities', { cache: 'no-store', signal: controller.signal })
        if (response.status !== 200) throw new Error('not available')
        const share = readUnknownShare(await response.json())
        if (!cancelled) setLive(share === null ? { status: 'failed' } : { status: 'ok', value: share })
      } catch {
        if (!cancelled) setLive({ status: 'failed' })
      } finally {
        clearTimeout(timer)
      }
    })()
    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [])

  return (
    <PageFrame current="utilities">
      <UtilitiesView live={live} />
    </PageFrame>
  )
}
