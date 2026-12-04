import { Funnel_Display, Funnel_Sans } from 'next/font/google'

// Both are variable fonts, so one file each covers every weight the page asks for.
export const funnelDisplay = Funnel_Display({
  subsets: ['latin'],
  weight: 'variable',
  display: 'swap',
  variable: '--font-funnel-display',
})

export const funnelSans = Funnel_Sans({
  subsets: ['latin'],
  weight: 'variable',
  display: 'swap',
  variable: '--font-funnel-sans',
})

export const fontVariables: string = `${funnelDisplay.variable} ${funnelSans.variable}`
