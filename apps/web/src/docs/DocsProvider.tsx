'use client'

import { RootProvider } from 'fumadocs-ui/provider/next'
import type { ReactNode } from 'react'
import DocsSearchDialog from './DocsSearchDialog'

// The theme option is off because the site keeps its own light and dark choice on its root element.
export function DocsProvider({ children }: { children: ReactNode }) {
  return (
    <RootProvider theme={{ enabled: false }} search={{ SearchDialog: DocsSearchDialog }}>
      {children}
    </RootProvider>
  )
}
