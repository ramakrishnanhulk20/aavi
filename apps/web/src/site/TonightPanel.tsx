'use client'

import { useRouter } from 'next/navigation'
import type { AnswerBody, CitiesBody } from '../client/types'
import { WORD, buildAnswerView } from '../ui/answerModel'
import type { Load } from '../ui/countModel'
import { formatDay } from '../ui/dayText'
import { Motif } from '../ui/Motif'
import { EPA_STEPS } from './guide/epaSteps'
import { clearHandoff, writeHandoff, type MeterHandoff } from './guide/handoff'
import type { Offer, UtilityGuide, UtilityOffer } from './guide/types'
import { UTILITY_GUIDES } from './guide/utilities'
import { Reveal } from './Reveal'
import { SourceLink } from './SourceLink'
import './tonight.css'

const OFFER_TAG: Readonly<Record<Offer, { className: string; text: string }>> = {
  yes: { className: 'ap-tag ap-tag--ok', text: 'Offered' },
  ask: { className: 'ap-tag ap-tag--warn', text: 'Ask them' },
  no: { className: 'ap-tag ap-tag--quiet', text: 'Not offered' },
  'not-found': { className: 'ap-tag ap-tag--quiet', text: 'Not on their pages' },
}

const OFFER_ROWS = [
  { label: 'Free water test', field: 'testKit' },
  { label: 'Filters', field: 'filters' },
  { label: 'Pipe replacement', field: 'replacement' },
  { label: 'Tell them what your pipe is', field: 'selfReport' },
] as const

function ctaTitle(answer: AnswerBody | null): string {
  if (answer === null) return 'Check the pipe at your meter in two minutes.'
  if (answer.class === 'unknown') return 'Your record says unknown. Find out yourself in two minutes.'
  return 'Want to see the pipe for yourself?'
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

// What the meter page needs to carry the answer over: the words the answer card shows, and the date text it shows.
export function handoffFor(answer: AnswerBody, guide: UtilityGuide | undefined, lookedUpAt: string): MeterHandoff {
  const word = WORD[answer.class]
  return {
    matchedAddress: answer.matchedAddress,
    sourceKey: answer.source,
    utility: guide?.utility ?? answer.sourceName,
    recordClass: answer.class,
    recordWords: word.secondary === undefined ? word.primary : `${word.primary} ${word.secondary}`,
    recordDate: buildAnswerView(answer).recordDateText,
    sourceUrl: answer.sourceUrl,
    lookedUpAt,
  }
}

// A source key comes from a server reply, so it is looked up as an own key only: a name like "constructor" must not
// reach the guide table's inherited properties.
function guideOf(answer: AnswerBody | null): UtilityGuide | undefined {
  if (answer === null) return undefined
  return Object.hasOwn(UTILITY_GUIDES, answer.source) ? UTILITY_GUIDES[answer.source] : undefined
}

// Keeps the answer for the meter page, or drops any earlier one when there is no answer to keep.
export function checkPipeHandoff(answer: AnswerBody | null, now: string): void {
  if (answer === null) {
    clearHandoff()
    return
  }
  writeHandoff(handoffFor(answer, guideOf(answer), now))
}

// SourceLink has no title prop, and the quote has to sit on the link itself, so this repeats its markup.
function EpaLink({ href, quote }: { href: string; quote: string }) {
  return (
    <a className="ap-cite" href={href} title={quote} target="_blank" rel="noopener noreferrer">
      EPA
      <span aria-hidden="true"> ↗</span>
      <span className="ap-sr"> (opens in a new tab)</span>
    </a>
  )
}

function LeadPageButton({ utility, href }: { utility: string; href: string }) {
  return (
    <a className="ap-button ap-button--quiet ap-tonight-lead-page" href={href} target="_blank" rel="noopener noreferrer">
      Open {utility}'s lead page
      <span aria-hidden="true"> ↗</span>
      <span className="ap-sr"> (opens in a new tab)</span>
    </a>
  )
}

function OfferRow({ label, offer }: { label: string; offer: UtilityOffer }) {
  const tag = OFFER_TAG[offer.offer]
  return (
    <li className="ap-tonight-row">
      <div className="ap-tonight-row-head">
        <p className="ap-tonight-label">{label}</p>
        <span className={tag.className}>{tag.text}</span>
      </div>
      {offer.quote !== null && (
        <>
          <blockquote className="ap-tonight-quote">
            <p>"{offer.quote}"</p>
          </blockquote>
          {offer.url !== null && (
            <SourceLink className="ap-tonight-quote-link" href={offer.url}>
              {hostOf(offer.url)}
            </SourceLink>
          )}
        </>
      )}
    </li>
  )
}

function UtilityPanel({ answer, guide }: { answer: AnswerBody; guide: UtilityGuide | undefined }) {
  if (guide === undefined) {
    return (
      <div className="ap-panel ap-tonight-utility">
        <p className="ap-fine ap-tonight-kicker">From your utility</p>
        <h3 className="ap-h3 ap-tonight-name">{answer.sourceName}</h3>
        <LeadPageButton utility={answer.sourceName} href={answer.sourceUrl} />
      </div>
    )
  }
  const phoneDigits = guide.phone === null ? '' : guide.phone.replace(/\D/g, '')
  return (
    <div className="ap-panel ap-tonight-utility">
      <p className="ap-fine ap-tonight-kicker">From your utility</p>
      <h3 className="ap-h3 ap-tonight-name">{guide.utility}</h3>
      <p className="ap-fine ap-tonight-checked">
        Checked on {formatDay(guide.checkedOn)}, from the utility's own pages. Programs change: confirm with the utility.
      </p>
      {guide.unread ? (
        <p className="ap-text ap-tonight-unread">
          We could not read {guide.utility}'s pages when we checked on {formatDay(guide.checkedOn)}: its site turned
          our reader away. Open its lead page in your browser, or call the utility.
        </p>
      ) : (
        <ul className="ap-tonight-rows" role="list">
          {OFFER_ROWS.map((row) => (
            <OfferRow key={row.field} label={row.label} offer={guide[row.field]} />
          ))}
          {guide.phone !== null && (
            <li className="ap-tonight-row">
              <div className="ap-tonight-row-head">
                <p className="ap-tonight-label">Call</p>
                <a className="ap-cite ap-tonight-call" href={`tel:${phoneDigits}`}>
                  {guide.phone}
                </a>
              </div>
            </li>
          )}
        </ul>
      )}
      <LeadPageButton utility={guide.utility} href={guide.leadPage} />
    </div>
  )
}

// The panel reads only the answer. `cities` is part of the agreed signature and is not needed for the words
// shown here, because the answer already carries its own source name.
export function TonightPanel({ answer }: { answer: AnswerBody | null; cities: Load<CitiesBody> }) {
  const router = useRouter()
  const guide = guideOf(answer)

  const checkPipe = () => {
    checkPipeHandoff(answer, new Date().toISOString())
    router.push('/meter')
  }

  return (
    <Reveal delay={answer === null ? 0 : 0.2}>
      <section className="ap-tonight ap-wrap" aria-labelledby="tonight-title">
        <div>
          <p className="ap-eyebrow">
            <Motif width={12} height={7} />
            Tonight
          </p>
          <h2 id="tonight-title" className="ap-h2 ap-tonight-title">
            What you can do tonight
          </h2>
          <p className="ap-muted ap-tonight-lede">These steps lower lead from any pipe. They come from EPA.</p>
          <ol className="ap-tonight-steps" role="list">
            {EPA_STEPS.map((step, index) => (
              <li key={step.id} className="ap-tonight-step">
                <span className="ap-tonight-num" aria-hidden="true">
                  {index + 1}
                </span>
                <div>
                  <p className="ap-tonight-text">{step.text}</p>
                  <EpaLink href={step.url} quote={step.quote} />
                </div>
              </li>
            ))}
          </ol>
        </div>
        {answer !== null && <UtilityPanel answer={answer} guide={guide} />}
        <div className="ap-tonight-cta">
          <div className="ap-tonight-cta-text">
            <p className="ap-h3">{ctaTitle(answer)}</p>
            <p className="ap-muted">
              EPA's coin and magnet check at the water meter, one question at a time. You get a one-page report to send
              to your utility.
            </p>
          </div>
          <button type="button" className="ap-button" onClick={checkPipe}>
            Check your pipe
          </button>
        </div>
      </section>
    </Reveal>
  )
}
