'use client'

import { useEffect, useState } from 'react'
import { useReducedMotion } from '../ui/ReducedMotion'

// Illustration colours for the three pipes. They are the same in light and dark so each metal reads the same on either page.
const LEAD = { body: '#7C8792', coupling: '#66707A' }
const GALVANIZED = { body: '#A8AFB5', coupling: '#8E959B' }
const COPPER = { body: '#C7774A', coupling: '#A85F37' }
const RUST = '#B4530A'

const RUST_SPOTS: ReadonlyArray<readonly [number, number]> = [
  [24, 30],
  [40, 38],
  [86, 29],
  [98, 37],
  [110, 31],
]

const LAYERS = [
  { name: 'lead', ...LEAD, rusty: false },
  { name: 'galvanized', ...GALVANIZED, rusty: true },
  { name: 'copper', ...COPPER, rusty: false },
] as const

const CROSSFADE_EVERY_MS = 2400

function Pipe({ body, coupling, rusty }: { body: string; coupling: string; rusty: boolean }) {
  return (
    <>
      <rect x={-4} y={21} width={132} height={24} rx={12} fill={body} />
      <line x1={0} y1={27} x2={124} y2={27} stroke="#FFFFFF" strokeOpacity={0.35} strokeWidth={4} />
      <line x1={0} y1={41} x2={124} y2={41} stroke="#000000" strokeOpacity={0.18} strokeWidth={2} />
      {rusty && RUST_SPOTS.map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={2.5} fill={RUST} />)}
      <rect x={56} y={17} width={12} height={32} rx={3} fill={coupling} />
    </>
  )
}

// The same pipe in three materials, one showing at a time. It only decorates the headline, so it is hidden from readers.
export function MaterialChip() {
  const reduced = useReducedMotion()
  const [index, setIndex] = useState(0)

  useEffect(() => {
    if (reduced) return
    const timer = setInterval(() => setIndex((current) => (current + 1) % LAYERS.length), CROSSFADE_EVERY_MS)
    return () => clearInterval(timer)
  }, [reduced])

  const shown = reduced ? 0 : index

  return (
    <span className="ap-chip-mat" aria-hidden="true">
      <svg className="ap-chip-mat-svg" viewBox="0 0 124 66" focusable="false">
        {LAYERS.map((layer, position) => (
          <g key={layer.name} className="ap-chip-layer" data-on={position === shown ? '' : undefined}>
            <Pipe body={layer.body} coupling={layer.coupling} rusty={layer.rusty} />
          </g>
        ))}
      </svg>
    </span>
  )
}
