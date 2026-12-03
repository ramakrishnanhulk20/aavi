'use client'

import { useReducedMotion } from './ReducedMotion'

const GRAIN_URL =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='220' height='220' filter='url(%23g)'/></svg>\")"

export function Grain() {
  const reduced = useReducedMotion()
  return <div aria-hidden="true" className={reduced ? 'grain-layer is-static' : 'grain-layer'} style={{ backgroundImage: GRAIN_URL }} />
}
