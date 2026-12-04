import Link from 'next/link'
import { Motif } from '../ui/Motif'
import { ADD_CITY_URL, CREW_URL, GITHUB_URL, LOOKUP_HREF } from './nav'

interface FooterLink {
  label: string
  href: string
  external: boolean
}

const COLUMNS: readonly { heading: string; links: readonly FooterLink[] }[] = [
  {
    heading: 'Product',
    links: [
      { label: 'Look up an address', href: LOOKUP_HREF, external: false },
      { label: 'Check your pipe', href: '/meter', external: false },
      { label: 'Cities', href: '/cities', external: false },
      { label: 'Accuracy', href: '/accuracy', external: false },
    ],
  },
  {
    heading: 'For utilities',
    links: [
      { label: 'For utilities', href: '/utilities', external: false },
      { label: 'Add your city', href: ADD_CITY_URL, external: true },
      { label: 'Docs', href: '/docs', external: false },
    ],
  },
  {
    heading: 'Open source',
    links: [
      { label: 'Aavi on GitHub', href: GITHUB_URL, external: true },
      { label: 'Crew App on GitHub', href: CREW_URL, external: true },
      { label: 'MIT license', href: `${GITHUB_URL}/blob/main/LICENSE`, external: true },
    ],
  },
]

const BLURB =
  "Aavi reads each water utility's own public record of the pipe to your home and shows it in plain words, with the source and the date. Free for families. Nothing saved."
const NAME_NOTE = 'Aavi (AH-vee) is Tamil for steam, and for ghost.'
const DISCLAIMER = "Aavi shows what a utility's record says. It is not a water test and not medical advice."

function FooterAnchor({ link }: { link: FooterLink }) {
  if (!link.external) {
    return (
      <Link href={link.href} className="ap-footer-link">
        {link.label}
      </Link>
    )
  }
  return (
    <a href={link.href} className="ap-footer-link" target="_blank" rel="noopener noreferrer">
      {link.label}
      <span aria-hidden="true"> ↗</span>
      <span className="ap-sr"> (opens in a new tab)</span>
    </a>
  )
}

export function SiteFooter() {
  return (
    <footer className="ap-footer">
      <div className="ap-wrap ap-footer-inner">
        <div className="ap-footer-grid">
          <div className="ap-footer-brand">
            <Link href="/" className="ap-brand">
              <Motif width={22} height={13} className="ap-brand-mark" />
              <span className="ap-brand-word">Aavi</span>
            </Link>
            <p className="ap-footer-blurb">{BLURB}</p>
            <p className="ap-footer-name">{NAME_NOTE}</p>
          </div>
          {COLUMNS.map((column) => (
            <nav key={column.heading} aria-label={column.heading}>
              <p className="ap-footer-head">{column.heading}</p>
              <ul className="ap-footer-list">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <FooterAnchor link={link} />
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="ap-footer-base">
          <p>{DISCLAIMER}</p>
          <p>Built for Kiroween 2026</p>
        </div>
      </div>
    </footer>
  )
}
