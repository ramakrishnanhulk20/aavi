'use client'

import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { useReducedMotion } from '../ui/ReducedMotion'

const EASE = [0.16, 1, 0.3, 1] as const

// The server cannot know the motion setting, so the rise is always the starting pose and the reduced
// path gives the vertical move no time. Only the fade is seen.
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduced = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={reduced ? { opacity: { duration: 0.2 }, y: { duration: 0 } } : { duration: 0.6, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  )
}
