'use client'

import { AnimatePresence, motion } from 'motion/react'
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Motif } from '../ui/Motif'
import { useReducedMotion } from '../ui/ReducedMotion'
import { MenuButton } from './MenuButton'
import { GITHUB_URL, NAV_ITEMS, type NavKey } from './nav'
import { ThemeSwitch } from './ThemeSwitch'

const EASE = [0.16, 1, 0.3, 1] as const

export function SiteHeader({ onLookUp, current }: { onLookUp: () => void; current?: NavKey }) {
  const reduced = useReducedMotion()
  const [open, setOpen] = useState(false)
  const headerRef = useRef<HTMLElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const close = useCallback(() => setOpen(false), [])
  const toggle = useCallback(() => setOpen((was) => !was), [])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    // The button sits inside the header, so its own click is never treated as a click outside.
    const onPointer = (event: PointerEvent) => {
      const header = headerRef.current
      if (header !== null && event.target instanceof Node && !header.contains(event.target)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  const brandMark = (
    <>
      <Motif width={22} height={13} className="ap-brand-mark" />
      <span className="ap-brand-word">Aavi</span>
    </>
  )

  return (
    <header className="ap-header" ref={headerRef}>
      <div className="ap-header-left">
        {current === 'home' ? (
          <a href="#top" className="ap-brand">
            {brandMark}
          </a>
        ) : (
          <Link href="/" className="ap-brand">
            {brandMark}
          </Link>
        )}
        <nav className="ap-nav" aria-label="Main">
          {NAV_ITEMS.map((item) => (
            <Link key={item.key} href={item.href} className="ap-nav-link" aria-current={item.key === current ? 'page' : undefined}>
              {item.label}
            </Link>
          ))}
          <a href={GITHUB_URL} className="ap-nav-link" target="_blank" rel="noopener noreferrer">
            GitHub
            <span className="ap-nav-arrow" aria-hidden="true">
              ↗
            </span>
            <span className="ap-sr"> (opens in a new tab)</span>
          </a>
        </nav>
      </div>
      <div className="ap-header-right">
        <MenuButton open={open} onToggle={toggle} buttonRef={buttonRef} />
        <AnimatePresence>
          {open ? (
            <motion.nav
              id="ap-menu"
              className="ap-menu"
              aria-label="Menu"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
              animate={reduced ? { opacity: 1, transition: { duration: 0.18, ease: EASE } } : { opacity: 1, y: 0, transition: { duration: 0.18, ease: EASE } }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
            >
              {NAV_ITEMS.map((item) => (
                <Link
                  key={item.key}
                  href={item.href}
                  className="ap-menu-item"
                  aria-current={item.key === current ? 'page' : undefined}
                  onClick={close}
                >
                  {item.label}
                </Link>
              ))}
              <a href={GITHUB_URL} className="ap-menu-item" target="_blank" rel="noopener noreferrer" onClick={close}>
                GitHub
                <span className="ap-nav-arrow" aria-hidden="true">
                  ↗
                </span>
                <span className="ap-sr"> (opens in a new tab)</span>
              </a>
            </motion.nav>
          ) : null}
        </AnimatePresence>
        <ThemeSwitch />
        <button type="button" className="ap-cta" onClick={onLookUp}>
          <span className="ap-cta-long">Look up an address</span>
          <span className="ap-cta-short">Look up</span>
        </button>
      </div>
    </header>
  )
}
