import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import type { ReactNode } from 'react'
import '../../src/docs/docs.css'
import { DocsFonts } from '../../src/docs/DocsFonts'
import { DocsProvider } from '../../src/docs/DocsProvider'
import { baseOptions } from '../../src/docs/layout.shared'
import { source } from '../../src/docs/source'
import { fontVariables } from '../../src/site/fonts'
import { SiteRoot } from '../../src/site/SiteRoot'

export const metadata = { title: { template: '%s | Aavi docs', default: 'Aavi docs' } }

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <SiteRoot>
      <DocsFonts className={fontVariables} />
      <DocsProvider>
        <DocsLayout tree={source.getPageTree()} {...baseOptions()}>
          {children}
        </DocsLayout>
      </DocsProvider>
    </SiteRoot>
  )
}
