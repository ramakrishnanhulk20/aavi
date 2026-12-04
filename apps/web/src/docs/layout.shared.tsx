import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'
import { GITHUB_URL, NAV_ITEMS } from '../site/nav'
import { ThemeSwitch } from '../site/ThemeSwitch'
import { DocsBrand } from './DocsBrand'

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: <DocsBrand />,
      url: '/',
    },
    links: [
      ...NAV_ITEMS.filter((item) => item.key !== 'docs').map((item) => ({ text: item.label, url: item.href })),
      { text: 'GitHub', url: GITHUB_URL, external: true },
    ],
    themeSwitch: { enabled: true, component: <ThemeSwitch /> },
  }
}
