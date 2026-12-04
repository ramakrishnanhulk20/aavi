'use client'

import { Motif } from '../ui/Motif'
import { ThemeSwitch } from './ThemeSwitch'

const GITHUB_URL = 'https://github.com/ramakrishnanhulk20/aavi'

export function SiteHeader({ onLookUp }: { onLookUp: () => void }) {
  return (
    <header className="ap-header">
      <div className="ap-header-left">
        <a href="#top" className="ap-brand">
          <Motif width={22} height={13} className="ap-brand-mark" />
          <span className="ap-brand-word">Aavi</span>
        </a>
        <nav className="ap-nav" aria-label="Main">
          <a href="#cities" className="ap-nav-link">
            Cities
          </a>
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
        <ThemeSwitch />
        <button type="button" className="ap-cta" onClick={onLookUp}>
          <span className="ap-cta-long">Look up an address</span>
          <span className="ap-cta-short">Look up</span>
        </button>
      </div>
    </header>
  )
}
