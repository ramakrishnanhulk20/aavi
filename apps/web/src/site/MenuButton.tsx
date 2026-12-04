'use client'

import type { Ref } from 'react'

const BARS = 'M4 8h16 M4 16h16'
const CROSS = 'M6 6l12 12 M18 6L6 18'

// The panel it opens lives in SiteHeader, which owns the open state and the close rules.
export function MenuButton({ open, onToggle, buttonRef }: { open: boolean; onToggle: () => void; buttonRef: Ref<HTMLButtonElement> }) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className="ap-menu-button"
      aria-label={open ? 'Close menu' : 'Open menu'}
      aria-expanded={open}
      aria-controls="ap-menu"
      onClick={onToggle}
    >
      <svg className="ap-menu-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={open ? CROSS : BARS} />
      </svg>
    </button>
  )
}
