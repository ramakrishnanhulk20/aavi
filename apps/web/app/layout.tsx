import type { Metadata, Viewport } from 'next'
import { Big_Shoulders, IBM_Plex_Mono, Public_Sans } from 'next/font/google'
import type { ReactNode } from 'react'
import './globals.css'

// next/font ships the family as "Big Shoulders": one variable font whose optical-size axis
// gives the display cut at large sizes. The weights are chosen in CSS.
const bigShoulders = Big_Shoulders({
  subsets: ['latin'],
  weight: 'variable',
  axes: ['opsz'],
  display: 'swap',
  variable: '--font-big-shoulders',
})

const publicSans = Public_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-public-sans',
})

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  display: 'swap',
  variable: '--font-plex-mono',
})

export const metadata: Metadata = {
  title: 'Aavi: is there lead in the pipe to your home?',
  description:
    'Type a US address. Aavi reads the water utility\'s own public record and shows what it says about the service line to your home, on both sides, with the source and the date.',
}

export const viewport: Viewport = {
  themeColor: '#05070B',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${bigShoulders.variable} ${publicSans.variable} ${plexMono.variable}`}>
      <body>{children}</body>
    </html>
  )
}
