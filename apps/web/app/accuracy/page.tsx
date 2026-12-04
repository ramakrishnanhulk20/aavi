import type { Metadata } from 'next'
import { AccuracyPage } from '../../src/site/accuracy/AccuracyPage'
import { SiteRoot } from '../../src/site/SiteRoot'

export const metadata: Metadata = {
  title: 'Check our work | Aavi',
  description:
    "Draw five random records from any city Aavi reads, see the raw value next to Aavi's class, read the last full accuracy test, and try to break the classifier.",
}

export default function Page() {
  return (
    <SiteRoot>
      <AccuracyPage />
    </SiteRoot>
  )
}
