import { notFound } from 'next/navigation'

// The guard runs before anything else loads, so a production request never reads a saved file or the site fonts.
export default async function LabSite({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (process.env.NODE_ENV === 'production') notFound()
  const { join } = await import('node:path')
  const { loadFixtures } = await import('../../../src/ui/loadFixtures')
  const { frameNames, parseFrameQuery } = await import('../../../src/ui/labFrameScript')
  const { SiteRoot } = await import('../../../src/site/SiteRoot')
  const { SiteDriver } = await import('./SiteDriver')

  const set = loadFixtures(join(process.cwd(), 'test', 'fixtures', 'live'))
  const params = await searchParams
  if (params.f === undefined) {
    return (
      <SiteRoot>
        <SiteDriver set={set} file={null} delayMs={400} motion="full" />
      </SiteRoot>
    )
  }
  const q = parseFrameQuery(params, frameNames(set))
  if (q === null) notFound()
  return (
    <SiteRoot>
      <SiteDriver set={set} file={q.file} delayMs={q.delayMs} motion={q.motion} />
    </SiteRoot>
  )
}
