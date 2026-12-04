'use client'

import { useLayoutEffect } from 'react'
import { nextTheme, readStoredTheme, SITE_ROOT_ID, THEME_STORAGE_KEY, type Theme } from './themeScript'

// The inline script only runs on a full page load. Moving between pages inside the app mounts a new
// site root without the saved choice, so it is put back here, before that page paints.
export function RestoreTheme() {
  useLayoutEffect(() => {
    try {
      const saved = readStoredTheme(localStorage.getItem(THEME_STORAGE_KEY))
      if (saved !== null) document.getElementById(SITE_ROOT_ID)?.setAttribute('data-theme', saved)
    } catch {
      // A blocked store means there is no saved choice to put back.
    }
  }, [])
  return null
}

const MOON = 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'

// Eight rays, one every 45 degrees, from radius 7 to radius 9.5 around the centre of the 24 unit box.
const RAYS = Array.from({ length: 8 }, (_, index) => {
  const angle = (index * Math.PI) / 4
  const point = (radius: number) => ({
    x: (12 + radius * Math.cos(angle)).toFixed(2),
    y: (12 + radius * Math.sin(angle)).toFixed(2),
  })
  return { from: point(7), to: point(9.5) }
})

function currentTheme(root: HTMLElement): Theme {
  const chosen = readStoredTheme(root.getAttribute('data-theme'))
  if (chosen !== null) return chosen
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function switchTheme(): void {
  const root = document.getElementById(SITE_ROOT_ID)
  if (root === null) return
  const next = nextTheme(currentTheme(root))
  root.setAttribute('data-theme', next)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next)
  } catch {
    // A blocked store only means the choice is not remembered next visit.
  }
}

// Both icons are always in the markup and CSS picks one with the same selectors as the tokens,
// so the server and the first paint agree.
export function ThemeSwitch() {
  return (
    <button type="button" className="ap-theme" aria-label="Switch between light and dark mode" onClick={switchTheme}>
      <svg className="ap-theme-icon ap-theme-moon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={MOON} />
      </svg>
      <svg className="ap-theme-icon ap-theme-sun" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="4" />
        {RAYS.map((ray) => (
          <line key={`${ray.from.x}-${ray.from.y}`} x1={ray.from.x} y1={ray.from.y} x2={ray.to.x} y2={ray.to.y} />
        ))}
      </svg>
    </button>
  )
}
