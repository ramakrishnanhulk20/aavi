'use client'

import { motion } from 'motion/react'
import type { NonAnswer } from '../client/types'
import { useReducedMotion } from './ReducedMotion'
import { EXTRA_COPY, stateCopy, type StateContext } from './stateCopy'

export interface StateCardProps {
  state: NonAnswer
  context: StateContext
  onChoose: (choice: string) => void
  onFix: () => void
}

interface CardBodyProps extends StateCardProps {
  body: string
}

function ChoiceButton({ choice, onChoose }: { choice: string; onChoose: (choice: string) => void }) {
  return (
    <button type="button" className="choice" onClick={() => onChoose(choice)}>
      {choice}
    </button>
  )
}

function CardBody({ state, body, onChoose, onFix }: CardBodyProps) {
  const paragraph = body === '' ? null : <p className="state-body t-body">{body}</p>

  switch (state.state) {
    case 'confirm-address':
      return (
        <>
          <div className="choices">
            {state.choices.map((choice) => (
              <ChoiceButton key={choice} choice={choice} onChoose={onChoose} />
            ))}
          </div>
          <button type="button" className="text-button" onClick={onFix}>
            {EXTRA_COPY.fixIt}
          </button>
        </>
      )
    case 'more-than-one-address':
      return (
        <>
          <ul className="choices m-0 p-0 list-none" role="list">
            {state.choices.map((choice) => (
              <li key={choice}>
                <ChoiceButton choice={choice} onChoose={onChoose} />
              </li>
            ))}
          </ul>
          {paragraph}
          <button type="button" className="text-button" onClick={onFix}>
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
              <p className="t-note text-ink-3 mt-4 mb-0">{EXTRA_COPY.waterSystems}</p>
              <ul className="state-list m-0 p-0 list-none" role="list">
                {systems.map((w) => (
                  <li key={w.id}>
                    <span className="t-body text-ink">{w.name}</span>
                    <span className="epa-id t-record">{EXTRA_COPY.epaId(w.id)}</span>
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
          <ul className="state-list m-0 p-0 list-none" role="list">
            {state.utilities.map((u) => (
              <li key={u.name + u.publisherPage}>
                {u.publisherPage !== '' ? (
                  <a className="link-draw t-body" href={u.publisherPage} target="_blank" rel="noopener noreferrer">
                    {u.name}
                    {' '}
                    <span className="arrow" aria-hidden="true">
                      ↗
                    </span>
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <span className="t-body text-ink">{u.name}</span>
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

export function StateCard({ state, context, onChoose, onFix }: StateCardProps) {
  const { title, body } = stateCopy(state, context)
  const reduced = useReducedMotion()

  // Home wraps the card in AnimatePresence, which is what lets the exit below play.
  return (
    <motion.section
      className="state-card"
      aria-labelledby="state-title"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      transition={{ duration: reduced ? 0.2 : 0.4, ease: [0.16, 1, 0.3, 1] }}
    >
      <div role="status" aria-live="polite" aria-atomic="true">
        <h2 id="state-title" className="state-title t-title m-0">
          {title}
        </h2>
      </div>
      <CardBody state={state} context={context} body={body} onChoose={onChoose} onFix={onFix} />
    </motion.section>
  )
}
