'use client'

import { useInView } from 'motion/react'
import { useRef } from 'react'

const WIDTH = 300
const HEIGHT = 48
const PADDING = 4

function round(n: number): number {
  return Math.round(n * 100) / 100
}

// The line runs edge to edge. Equal points sit on a flat line in the middle, so a city with no change does not
// look like it moved because the scale was stretched over nothing.
export function sparkPaths(points: readonly number[]): { line: string; area: string } {
  const min = Math.min(...points)
  const max = Math.max(...points)
  const lastIndex = points.length - 1
  const coords = points.map((value, i) => {
    const x = lastIndex === 0 ? 0 : (i / lastIndex) * WIDTH
    const y = max === min ? HEIGHT / 2 : PADDING + (1 - (value - min) / (max - min)) * (HEIGHT - 2 * PADDING)
    return `${round(x)} ${round(y)}`
  })
  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c}`).join(' ')
  return { line, area: `${line} L${WIDTH} ${HEIGHT} L0 ${HEIGHT} Z` }
}

// `label` is the sentence a screen reader gets, because the drawing itself is hidden from it.
export function Sparkline({ points, label }: { points: readonly number[]; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const drawn = useInView(ref, { once: true, amount: 0.4 })
  const { line, area } = sparkPaths(points)
  return (
    <div ref={ref} className="ap-spark" data-drawn={drawn ? 'true' : 'false'}>
      <svg
        className="ap-spark-svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        width="100%"
        height={HEIGHT}
        aria-hidden="true"
        focusable="false"
      >
        <path className="ap-spark-area" d={area} />
        <path className="ap-spark-line" d={line} />
      </svg>
      <span className="ap-sr">{label}</span>
    </div>
  )
}
