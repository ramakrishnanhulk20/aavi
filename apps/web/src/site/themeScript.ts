export const THEME_STORAGE_KEY = 'aavi-theme'
export const SITE_ROOT_ID = 'aavi-site'

export type Theme = 'light' | 'dark'

// Only the two exact words count, so a stale or hand-edited value never picks a colour scheme.
export function readStoredTheme(value: string | null): Theme | null {
  return value === 'light' || value === 'dark' ? value : null
}

export function nextTheme(current: Theme): Theme {
  return current === 'dark' ? 'light' : 'dark'
}

// Runs before the page paints, so a saved choice never flashes the other scheme. Storage can be
// blocked in private windows, and a script error here must never stop the page, so it swallows everything.
export function themeScript(): string {
  return (
    '(function(){try{' +
    `var t=localStorage.getItem('${THEME_STORAGE_KEY}');` +
    "if(t==='light'||t==='dark'){" +
    `var r=document.getElementById('${SITE_ROOT_ID}');` +
    "if(r)r.setAttribute('data-theme',t)" +
    '}' +
    '}catch(e){}})()'
  )
}
