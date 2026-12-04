'use client'

import 'lenis/dist/lenis.css'
import type LenisClass from 'lenis'
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { networkSource } from '../client/networkSource'
import type { AnswerBody, CitiesBody, CountBody, DataSource } from '../client/types'
import { buildAnswerView, type AnswerView } from '../ui/answerModel'
import type { Load } from '../ui/countModel'
import { STATUS_DELAY_MS, homeReducer, inFlight, initialHomeState, isBusy, type Screen } from '../ui/homeState'
import { useReducedMotion } from '../ui/ReducedMotion'
import { HeroLookup } from './HeroLookup'
import { clearHandoff } from './guide/handoff'
import { HomeSections } from './HomeSections'
import './pages.css'
import { RecordWindow } from './RecordWindow'
import './shell.css'
import { SiteFooter } from './SiteFooter'
import { SiteHeader } from './SiteHeader'
import { TonightPanel } from './TonightPanel'
import { UtilityRow } from './UtilityRow'
import type { WindowScreen } from './windowTypes'

export interface HomepageControls {
  setInput(value: string): void
  submit(): void
  choose(choice: string): void
}

export interface HomepageProps {
  source?: DataSource
  onControls?: (controls: HomepageControls) => void
}

function windowScreenFor(screen: Screen, view: AnswerView | null, citiesCount: number | undefined): WindowScreen {
  switch (screen.kind) {
    case 'idle':
      return { kind: 'idle' }
    case 'running':
      return { kind: 'busy', showStatus: screen.showStatus }
    case 'non-answer':
      return { kind: 'notice', state: screen.state, context: { citiesCount }, requestId: screen.request.id }
    case 'answer':
      return view === null ? { kind: 'idle' } : { kind: 'answer', view, requestId: screen.request.id }
  }
}

// The steps for tonight and the meter check help after an answer, and also when no answer can be given: no utility
// covers the address, the utility cannot be confirmed, or its record changed shape.
export function tonightFor(screen: Screen): { answer: AnswerBody | null } | null {
  if (screen.kind === 'answer') return { answer: screen.answer }
  if (
    screen.kind === 'non-answer' &&
    (screen.state.state === 'not-covered' ||
      screen.state.state === 'could-not-confirm-utility' ||
      screen.state.state === 'source-changed')
  ) {
    return { answer: null }
  }
  return null
}

export function Homepage({ source = networkSource, onControls }: HomepageProps) {
  const [state, dispatch] = useReducer(homeReducer, initialHomeState)
  const reduced = useReducedMotion()
  const [count, setCount] = useState<Load<CountBody>>({ status: 'loading' })
  const [cities, setCities] = useState<Load<CitiesBody>>({ status: 'loading' })

  const inputRef = useRef<HTMLInputElement>(null)
  const windowRef = useRef<HTMLElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const stateRef = useRef(state)
  const reducedRef = useRef(reduced)
  const loadsStarted = useRef(false)
  const controlsSent = useRef(false)
  const startedIds = useRef(new Set<number>())
  const lenisRef = useRef<LenisClass | null>(null)

  const { screen } = state
  const busy = isBusy(state)
  const request = inFlight(state)
  const requestId = request?.id
  const citiesCount = cities.status === 'ok' ? cities.value.cities.length : undefined
  const answer = screen.kind === 'answer' ? screen.answer : null
  const view = useMemo(() => (answer === null ? null : buildAnswerView(answer)), [answer])
  const windowScreen = useMemo(() => windowScreenFor(screen, view, citiesCount), [screen, view, citiesCount])
  const arrivedId = screen.kind === 'answer' || screen.kind === 'non-answer' ? screen.request.id : null
  const tonight = tonightFor(screen)

  useLayoutEffect(() => {
    stateRef.current = state
    reducedRef.current = reduced
  })

  // React StrictMode runs mount effects twice in development. The flag keeps the second run from asking again.
  useEffect(() => {
    if (loadsStarted.current) return
    loadsStarted.current = true
    source.count().then(
      (value) => setCount({ status: 'ok', value }),
      () => setCount({ status: 'failed' }),
    )
    source.cities().then(
      (value) => setCities({ status: 'ok', value }),
      () => setCities({ status: 'failed' }),
    )
  }, [source])

  useEffect(() => {
    if (controlsSent.current || onControls === undefined) return
    controlsSent.current = true
    onControls({
      setInput: (value) => dispatch({ type: 'input', value }),
      submit: () => dispatch({ type: 'submit' }),
      choose: (choice) => dispatch({ type: 'choose', choice }),
    })
  }, [onControls])

  // A reply for an older request is dropped by the reducer, so nothing is ever cancelled here.
  useEffect(() => {
    if (request === null) return
    const { id, address, confirm } = request
    if (!startedIds.current.has(id)) {
      startedIds.current.add(id)
      clearHandoff()
      const pending = confirm === undefined ? source.lookup(address) : source.lookup(address, confirm)
      void pending.then((outcome) => dispatch({ type: 'reply', id, outcome }))
    }
    const timer = setTimeout(() => dispatch({ type: 'elapsed', id, ms: STATUS_DELAY_MS }), STATUS_DELAY_MS)
    return () => clearTimeout(timer)
  }, [requestId])

  useEffect(() => {
    if (reduced) return
    let cancelled = false
    let instance: LenisClass | null = null
    void import('lenis').then(({ default: Lenis }) => {
      if (cancelled) return
      instance = new Lenis({ lerp: 0.1, autoRaf: true })
      lenisRef.current = instance
    })
    return () => {
      cancelled = true
      instance?.destroy()
      if (lenisRef.current === instance) lenisRef.current = null
    }
  }, [reduced])

  const scrollToWindow = useCallback(() => {
    const target = windowRef.current
    if (target === null) return
    const lenis = lenisRef.current
    if (lenis !== null) lenis.scrollTo(target, { offset: -84, duration: 1.1, immediate: reducedRef.current })
    else target.scrollIntoView({ block: 'start' })
  }, [])

  useEffect(() => {
    if (arrivedId === null) return
    scrollToWindow()
    if (stateRef.current.screen.kind === 'answer') headingRef.current?.focus({ preventScroll: true })
  }, [arrivedId, scrollToWindow])

  const lookUp = useCallback(() => {
    const input = inputRef.current
    if (input === null) return
    const lenis = lenisRef.current
    if (lenis !== null) lenis.scrollTo(input, { offset: -160 })
    else input.scrollIntoView({ block: 'center', behavior: reducedRef.current ? 'auto' : 'smooth' })
    input.focus({ preventScroll: true })
  }, [])

  // The other pages link to /#lookup. Lenis may not have started yet, so this uses the same plain scroll the
  // header button falls back to.
  useEffect(() => {
    if (window.location.hash === '#lookup') lookUp()
  }, [lookUp])

  const choose = useCallback((choice: string) => dispatch({ type: 'choose', choice }), [])

  const fix = useCallback(() => {
    dispatch({ type: 'fix' })
    inputRef.current?.focus()
  }, [])

  const another = useCallback(() => {
    if (stateRef.current.screen.kind !== 'answer') return
    // The window shrinks back first, so the scroll to the top starts from the final page height.
    flushSync(() => dispatch({ type: 'reset' }))
    const lenis = lenisRef.current
    if (lenis !== null) lenis.scrollTo(0, { duration: 0.9, immediate: reducedRef.current })
    else window.scrollTo(0, 0)
    const input = inputRef.current
    input?.focus({ preventScroll: true })
    input?.select()
  }, [])

  return (
    <div className="ap-page" data-motion={reduced ? 'reduced' : undefined}>
      <SiteHeader onLookUp={lookUp} current="home" />
      <main>
        <div id="lookup">
          <HeroLookup state={state} busy={busy} count={count} cities={cities} inputRef={inputRef} dispatch={dispatch} />
        </div>
        <RecordWindow
          screen={windowScreen}
          reducedMotion={reduced}
          onChoose={choose}
          onFix={fix}
          onAnother={another}
          headingRef={headingRef}
          windowRef={windowRef}
        />
        {tonight !== null && <TonightPanel answer={tonight.answer} cities={cities} />}
        <UtilityRow cities={cities} />
        <HomeSections count={count} />
      </main>
      <SiteFooter />
    </div>
  )
}
