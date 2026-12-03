'use client'

import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

const Forced = createContext(false)

// The Lab wraps Home in this to play the reduced path on a machine that does not ask for it.
export function ReducedMotionProvider({ forced, children }: { forced: boolean; children: ReactNode }) {
  return <Forced.Provider value={forced}>{children}</Forced.Provider>
}

function subscribe(onChange: () => void): () => void {
  const list = window.matchMedia(QUERY)
  list.addEventListener('change', onChange)
  return () => list.removeEventListener('change', onChange)
}

// The server cannot know, so it renders the full-motion markup and the CSS media rules cover first paint.
export function useReducedMotion(): boolean {
  const forced = useContext(Forced)
  const system = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  )
  return forced || system
}
