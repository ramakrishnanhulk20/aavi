'use client'

import { motion } from 'motion/react'
import type { CitiesBody } from '../client/types'
import type { Load } from '../ui/countModel'
import { useReducedMotion } from '../ui/ReducedMotion'

const EASE = [0.16, 1, 0.3, 1] as const
const LOADING_BARS = [0, 1, 2, 3]

export function UtilityRow({ cities }: { cities: Load<CitiesBody> }) {
  const reduced = useReducedMotion()
  if (cities.status === 'failed') return null

  // The server cannot know the setting, so the rise is always the starting pose and the reduced path
  // gives the vertical move no time. Only the fade is seen.
  return (
    <motion.section
      id="cities"
      className="ap-utilities"
      aria-labelledby="ap-utilities-label"
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={reduced ? { opacity: { duration: 0.2 }, y: { duration: 0 } } : { duration: 0.6, ease: EASE }}
    >
      <p id="ap-utilities-label" className="ap-utilities-label">
        Records from
      </p>
      {cities.status === 'loading' ? (
        <div className="ap-utilities-list" aria-hidden="true">
          {LOADING_BARS.map((bar) => (
            <span key={bar} className="ap-utilities-bar" />
          ))}
        </div>
      ) : (
        <ul className="ap-utilities-list" role="list">
          {cities.value.cities.map((city) => (
            <li key={city.key}>{city.name}</li>
          ))}
        </ul>
      )}
    </motion.section>
  )
}
