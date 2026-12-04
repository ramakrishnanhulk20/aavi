'use client'

import { motion } from 'motion/react'
import type { Ref } from 'react'
import type { AnswerView, PartRow, SideView } from '../ui/answerModel'
import { Motif } from '../ui/Motif'

// The same curve as --ap-ease, which a motion transition cannot read from CSS.
const EASE = [0.16, 1, 0.3, 1] as const

export interface AnswerCardProps {
  view: AnswerView
  reducedMotion: boolean
  onAnother: () => void
  headingRef: Ref<HTMLHeadingElement>
}

function PartRowView({ row }: { row: PartRow }) {
  return (
    <div className="ap-part">
      <p className="ap-part__field">{row.field}</p>
      <p className="ap-part__value">
        <span>{row.rawText}</span>
        <span className={`ap-chip ap-tone-${row.chipColor}`}>{row.chipWord}</span>
      </p>
      <p className="ap-part__note">{row.note}</p>
    </div>
  )
}

function SideCard({ side }: { side: SideView }) {
  return (
    <div className="ap-card">
      <p className="ap-card__label">{side.label}</p>
      <p className={side.classColor === null ? 'ap-side-word' : `ap-side-word ap-tone-${side.classColor}`}>
        {side.classWord}
        {side.classWordSecond !== undefined && (
          <>
            {' '}
            <span className="ap-side-word__second">{side.classWordSecond}</span>
          </>
        )}
      </p>
      {side.note !== null && <p className="ap-side-note">{side.note}</p>}
      {side.rows.map((row, index) => (
        <PartRowView key={`${index}-${row.field}`} row={row} />
      ))}
    </div>
  )
}

export function AnswerCard({ view, reducedMotion, onAnother, headingRef }: AnswerCardProps) {
  const secondary = view.classWord.secondary
  // The model's source text ends in an arrow. The link draws its own, so the name is cut here.
  const sourceName = view.source.text.replace(/ ↗$/, '')

  return (
    <motion.section
      className="ap-answer"
      aria-labelledby="class-word"
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0.2, ease: EASE } : { duration: 0.5, delay: 1.5, ease: EASE }}
    >
      <div className="ap-answer__grid">
        <div className="ap-answer__main">
          <p className="ap-overline">{view.overline}</p>
          <p className="ap-matched">{view.matchedAddress}</p>
          <h2 id="class-word" ref={headingRef} tabIndex={-1} className={`ap-class-word ap-tone-${view.classColor}`}>
            {view.classWord.primary}
            {secondary !== undefined && (
              <>
                {' '}
                <span className="ap-class-word__second">{secondary}</span>
              </>
            )}
          </h2>
          <p className="ap-statement">{view.statement}</p>
          <p className="ap-meaning">{view.meaning}</p>
          {view.recordsLine !== undefined && <p className="ap-records">{view.recordsLine}</p>}
          <p className="ap-answer-notice">
            <Motif width={14} height={8} className="ap-answer-notice__mark" />
            <span>{view.notice}</span>
          </p>
          <button type="button" className="ap-btn-secondary" onClick={onAnother}>
            {view.buttonText}
          </button>
        </div>
        <div className="ap-answer__detail">
          {view.wholeLine !== undefined && (
            <div className="ap-card ap-card--whole">
              <p className="ap-card__label">{view.wholeLine.label}</p>
              <PartRowView row={view.wholeLine.row} />
            </div>
          )}
          <h3 className="ap-sides-title">{view.sidesTitle}</h3>
          <p className="ap-sides-explainer">{view.sidesExplainer}</p>
          <div className="ap-sides">
            <SideCard side={view.sides[0]} />
            <SideCard side={view.sides[1]} />
          </div>
          <dl className="ap-facts">
            <div>
              <dt className="ap-fact-label">{view.source.label}</dt>
              <dd className="ap-fact-value">
                <a className="ap-link" href={view.source.href} target={view.source.target} rel={view.source.rel}>
                  {sourceName}{' '}
                  <span className="ap-link__arrow" aria-hidden="true">
                    ↗
                  </span>
                  <span className="ap-sr-only"> (opens in a new tab)</span>
                </a>
              </dd>
            </div>
            <div>
              <dt className="ap-fact-label">{view.recordDateLabel}</dt>
              <dd className="ap-fact-value">{view.recordDateText}</dd>
            </div>
          </dl>
        </div>
      </div>
    </motion.section>
  )
}
