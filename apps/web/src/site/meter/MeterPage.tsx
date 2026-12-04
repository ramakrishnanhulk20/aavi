'use client'

import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { networkSource } from '../../client/networkSource'
import type { CitiesBody } from '../../client/types'
import type { Load } from '../../ui/countModel'
import { Motif } from '../../ui/Motif'
import { useReducedMotion } from '../../ui/ReducedMotion'
import { MAX_ADDRESS_CHARS } from '../addressLimit'
import { CLASS_TONE } from '../classWords'
import { clearHandoff, readHandoff, type MeterHandoff } from '../guide/handoff'
import type { UtilityGuide } from '../guide/types'
import { UTILITY_GUIDES } from '../guide/utilities'
import { PageFrame } from '../PageFrame'
import { Reveal } from '../Reveal'
import { SourceLink } from '../SourceLink'
import './meter.css'
import {
  EPA_GUIDE_URL,
  FINDINGS,
  PAGE_COPY,
  RESULT_COPY,
  SKIP_PHOTOS_TEXT,
  START_COPY,
  STEP_COPY,
  STEP_NAMES,
} from './meterCopy'
import {
  STEP_ORDER,
  clearAfter,
  comparisonLine,
  finding,
  findingSentence,
  localDay,
  nextStep,
  previousStep,
  railStates,
  recordDateLine,
  stepNumber,
  type Answers,
  type Finding,
  type ReportInput,
  type StepId,
} from './meterModel'
import { MAX_PHOTOS, PhotoPicker, type PhotoItem } from './PhotoPicker'
import type { PhotoData } from './photos'

const EASE = [0.16, 1, 0.3, 1] as const

// The key comes from a server reply or the select, so it is checked as an own key before it indexes the table.
function guideFor(key: string | null): UtilityGuide | null {
  if (key === null || !Object.hasOwn(UTILITY_GUIDES, key)) return null
  return UTILITY_GUIDES[key] ?? null
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function ExternalButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="ap-button ap-button--quiet" href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span aria-hidden="true">↗</span>
      <span className="ap-sr"> (opens in a new tab)</span>
    </a>
  )
}

export function MeterPage() {
  return (
    <PageFrame current="meter">
      <div className="ap-wrap">
        <header className="ap-page-head">
          <p className="ap-eyebrow">
            <Motif width={12} height={7} />
            {PAGE_COPY.eyebrow}
          </p>
          <h1 className="ap-page-title">{PAGE_COPY.title}</h1>
          <p className="ap-page-lead">{PAGE_COPY.lead}</p>
        </header>
        <MeterCheck />
      </div>
    </PageFrame>
  )
}

// The step swap. The old step is made inert while it fades out so a second tap cannot reach it.
function StepSlot({ reduced, children }: { reduced: boolean; children: ReactNode }) {
  const present = useIsPresent()
  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, x: 12 }}
      animate={
        reduced
          ? { opacity: 1, transition: { duration: 0.2 } }
          : { opacity: 1, x: 0, transition: { duration: 0.26, ease: EASE } }
      }
      exit={
        reduced
          ? { opacity: 0, transition: { duration: 0.2 } }
          : { opacity: 0, x: -12, transition: { duration: 0.16 } }
      }
      inert={present ? undefined : true}
    >
      {children}
    </motion.div>
  )
}

// A screen reader user lands on the new question, but the first step does not take focus on page load.
// A tap low on a long step can leave the next heading above the screen or under the sticky header, so it is
// brought back to just below the header (the gap is the heading's scroll-margin-top in meter.css).
function StepHeading({ focus, children }: { focus: boolean; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const heading = ref.current
    if (!focus || heading === null) return
    heading.focus({ preventScroll: true })
    const clearance = parseFloat(getComputedStyle(heading).scrollMarginTop) || 0
    const top = heading.getBoundingClientRect().top
    if (top < clearance || top > window.innerHeight * 0.6) heading.scrollIntoView({ block: 'start' })
  }, [])
  return (
    <h2 ref={ref} tabIndex={-1} className="ap-h2 ap-meter-heading">
      {children}
    </h2>
  )
}

function AnswerButton({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button type="button" className="ap-meter-answer" onClick={onClick}>
      <span>{text}</span>
      <span className="ap-meter-answer-arrow" aria-hidden="true">
        →
      </span>
    </button>
  )
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="ap-meter-text-button ap-meter-back" onClick={onClick}>
      <span aria-hidden="true">←</span>
      {PAGE_COPY.back}
    </button>
  )
}

function StartBody({
  focus,
  handoff,
  address,
  pick,
  cities,
  onAddress,
  onPick,
  onClear,
  onStart,
}: {
  focus: boolean
  handoff: MeterHandoff | null | undefined
  address: string
  pick: string
  cities: Load<CitiesBody>
  onAddress: (value: string) => void
  onPick: (value: string) => void
  onClear: () => void
  onStart: () => void
}) {
  const copy = STEP_COPY.start
  return (
    <>
      <StepHeading focus={focus}>{copy.question}</StepHeading>
      <div className="ap-meter-start">
        {handoff === undefined ? (
          <div className="ap-skel ap-meter-slot" aria-hidden="true" />
        ) : handoff !== null ? (
          <div>
            <div className="ap-tile ap-meter-handoff">
              <p className="ap-fine">{START_COPY.yourAddress}</p>
              <p className="ap-mono ap-meter-address">{handoff.matchedAddress}</p>
              <p className="ap-fine">
                <span className={`ap-tag ap-tag--${CLASS_TONE[handoff.recordClass]}`}>Record says {handoff.recordWords}</span>
              </p>
              <p className="ap-fine">{handoff.utility}</p>
              <p className="ap-fine">{recordDateLine(handoff.recordDate)}</p>
            </div>
            <button type="button" className="ap-meter-text-button" onClick={onClear}>
              {START_COPY.clearHandoff}
            </button>
          </div>
        ) : (
          <>
            <div className="ap-meter-field">
              <label className="ap-meter-label" htmlFor="meter-address">
                {START_COPY.addressLabel}
              </label>
              <input
                id="meter-address"
                className="ap-meter-input"
                type="text"
                autoComplete="street-address"
                maxLength={MAX_ADDRESS_CHARS}
                value={address}
                onChange={(event) => onAddress(event.target.value)}
              />
            </div>
            <div className="ap-meter-field">
              <label className="ap-meter-label" htmlFor="meter-utility">
                {START_COPY.utilityLabel}
              </label>
              <select id="meter-utility" className="ap-meter-select" value={pick} onChange={(event) => onPick(event.target.value)}>
                <option value="unknown">{START_COPY.utilityUnknown}</option>
                {cities.status === 'ok'
                  ? cities.value.cities.map((city) => (
                      <option key={city.key} value={city.key}>
                        {city.name}
                      </option>
                    ))
                  : null}
                <option value="other">{START_COPY.utilityOther}</option>
              </select>
            </div>
          </>
        )}
        <p className="ap-text">{START_COPY.need}</p>
        <div className="ap-meter-careful">
          <span className="ap-tag ap-tag--warn">{START_COPY.careful}</span>
          <p className="ap-muted">{START_COPY.safety}</p>
        </div>
        <p className="ap-fine">{START_COPY.stays}</p>
      </div>
      <div className="ap-meter-answers">
        {copy.options.map((option) => (
          <AnswerButton key={option.value} text={option.text} onClick={onStart} />
        ))}
      </div>
    </>
  )
}

function QuestionBody({
  step,
  focus,
  onChoose,
}: {
  step: Exclude<StepId, 'start' | 'photos' | 'result'>
  focus: boolean
  onChoose: (value: string) => void
}) {
  const copy = STEP_COPY[step]
  return (
    <>
      <StepHeading focus={focus}>{copy.question}</StepHeading>
      {copy.help === null ? null : <p className="ap-text ap-meter-help">{copy.help}</p>}
      <div className="ap-meter-answers">
        {copy.options.map((option) => (
          <AnswerButton key={option.value} text={option.text} onClick={() => onChoose(option.value)} />
        ))}
      </div>
    </>
  )
}

function PhotosBody({
  focus,
  photos,
  onAdd,
  onRemove,
  onContinue,
}: {
  focus: boolean
  photos: readonly PhotoItem[]
  onAdd: (photo: PhotoData) => void
  onRemove: (id: number) => void
  onContinue: () => void
}) {
  const copy = STEP_COPY.photos
  return (
    <>
      <StepHeading focus={focus}>{copy.question}</StepHeading>
      {copy.help === null ? null : <p className="ap-text ap-meter-help">{copy.help}</p>}
      <PhotoPicker photos={photos} onAdd={onAdd} onRemove={onRemove} />
      <div className="ap-meter-answers">
        {copy.options.map((option) => (
          <AnswerButton key={option.value} text={option.text} onClick={onContinue} />
        ))}
        {photos.length === 0 ? <AnswerButton text={SKIP_PHOTOS_TEXT} onClick={onContinue} /> : null}
      </div>
    </>
  )
}

function SendTo({ guide, formUrl }: { guide: UtilityGuide | null; formUrl: string | null }) {
  if (guide === null || formUrl === null) {
    return (
      <div className="ap-panel ap-meter-send">
        <h3 className="ap-h3">{RESULT_COPY.sendToGeneric}</h3>
        <p className="ap-muted">{RESULT_COPY.sendToHelp}</p>
      </div>
    )
  }
  const quote = guide.selfReport.quote
  return (
    <div className="ap-panel ap-meter-send">
      <h3 className="ap-h3">{RESULT_COPY.sendTo(guide.utility)}</h3>
      {quote === null ? null : (
        <blockquote className="ap-meter-quote">
          <p>
            {'“'}
            {quote}
            {'”'}
          </p>
          <SourceLink href={formUrl} className="ap-meter-quote-link">
            {hostOf(formUrl)}
          </SourceLink>
        </blockquote>
      )}
      <ExternalButton href={formUrl}>{RESULT_COPY.openForm}</ExternalButton>
      {guide.phone === null ? null : (
        <p className="ap-muted ap-meter-call">
          Call{' '}
          <a className="ap-meter-tel" href={`tel:${guide.phone.replace(/\D/g, '')}`}>
            {guide.phone}
          </a>
        </p>
      )}
    </div>
  )
}

function ResultBody({
  focus,
  found,
  handoff,
  guide,
  formUrl,
  busy,
  failed,
  onDownload,
  onStartOver,
}: {
  focus: boolean
  found: Finding
  handoff: MeterHandoff | null
  guide: UtilityGuide | null
  formUrl: string | null
  busy: boolean
  failed: boolean
  onDownload: () => void
  onStartOver: () => void
}) {
  const copy = FINDINGS[found]
  return (
    <>
      <StepHeading focus={focus}>{RESULT_COPY.resultHeading}</StepHeading>
      <p className={`ap-meter-finding ap-meter-finding--${copy.tone}`}>{copy.word}</p>
      {copy.paragraphs.map((paragraph) => (
        <p key={paragraph} className="ap-text">
          {paragraph}
        </p>
      ))}
      {copy.epa ? (
        <p className="ap-meter-epa">
          <SourceLink href={EPA_GUIDE_URL}>{RESULT_COPY.epaLink}</SourceLink>
        </p>
      ) : null}
      <p className="ap-muted ap-meter-limits">{RESULT_COPY.limits}</p>
      {handoff === null ? null : (
        <div className="ap-tile ap-meter-compare">
          <p className="ap-text">
            {RESULT_COPY.recordSays(handoff.recordWords)} {RESULT_COPY.checkSays(findingSentence(found))}
          </p>
          <p className="ap-muted">{comparisonLine(handoff.recordClass, found)}</p>
        </div>
      )}
      <SendTo guide={guide} formUrl={formUrl} />
      <div className="ap-meter-actions">
        <button type="button" className="ap-button" disabled={busy} onClick={onDownload}>
          {busy ? RESULT_COPY.downloading : RESULT_COPY.download}
        </button>
        <button type="button" className="ap-button ap-button--quiet" onClick={onStartOver}>
          {RESULT_COPY.startOver}
        </button>
      </div>
      {failed ? (
        <p className="ap-fine ap-meter-failed" role="alert">
          {RESULT_COPY.reportFailed}
        </p>
      ) : null}
      <p className="ap-fine ap-meter-kept">{RESULT_COPY.kept}</p>
    </>
  )
}

function MeterCheck() {
  const reduced = useReducedMotion()
  const [step, setStep] = useState<StepId>('start')
  const [answers, setAnswers] = useState<Answers>({})
  // False until the first step change, so the page load does not pull focus into the card.
  const [moved, setMoved] = useState(false)
  // undefined until the hand-off has been read after mount, so the server render and the first browser render match.
  const [handoff, setHandoff] = useState<MeterHandoff | null | undefined>(undefined)
  const [address, setAddress] = useState('')
  const [pick, setPick] = useState('unknown')
  const [cities, setCities] = useState<Load<CitiesBody>>({ status: 'loading' })
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const photoId = useRef(0)
  const photosRef = useRef(photos)
  const citiesStarted = useRef(false)

  useEffect(() => {
    setHandoff(readHandoff())
  }, [])

  // React StrictMode runs mount effects twice in development. The flag keeps the second run from asking again.
  useEffect(() => {
    if (citiesStarted.current) return
    citiesStarted.current = true
    networkSource.cities().then(
      (value) => setCities({ status: 'ok', value }),
      () => setCities({ status: 'failed' }),
    )
  }, [])

  useEffect(() => {
    photosRef.current = photos
  })

  useEffect(
    () => () => {
      for (const photo of photosRef.current) URL.revokeObjectURL(photo.url)
    },
    [],
  )

  const go = useCallback((next: StepId) => {
    setMoved(true)
    setStep(next)
  }, [])

  const choose = (value: string) => {
    if (step === 'result') return
    if (step === 'start' || step === 'photos') {
      go(nextStep(step, answers))
      return
    }
    const updated: Answers = { ...clearAfter(step, answers), [step]: value }
    setAnswers(updated)
    go(nextStep(step, updated))
  }

  const back = () => {
    const before = previousStep(step, answers)
    if (before !== null) go(before)
  }

  const addPhoto = (photo: PhotoData) => {
    const id = ++photoId.current
    setPhotos((current) => (current.length >= MAX_PHOTOS ? current : [...current, { ...photo, id }]))
  }

  const removePhoto = (id: number) => {
    const gone = photos.find((photo) => photo.id === id)
    if (gone !== undefined) URL.revokeObjectURL(gone.url)
    setPhotos((current) => current.filter((photo) => photo.id !== id))
  }

  const startOver = () => {
    for (const photo of photos) URL.revokeObjectURL(photo.url)
    setPhotos([])
    setAnswers({})
    setFailed(false)
    go('start')
  }

  const clearSavedAddress = () => {
    clearHandoff()
    setHandoff(null)
  }

  const found = finding(answers)
  const handoffValue = handoff ?? null
  const pickedKey = pick === 'unknown' || pick === 'other' ? null : pick
  const guide = guideFor(handoffValue !== null ? handoffValue.sourceKey : pickedKey)
  const formUrl = guide !== null && guide.selfReport.offer === 'yes' ? guide.selfReport.url : null
  const pickedName =
    pickedKey !== null && cities.status === 'ok' ? (cities.value.cities.find((city) => city.key === pickedKey)?.name ?? null) : null
  const typedAddress = address.trim() === '' ? null : address.trim()

  const download = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const report = await import('./report')
      const input: ReportInput = {
        date: localDay(new Date()),
        address: handoffValue !== null ? handoffValue.matchedAddress : typedAddress,
        utility: handoffValue !== null ? handoffValue.utility : pickedName,
        handoff: handoffValue,
        answers,
        // The result step is only reached with a decided finding. "Not clear" is the cautious fallback.
        finding: found ?? 'unclear',
        sendTo: guide !== null && formUrl !== null ? { url: formUrl, phone: guide.phone } : { url: null, phone: null },
      }
      const bytes = await report.buildReport(
        input,
        photos.map((photo) => photo.bytes),
      )
      report.saveReport(bytes, report.reportFileName(input.date))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const states = railStates(step, answers)
  const number = stepNumber(step)
  const canGoBack = previousStep(step, answers) !== null

  let body: ReactNode
  if (step === 'start') {
    body = (
      <StartBody
        focus={moved}
        handoff={handoff}
        address={address}
        pick={pick}
        cities={cities}
        onAddress={setAddress}
        onPick={setPick}
        onClear={clearSavedAddress}
        onStart={() => choose('start')}
      />
    )
  } else if (step === 'photos') {
    body = (
      <PhotosBody focus={moved} photos={photos} onAdd={addPhoto} onRemove={removePhoto} onContinue={() => choose('continue')} />
    )
  } else if (step === 'result') {
    body = (
      <ResultBody
        focus={moved}
        found={found ?? 'unclear'}
        handoff={handoffValue}
        guide={guide}
        formUrl={formUrl}
        busy={busy}
        failed={failed}
        onDownload={download}
        onStartOver={startOver}
      />
    )
  } else {
    body = <QuestionBody step={step} focus={moved} onChoose={choose} />
  }

  return (
    <Reveal className="ap-section ap-meter">
      <div className="ap-meter-rail-col">
        <nav aria-label="Progress">
          <ol className="ap-meter-rail">
            {STEP_ORDER.map((id) => (
              <li
                key={id}
                className="ap-meter-rail-item"
                data-state={states[id]}
                aria-current={states[id] === 'current' ? 'step' : undefined}
              >
                <span className="ap-meter-dot" aria-hidden="true" />
                <span className="ap-meter-rail-name">{STEP_NAMES[id]}</span>
              </li>
            ))}
          </ol>
        </nav>
      </div>
      <div className="ap-meter-main">
        <div className="ap-meter-bar">
          <p className="ap-fine">
            Step {number} of {STEP_ORDER.length}
          </p>
          <div className="ap-meter-track" aria-hidden="true">
            <div className="ap-meter-fill" style={{ width: `${(number / STEP_ORDER.length) * 100}%` }} />
          </div>
        </div>
        <div className="ap-panel ap-meter-card">
          <AnimatePresence mode="wait" initial={false}>
            <StepSlot key={step} reduced={reduced}>
              {canGoBack ? <BackButton onClick={back} /> : null}
              {body}
            </StepSlot>
          </AnimatePresence>
        </div>
      </div>
    </Reveal>
  )
}
