'use client'

import { motion } from 'motion/react'
import type { NonAnswer } from '../client/types'
import { EXTRA_COPY, stateCopy, type StateContext } from '../ui/stateCopy'

// The same curve as --ap-ease, which a motion transition cannot read from CSS.
const EASE = [0.16, 1, 0.3, 1] as const

export interface NoticePanelProps {
  state: NonAnswer
  context: StateContext
  reducedMotion: boolean
  onChoose: (choice: string) => void
  onFix: () => void
}

interface BodyProps {
  state: NonAnswer
  body: string
  onChoose: (choice: string) => void
  onFix: () => void
}

function ChoiceButton({ choice, onChoose }: { choice: string; onChoose: (choice: string) => void }) {
  return (
    <button type="button" className="ap-choice" onClick={() => onChoose(choice)}>
      {choice}
    </button>
  )
}

function NoticeBody({ state, body, onChoose, onFix }: BodyProps) {
  const paragraph = body === '' ? null : <p className="ap-notice__body">{body}</p>

  switch (state.state) {
    case 'confirm-address':
      return (
        <>
          <div className="ap-choices">
            {state.choices.map((choice) => (
              <ChoiceButton key={choice} choice={choice} onChoose={onChoose} />
            ))}
          </div>
          <button type="button" className="ap-text-button" onClick={onFix}>
            {EXTRA_COPY.fixIt}
          </button>
        </>
      )
    case 'more-than-one-address':
      return (
        <>
          <ul className="ap-choices" role="list">
            {state.choices.map((choice) => (
              <li key={choice}>
                <ChoiceButton choice={choice} onChoose={onChoose} />
              </li>
            ))}
          </ul>
          {paragraph}
          <button type="button" className="ap-text-button" onClick={onFix}>
            {EXTRA_COPY.noneOfThese}
          </button>
        </>
      )
    case 'not-covered': {
      const systems = state.waterSystems ?? []
      return (
        <>
          {paragraph}
          {systems.length > 0 && (
            <>
              <p className="ap-notice__body">{EXTRA_COPY.waterSystems}</p>
              <ul className="ap-notice__list" role="list">
                {systems.map((w) => (
                  <li key={w.id}>
                    <span>{w.name}</span>
                    <span className="ap-notice__epa">{EXTRA_COPY.epaId(w.id)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )
    }
    case 'could-not-confirm-utility':
      return (
        <>
          {paragraph}
          <ul className="ap-notice__list" role="list">
            {state.utilities.map((u) => (
              <li key={u.name + u.publisherPage}>
                {u.publisherPage !== '' ? (
                  <a className="ap-link" href={u.publisherPage} target="_blank" rel="noopener noreferrer">
                    {u.name}{' '}
                    <span className="ap-link__arrow" aria-hidden="true">
                      ↗
                    </span>
                    <span className="ap-sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <span>{u.name}</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )
    default:
      return paragraph
  }
}

export function NoticePanel({ state, context, reducedMotion, onChoose, onFix }: NoticePanelProps) {
  const { title, body } = stateCopy(state, context)

  // The window wraps this in AnimatePresence, which is what lets the exit below play.
  return (
    <motion.section
      className="ap-notice"
      aria-labelledby="state-title"
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      transition={{ duration: reducedMotion ? 0.2 : 0.4, ease: EASE }}
    >
      <div role="status" aria-live="polite" aria-atomic="true">
        <h2 id="state-title" className="ap-notice__title">
          {title}
        </h2>
      </div>
      <NoticeBody state={state} body={body} onChoose={onChoose} onFix={onFix} />
    </motion.section>
  )
}
