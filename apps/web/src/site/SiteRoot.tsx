import type { ReactNode } from 'react'
import { fontVariables } from './fonts'
import './site.css'
import { SITE_ROOT_ID, themeScript } from './themeScript'
import { RestoreTheme } from './ThemeSwitch'

// The script sits first inside the root so a saved theme is on the element before anything below it paints.
// The attribute it adds is not in the server markup, so the root is told to expect that difference.
export function SiteRoot({ children }: { children: ReactNode }) {
  return (
    <div id={SITE_ROOT_ID} className={`site ${fontVariables}`} suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: themeScript() }} />
      <RestoreTheme />
      {children}
    </div>
  )
}
