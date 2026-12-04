import type { ReactNode } from 'react'

export function SourceLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a className={className === undefined ? 'ap-cite' : `ap-cite ${className}`} href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span aria-hidden="true"> ↗</span>
      <span className="ap-sr"> (opens in a new tab)</span>
    </a>
  )
}
