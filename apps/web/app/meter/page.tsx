import type { Metadata } from 'next'
import { MeterPage } from '../../src/site/meter/MeterPage'
import { SiteRoot } from '../../src/site/SiteRoot'

export const metadata: Metadata = {
  title: 'Check your pipe | Aavi',
  description:
    "EPA's coin and magnet check at your water meter, one question at a time, with a one-page report for your utility. Nothing leaves your browser.",
}

export default function Page() {
  return (
    <SiteRoot>
      <MeterPage />
    </SiteRoot>
  )
}
