import type { Metadata } from 'next'
import { SiteRoot } from '../../src/site/SiteRoot'
import { UtilitiesPage } from '../../src/site/utilities/UtilitiesPage'

export const metadata: Metadata = {
  title: 'For utilities | Aavi',
  description:
    "Aavi puts a utility's own service line inventory in front of each customer, walks them through EPA's check at the meter, and hands the utility their answer in one format.",
}

export default function Page() {
  return (
    <SiteRoot>
      <UtilitiesPage />
    </SiteRoot>
  )
}
