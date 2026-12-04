'use client'

import { useEffect } from 'react'

// The search dialog renders in <body>, outside the site root that carries the font classes.
export function DocsFonts({ className }: { className: string }) {
  useEffect(() => {
    const names = className.split(' ').filter((name) => name !== '')
    document.documentElement.classList.add(...names)
    return () => document.documentElement.classList.remove(...names)
  }, [className])

  return null
}
