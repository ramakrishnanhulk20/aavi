'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Class } from '../../src/client/types'
import { DELAYS_MS, type RailGroups } from '../../src/ui/labFrameScript'
import { TypeSheet } from './TypeSheet'

type Motion = 'full' | 'reduced'
type Frame = 'desktop' | 'phone'

const DESKTOP_WIDTH = 1440
const DESKTOP_HEIGHT = 900
const PHONE_WIDTH = 375
const PHONE_HEIGHT = 812

const DOT_COLOR: Record<Class, string> = {
  lead: 'lead',
  'galvanized-requiring-replacement': 'grr',
  unknown: 'unknown',
  'non-lead': 'nonlead',
}

// The record type class is plain CSS outside Tailwind's layers, so it wins over a text-[13px] class.
// The 13px size is set inline for that reason.
const RECORD_13 = { fontSize: 13 } as const

const RAIL_BUTTON =
  't-record w-full cursor-pointer rounded-[6px] border px-2 py-1.5 text-left transition-[border-color,color] duration-[160ms] ease-out motion-reduce:transition-none'
const RAIL_REST = 'border-transparent text-ink-2 hover:border-rule'
const RAIL_SELECTED = 'border-aavi text-ink'

const CONTROL_BUTTON =
  't-note h-8 cursor-pointer rounded-[6px] border px-3 transition-[border-color,color] duration-[160ms] ease-out motion-reduce:transition-none'
const CONTROL_REST =
  'border-rule text-ink-2 hover:border-ink-3 hover:text-ink focus-visible:border-ink-3 focus-visible:text-ink'
const CONTROL_SELECTED = 'border-aavi text-ink'

function RailGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="t-label text-ink-3 mt-6 mb-2">{title}</h2>
      <ul className="grid gap-1">{children}</ul>
    </div>
  )
}

function Choice({
  label,
  selected,
  onSelect,
}: {
  label: string
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`${CONTROL_BUTTON} ${selected ? CONTROL_SELECTED : CONTROL_REST}`}
    >
      {label}
    </button>
  )
}

function ControlGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="t-label text-ink-3">{label}</span>
      {children}
    </div>
  )
}

export function LabShell({
  rail,
  newestSavedAt,
  tokens,
}: {
  rail: RailGroups
  newestSavedAt: string | null
  tokens: { name: string; hex: string }[]
}) {
  const [file, setFile] = useState<string>(
    rail.answers[0]?.name ?? rail.others[0]?.name ?? rail.fixed[0]?.name ?? '',
  )
  const [delay, setDelay] = useState<number>(DELAYS_MS[0])
  const [motion, setMotion] = useState<Motion>('full')
  const [frame, setFrame] = useState<Frame>('desktop')
  const [replay, setReplay] = useState(0)
  const [stageWidth, setStageWidth] = useState(DESKTOP_WIDTH)
  const stageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const stage = stageRef.current
    if (stage === null) return
    setStageWidth(stage.clientWidth)
    const watcher = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setStageWidth(entry.contentRect.width)
    })
    watcher.observe(stage)
    return () => watcher.disconnect()
  }, [frame])

  const scale = stageWidth / DESKTOP_WIDTH
  const src = `/lab/frame?f=${encodeURIComponent(file)}&d=${delay}&m=${motion}`

  function railClass(name: string): string {
    return `${RAIL_BUTTON} ${file === name ? RAIL_SELECTED : RAIL_REST}`
  }

  return (
    <div className="min-h-svh flex bg-night-0 text-ink">
      <nav
        aria-label="Saved replies"
        className="w-[280px] shrink-0 bg-night-1 border-r border-rule h-svh sticky top-0 overflow-y-auto p-5"
      >
        <h1 style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 28, lineHeight: 1 }}>Lab</h1>
        <p className="t-label text-ink-3 mt-5">SAVED LIVE REPLIES</p>
        <p className="t-record text-ink-2" style={RECORD_13}>
          {newestSavedAt ?? 'none saved'}
        </p>

        <RailGroup title="Answers">
          {rail.answers.map(({ name, cls }) => (
            <li key={name}>
              <button
                type="button"
                aria-pressed={file === name}
                onClick={() => setFile(name)}
                className={`${railClass(name)} flex items-center gap-2`}
                style={RECORD_13}
              >
                <span className={`inline-block size-2 rounded-full bg-current c-${DOT_COLOR[cls]}`} />
                {name}
              </button>
            </li>
          ))}
        </RailGroup>

        <RailGroup title="Other states">
          {rail.others.map(({ name, state }) => (
            <li key={name}>
              <button
                type="button"
                aria-pressed={file === name}
                onClick={() => setFile(name)}
                className={`${railClass(name)} block`}
                style={RECORD_13}
              >
                <span className="block">{name}</span>
                <span className="block text-ink-3">{state}</span>
              </button>
            </li>
          ))}
        </RailGroup>

        <RailGroup title="Fixed bodies">
          {rail.fixed.map(({ name, label }) => (
            <li key={name}>
              <button
                type="button"
                aria-pressed={file === name}
                onClick={() => setFile(name)}
                className={`${railClass(name)} block`}
                style={RECORD_13}
              >
                {label}
              </button>
            </li>
          ))}
        </RailGroup>

        <RailGroup title="No saved reply yet">
          {rail.missing.map((name) => (
            <li key={name}>
              <div
                className="t-record text-ink-3 bg-night-0 border border-rule rounded-md px-2 py-1.5"
                style={RECORD_13}
              >
                {name}
              </div>
            </li>
          ))}
        </RailGroup>
      </nav>

      <main className="flex-1 min-w-0 p-6">
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => setReplay((count) => count + 1)}
            className={`${CONTROL_BUTTON} ${CONTROL_REST}`}
          >
            Replay
          </button>
          <ControlGroup label="Delay">
            {DELAYS_MS.map((ms) => (
              <Choice key={ms} label={`${ms / 1000} s`} selected={delay === ms} onSelect={() => setDelay(ms)} />
            ))}
          </ControlGroup>
          <ControlGroup label="Motion">
            <Choice label="Full" selected={motion === 'full'} onSelect={() => setMotion('full')} />
            <Choice label="Reduced" selected={motion === 'reduced'} onSelect={() => setMotion('reduced')} />
          </ControlGroup>
          <ControlGroup label="Frame">
            <Choice label="Desktop" selected={frame === 'desktop'} onSelect={() => setFrame('desktop')} />
            <Choice label="375 × 812" selected={frame === 'phone'} onSelect={() => setFrame('phone')} />
          </ControlGroup>
        </div>

        {frame === 'desktop' ? (
          <div ref={stageRef} className="mt-6 w-full">
            <div style={{ height: DESKTOP_HEIGHT * scale, overflow: 'hidden' }}>
              <iframe
                key={replay}
                title="Lab frame"
                src={src}
                className="border-0 bg-night-0"
                style={{
                  width: DESKTOP_WIDTH,
                  height: DESKTOP_HEIGHT,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                }}
              />
            </div>
          </div>
        ) : (
          <div className="mt-6">
            <iframe
              key={replay}
              title="Lab frame"
              src={src}
              className="box-content border border-rule bg-night-0"
              style={{ width: PHONE_WIDTH, height: PHONE_HEIGHT }}
            />
          </div>
        )}

        <TypeSheet tokens={tokens} />
      </main>
    </div>
  )
}
