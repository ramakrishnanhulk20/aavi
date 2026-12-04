'use client'

import { AnimatePresence, motion } from 'motion/react'
import { STATUS_LINE } from '../ui/homeState'
import { AnswerCard } from './AnswerCard'
import { NoticePanel } from './NoticePanel'
import { PipeDiagram } from './PipeDiagram'
import type { RecordWindowProps, WindowScreen } from './windowTypes'
import './window.css'

// The same curve as --ap-ease, which a motion transition cannot read from CSS.
const EASE = [0.16, 1, 0.3, 1] as const

const IDLE_CAPTION = 'Look up an address and the record for each side of this pipe shows here.'
const BUSY_CAPTION = 'Reading the record.'

function pillFor(screen: WindowScreen): { text: string; dotClass: string } {
  switch (screen.kind) {
    case 'idle':
      return { text: 'Waiting for an address', dotClass: 'ap-pill__dot' }
    case 'busy':
      return { text: 'Reading the record', dotClass: 'ap-pill__dot ap-pill__dot--busy' }
    case 'answer':
      return { text: "From the utility's record", dotClass: `ap-pill__dot ap-tone-${screen.view.classColor}` }
    case 'notice':
      return { text: 'No answer to show', dotClass: 'ap-pill__dot' }
  }
}

function captionFor(screen: WindowScreen): string {
  switch (screen.kind) {
    case 'idle':
      return IDLE_CAPTION
    case 'busy':
      return screen.showStatus ? STATUS_LINE : BUSY_CAPTION
    default:
      return ''
  }
}

export function RecordWindow({
  screen,
  reducedMotion,
  onChoose,
  onFix,
  onAnother,
  headingRef,
  windowRef,
}: RecordWindowProps) {
  const pill = pillFor(screen)

  return (
    <motion.section
      id="record"
      ref={windowRef}
      aria-label="Service line record"
      className="ap-stage"
      data-motion={reducedMotion ? 'reduced' : 'full'}
      initial={{ opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: reducedMotion ? 0.2 : 0.8, ease: EASE }}
    >
      <div className="ap-window">
        <div className="ap-window__bar">
          <div className="ap-window__left">
            <span className="ap-window__lights" aria-hidden="true">
              <span className="ap-window__light" />
              <span className="ap-window__light" />
              <span className="ap-window__light" />
            </span>
            <span className="ap-window__title">Service line record</span>
          </div>
          <div className="ap-pill">
            <span className={pill.dotClass} aria-hidden="true" />
            <span>{pill.text}</span>
          </div>
        </div>
        <div className="ap-window__body">
          <PipeDiagram screen={screen} reducedMotion={reducedMotion} />
          <div className="ap-caption" aria-live="polite">
            {captionFor(screen)}
          </div>
          {screen.kind === 'answer' && (
            <AnswerCard
              key={screen.requestId}
              view={screen.view}
              reducedMotion={reducedMotion}
              onAnother={onAnother}
              headingRef={headingRef}
            />
          )}
          <AnimatePresence initial={false} mode="wait">
            {screen.kind === 'notice' && (
              <NoticePanel
                key={screen.requestId}
                state={screen.state}
                context={screen.context}
                reducedMotion={reducedMotion}
                onChoose={onChoose}
                onFix={onFix}
              />
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.section>
  )
}
