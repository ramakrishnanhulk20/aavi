export type NavKey = 'home' | 'cities' | 'meter' | 'accuracy' | 'utilities' | 'docs'

export interface NavItem {
  key: Exclude<NavKey, 'home'>
  label: string
  href: string
}

export const NAV_ITEMS: readonly NavItem[] = [
  { key: 'cities', label: 'Cities', href: '/cities' },
  { key: 'meter', label: 'Check your pipe', href: '/meter' },
  { key: 'accuracy', label: 'Accuracy', href: '/accuracy' },
  { key: 'utilities', label: 'For utilities', href: '/utilities' },
  { key: 'docs', label: 'Docs', href: '/docs' },
]

export const GITHUB_URL = 'https://github.com/ramakrishnanhulk20/aavi'
export const CREW_URL = 'https://github.com/ramakrishnanhulk20/aavi-watch'
// The README heading "Add your city with Kiro", as GitHub writes its anchor.
export const ADD_CITY_URL = `${GITHUB_URL}#add-your-city-with-kiro`
// The homepage focuses the address box when it opens on this hash.
export const LOOKUP_HREF = '/#lookup'
