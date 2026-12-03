'use client'

import 'lenis/dist/lenis.css'
import { AnimatePresence } from 'motion/react'
import type LenisClass from 'lenis'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FormEvent,
} from 'react'
import { flushSync } from 'react-dom'
import { networkSource } from '../client/networkSource'
import type { CitiesBody, CountBody, DataSource } from '../client/types'
import { AnswerPanel } from './AnswerPanel'
import { buildAnswerView } from './answerModel'
import type { Camera, Layout } from './camera'
import { framingFor } from './cameraPlan'
import type { Load } from './countModel'
import { Credits } from './Credits'
import { Grain } from './Grain'
import {
  EMPTY_NOTE,
  STATUS_DELAY_MS,
  STATUS_LINE,
  buttonText,
  homeReducer,
  inFlight,
  initialHomeState,
  isBusy,
} from './homeState'
import { LiveCount } from './LiveCount'
import { Motif } from './Motif'
import { useReducedMotion } from './ReducedMotion'
import { Scene } from './Scene'
import { StateCard } from './StateCard'

export interface HomeControls {
  setInput(value: string): void
  submit(): void
  choose(choice: string): void
}

export interface HomeProps {
  source?: DataSource
  onControls?: (controls: HomeControls) => void
}

export const CHIPS: readonly { text: string; submits: string; ariaLabel: string }[] = [
  {
    text: '10062 Yosemite St, Detroit',
    submits: '10062 Yosemite St, Detroit, MI 48204',
    ariaLabel: 'Look up 10062 Yosemite St, Detroit, a city-owned building',
  },
  {
    text: '13651 E McNichols Rd, Detroit',
    submits: '13651 E McNichols Rd, Detroit, MI 48205',
    ariaLabel: 'Look up 13651 E McNichols Rd, Detroit, a library building',
  },
  {
    text: '810 Union St, Norfolk',
    submits: '810 Union St, Norfolk, VA 23510',
    ariaLabel: 'Look up 810 Union St, Norfolk, Norfolk City Hall',
  },
]

const META_ITEMS = ["YOUR UTILITY'S OWN RECORD", 'READ LIVE', 'FREE', 'NOTHING SAVED']

const LEAD_IN =
  "Type your address. Aavi reads your water utility's own public record and shows you what it says about the pipe that carries water from the street into your home."

const PRIVACY_NOTE =
  "Your address goes to the US Census and to your utility's record to look it up. Aavi never saves it."

const WIDE_QUERY = '(min-width: 1024px)'
const PHONE_QUERY = '(max-width: 639px)'

function subscribeWide(onChange: () => void): () => void {
  const list = window.matchMedia(WIDE_QUERY)
  list.addEventListener('change', onChange)
  return () => list.removeEventListener('change', onChange)
}

// The server cannot know the width, so it renders the desktop layout and the browser corrects it.
function useLayout(): Layout {
  const wide = useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true,
  )
  return wide ? 'desktop' : 'small'
}

function rise(index: number): CSSProperties {
  return { '--i': index } as CSSProperties
}

export function Home({ source = networkSource, onControls }: HomeProps) {
  const [state, dispatch] = useReducer(homeReducer, initialHomeState)
  const reduced = useReducedMotion()
  const layout = useLayout()
  const [hydrated, setHydrated] = useState(false)
  const [count, setCount] = useState<Load<CountBody>>({ status: 'loading' })
  const [cities, setCities] = useState<Load<CitiesBody>>({ status: 'loading' })

  const rootRef = useRef<HTMLDivElement>(null)
  const heroRef = useRef<HTMLDivElement>(null)
  const columnRef = useRef<HTMLDivElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const headerNoteRef = useRef<HTMLParagraphElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const stateRef = useRef(state)
  const mountedAt = useRef(0)
  const loadsStarted = useRef(false)
  const controlsSent = useRef(false)
  const startedIds = useRef(new Set<number>())
  const lenisRef = useRef<LenisClass | null>(null)
  const cameraRef = useRef<Camera | null>(null)
  const cameraReady = useRef<Promise<Camera | null> | null>(null)
  const returning = useRef(false)

  const { screen } = state
  const busy = isBusy(state)
  const dim = screen.kind === 'non-answer'
  const request = inFlight(state)
  const requestId = request?.id
  const showStatus = screen.kind === 'running' && screen.showStatus
  const citiesCount = cities.status === 'ok' ? cities.value.cities.length : undefined
  const framing = framingFor(layout, 'idle')
  const answer = screen.kind === 'answer' ? screen.answer : null
  const answerId = screen.kind === 'answer' ? screen.request.id : null
  const view = useMemo(() => (answer === null ? null : buildAnswerView(answer)), [answer])

  const latest = useRef({ layout, reduced, busy, dim })
  useLayoutEffect(() => {
    stateRef.current = state
    latest.current = { layout, reduced, busy, dim }
  })

  useEffect(() => {
    mountedAt.current = performance.now()
    setHydrated(true)
  }, [])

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

  useEffect(() => {
    const root = rootRef.current
    const hero = heroRef.current
    const box = boxRef.current
    const svg = svgRef.current
    const canvas = canvasRef.current
    const column = columnRef.current
    const strip = stripRef.current
    const headerNote = headerNoteRef.current
    if (!root || !hero || !box || !svg || !canvas || !column || !strip || !headerNote) return
    let cancelled = false
    let made: Camera | null = null
    const ready = import('./camera')
      .then(({ createCamera }) => {
        if (cancelled) return null
        const now = latest.current
        const camera = createCamera({
          elements: { root, hero, box, svg, canvas, column, strip, headerNote },
          layout: now.layout,
          reducedMotion: now.reduced,
          mountedAt: mountedAt.current,
          loadGhost: () => import('./ghost'),
        })
        made = camera
        cameraRef.current = camera
        camera.setRunning(now.busy)
        camera.setDim(now.dim)
        return camera
      })
      // A chunk that fails to load costs the page its motion, never the answer.
      .catch(() => null)
    cameraReady.current = ready
    return () => {
      cancelled = true
      made?.destroy()
      if (cameraRef.current === made) cameraRef.current = null
      if (cameraReady.current === ready) cameraReady.current = null
    }
  }, [])

  useEffect(() => {
    cameraRef.current?.setRunning(busy)
  }, [busy])

  useEffect(() => {
    cameraRef.current?.setDim(dim)
  }, [dim])

  useEffect(() => {
    cameraRef.current?.setLayout(layout)
  }, [layout])

  useEffect(() => {
    cameraRef.current?.setReducedMotion(reduced)
  }, [reduced])

  useLayoutEffect(() => {
    if (answerId === null || view === null) return
    const lenis = lenisRef.current
    if (lenis !== null) lenis.scrollTo(0, { immediate: true })
    else window.scrollTo(0, 0)

    let cancelled = false
    const panel = panelRef.current
    const heading = headingRef.current
    const phone = window.matchMedia(PHONE_QUERY).matches
    const play = (camera: Camera | null) => {
      if (cancelled) return
      if (camera === null || panel === null || heading === null) {
        if (panel !== null) panel.style.opacity = '1'
        heading?.focus()
        return
      }
      camera.playAnswer({ view, panel, heading, phone })
    }
    if (cameraRef.current !== null) play(cameraRef.current)
    else if (cameraReady.current !== null) void cameraReady.current.then(play)
    else play(null)
    return () => {
      cancelled = true
    }
  }, [answerId])

  const choose = useCallback((choice: string) => dispatch({ type: 'choose', choice }), [])

  const fix = useCallback(() => {
    dispatch({ type: 'fix' })
    inputRef.current?.focus()
  }, [])

  const another = useCallback(async () => {
    if (returning.current || stateRef.current.screen.kind !== 'answer') return
    returning.current = true
    try {
      // The button sits at the foot of the answer, so without this the camera's return plays off-screen above.
      const lenis = lenisRef.current
      if (lenis !== null) lenis.scrollTo(0, { immediate: true })
      else window.scrollTo(0, 0)
      if (cameraRef.current !== null) await cameraRef.current.reverse()
      // The text column is locked while the answer shows, so the reset must reach the page before focus can.
      flushSync(() => dispatch({ type: 'reset' }))
      inputRef.current?.focus()
      inputRef.current?.select()
    } finally {
      returning.current = false
    }
  }, [])

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    dispatch({ type: 'submit' })
  }

  return (
    <div
      className="home"
      ref={rootRef}
      data-motion={reduced ? 'reduced' : undefined}
      data-pipe={dim ? 'dim' : undefined}
      data-hydrated={hydrated ? '' : undefined}
    >
      <Grain />
      <header className="site-header">
        <div className="wordmark">
          <Motif width={20} height={12} />
          <span>AAVI</span>
        </div>
        <p className="header-note t-label" ref={headerNoteRef}>
          <span>AH-VEE</span>
          <Motif width={12} height={7} />
          <span>TAMIL FOR GHOST, AND FOR STEAM</span>
        </p>
      </header>
      <main>
        <div className="hero" ref={heroRef}>
          <div className="hero-text" ref={columnRef} inert={answer !== null}>
            <ul className="meta-row t-label reveal-meta p-0 list-none" role="list">
              {META_ITEMS.map((item, index) => (
                <li key={item}>
                  {index > 0 && <Motif width={8} height={5} />}
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <h1 className="headline t-display-hero">
              <span className="headline-line" style={rise(0)}>
                IS THERE <span className="outline-word">LEAD</span>
              </span>
              <span className="headline-line" style={rise(1)}>
                IN THE PIPE
              </span>
              <span className="headline-line" style={rise(2)}>
                TO YOUR HOME?
              </span>
            </h1>
            <p className="lead-in t-lead-in reveal-lead">{LEAD_IN}</p>
            <form className="lookup-form reveal-form" onSubmit={onSubmit} noValidate>
              <label htmlFor="address" className="sr-only">
                Your street address
              </label>
              <div className="field-wrap">
                <input
                  id="address"
                  ref={inputRef}
                  className="field"
                  name="address"
                  type="text"
                  placeholder="Street address, city, state"
                  autoComplete="street-address"
                  enterKeyHint="search"
                  maxLength={200}
                  value={state.input}
                  onChange={(event) => dispatch({ type: 'input', value: event.target.value })}
                  aria-invalid={state.emptyNote || undefined}
                  aria-describedby={state.emptyNote ? 'empty-note' : undefined}
                />
                {busy && <span className="lookup-bar" aria-hidden="true" />}
              </div>
              <button type="submit" className="btn-primary" disabled={busy}>
                {buttonText(state)}
              </button>
            </form>
            {state.emptyNote && (
              <p id="empty-note" className="form-note t-note">
                {EMPTY_NOTE}
              </p>
            )}
            <div aria-live="polite">{showStatus && <p className="status-line t-note">{STATUS_LINE}</p>}</div>
            <AnimatePresence initial={false} mode="wait">
              {screen.kind === 'non-answer' && (
                <StateCard
                  key={screen.request.id}
                  state={screen.state}
                  context={{ citiesCount }}
                  onChoose={choose}
                  onFix={fix}
                />
              )}
            </AnimatePresence>
            <div className="examples">
              <p className="examples-note t-note">Or try a public building:</p>
              <ul className="chips p-0 list-none" role="list">
                {CHIPS.map((chip, index) => (
                  <li key={chip.text}>
                    <button
                      type="button"
                      className="chip reveal-chip"
                      style={rise(index)}
                      aria-label={chip.ariaLabel}
                      onClick={() => dispatch({ type: 'chip', address: chip.submits })}
                    >
                      <Motif width={12} height={7} />
                      <span>{chip.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <p className="privacy-note t-note">{PRIVACY_NOTE}</p>
          </div>
          <Scene
            viewBox={framing.viewBox}
            preserveAspectRatio={framing.preserveAspectRatio}
            reducedMotion={reduced}
            boxRef={boxRef}
            svgRef={svgRef}
            canvasRef={canvasRef}
          />
          <div className="billing reveal-strip" ref={stripRef} inert={answer !== null}>
            <LiveCount count={count} cities={cities} reducedMotion={reduced} />
            <Credits cities={cities} />
          </div>
        </div>
        {view !== null && (
          // The camera brings the panel in, so it starts hidden.
          <div ref={panelRef} style={{ opacity: 0 }}>
            <AnswerPanel
              view={view}
              onAnother={() => {
                void another()
              }}
              headingRef={headingRef}
            />
          </div>
        )}
      </main>
    </div>
  )
}
