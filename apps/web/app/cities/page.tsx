import type { Metadata } from 'next'
import { CitiesPage } from '../../src/site/cities/CitiesPage'
import { SiteRoot } from '../../src/site/SiteRoot'

export const metadata: Metadata = {
  title: 'Cities | Aavi',
  description:
    'Every water utility Aavi reads, with its live counts in each class, the trend of unknown lines and the health of its feed.',
}

export default function Page() {
  return (
    <SiteRoot>
      <CitiesPage />
    </SiteRoot>
  )
}
