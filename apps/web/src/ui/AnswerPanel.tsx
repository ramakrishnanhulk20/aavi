'use client'

import type { CSSProperties, Ref } from 'react'
import type { AnswerView, PartRow, SideView } from './answerModel'
import { Motif } from './Motif'

export interface AnswerPanelProps {
  view: AnswerView
  onAnother: () => void
  headingRef?: Ref<HTMLHeadingElement>
  sectionRef?: Ref<HTMLElement>
}

function PartRowView({ row }: { row: PartRow }) {
  return (
    <div className="part-row">
      <p className="part-field t-record m-0">{row.field}</p>
      <p className="part-value t-record m-0">
        <span>{row.rawText}</span>
        <span className={`class-chip t-label c-${row.chipColor}`}>{row.chipWord}</span>
      </p>
      <p className="part-note t-note m-0">{row.note}</p>
    </div>
  )
}

function SideCard({ side }: { side: SideView }) {
  return (
    <div className="card">
      <p className="card-label t-label m-0">{side.label}</p>
      <p className={side.classColor ? `side-word c-${side.classColor} m-0` : 'side-word is-empty m-0'}>
        {side.classWord}
        {side.classWordSecond !== undefined && (
          <>
            {' '}
            <span className="side-word-second t-label">{side.classWordSecond}</span>
          </>
        )}
      </p>
      {side.note !== null && <p className="side-note t-note m-0">{side.note}</p>}
      {side.rows.map((row, index) => (
        <PartRowView key={`${index}-${row.field}`} row={row} />
      ))}
    </div>
  )
}

export function AnswerPanel({ view, onAnother, headingRef, sectionRef }: AnswerPanelProps) {
  const secondary = view.classWord.secondary
  // The model's source text ends in an arrow. The link draws its own, so the name is cut here.
  const sourceName = view.source.text.replace(/ ↗$/, '')

  return (
    <section className="answer" ref={sectionRef} aria-labelledby="class-word">
      <div className="answer-grid">
        <div className="answer-main">
          <p className="answer-overline t-label m-0">{view.overline}</p>
          <p className="answer-address t-record m-0">{view.matchedAddress}</p>
          <h2
            id="class-word"
            ref={headingRef}
            tabIndex={-1}
            data-letters={view.classWord.primary.length}
            style={{ '--letters': view.classWord.primary.length } as CSSProperties}
            className={`class-word t-display-class c-${view.classColor} m-0`}
          >
            {view.classWord.primary}
            {secondary !== undefined && (
              <>
                {' '}
                <span className="class-word-second t-label">{secondary}</span>
              </>
            )}
          </h2>
          <p className="answer-statement t-lead-in m-0">{view.statement}</p>
          <p className="answer-meaning t-body m-0">{view.meaning}</p>
          {view.recordsLine !== undefined && <p className="answer-records t-body m-0">{view.recordsLine}</p>}
          <p className="notice t-note m-0">
            <Motif width={12} height={7} />
            <span>{view.notice}</span>
          </p>
          <button type="button" className="btn-secondary" onClick={onAnother}>
            {view.buttonText}
          </button>
        </div>
        <div className="answer-detail">
          {view.wholeLine !== undefined && (
            <div className="card">
              <p className="card-label t-label m-0">{view.wholeLine.label}</p>
              <PartRowView row={view.wholeLine.row} />
            </div>
          )}
          <h3 className="sides-title t-label m-0">{view.sidesTitle}</h3>
          <p className="sides-explainer t-note m-0">{view.sidesExplainer}</p>
          <div className="sides">
            <SideCard side={view.sides[0]} />
            <span className="sides-mark" aria-hidden="true">
              <Motif width={28} height={16} />
            </span>
            <SideCard side={view.sides[1]} />
          </div>
          <dl className="facts m-0">
            <div>
              <dt className="fact-label t-label">{view.source.label}</dt>
              <dd className="fact-value m-0">
                <a className="link-draw" href={view.source.href} target={view.source.target} rel={view.source.rel}>
                  {sourceName}
                  {' '}
                  <span className="arrow" aria-hidden="true">
                    ↗
                  </span>
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </dd>
            </div>
            <div>
              <dt className="fact-label t-label">{view.recordDateLabel}</dt>
              <dd className="fact-value m-0">{view.recordDateText}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  )
}
