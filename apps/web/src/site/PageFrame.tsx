'use client'

import 'lenis/dist/lenis.css'
import { useEffect, type ReactNode } from 'react'
import { useReducedMotion } from '../ui/ReducedMotion'
import { LOOKUP_HREF, type NavKey } from './nav'
import './pages.css'
import './shell.css'
import { SiteFooter } from './SiteFooter'
import { SiteHeader } from './SiteHeader'

export function PageFrame({ current, children }: { current: NavKey; children: ReactNode }) {
  const reduced = useReducedMotion()

  // Same smooth scroll as the homepage, and none at all when the visitor asks for less motion.
  useEffect(() => {
    if (reduced) return
    let cancelled = false
    let instance: { destroy(): void } | null = null
    void import('lenis').then(({ default: Lenis }) => {
      if (cancelled) return
      instance = new Lenis({ lerp: 0.1, autoRaf: true })
    })
    return () => {
      cancelled = true
      instance?.destroy()
    }
  }, [reduced])

  return (
    <div className="ap-page" data-motion={reduced ? 'reduced' : undefined}>
      <SiteHeader current={current} onLookUp={() => window.location.assign(LOOKUP_HREF)} />
      <main id="main">{children}</main>
      <SiteFooter />
    </div>
  )
}
