export interface Star {
  x: number
  y: number
  r: number
  opacity: number
  twinkleSeconds: number | null
}

const COUNT = 24
const TWINKLER_INDEXES: ReadonlySet<number> = new Set([2, 6, 10, 14, 18, 22])

// A fixed seed so the server and the browser draw the same sky and nothing shifts at hydration.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function round(value: number, places: number): number {
  const scale = 10 ** places
  return Math.round(value * scale) / scale
}

export function makeStars(): Star[] {
  const rnd = mulberry32(7)
  const stars: Star[] = []
  for (let i = 0; i < COUNT; i++) {
    stars.push({
      x: round(-200 + rnd() * 2000, 2),
      y: round(-500 + rnd() * 880, 2),
      r: round(0.8 + rnd() * 0.8, 3),
      opacity: round(0.15 + rnd() * 0.3, 3),
      twinkleSeconds: null,
    })
  }
  for (let i = 0; i < COUNT; i++) {
    if (TWINKLER_INDEXES.has(i)) {
      const star = stars[i] as Star
      star.twinkleSeconds = round(3 + rnd() * 3, 2)
    }
  }
  return stars
}
