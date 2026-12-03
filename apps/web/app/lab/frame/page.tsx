import { notFound } from 'next/navigation'

// The guard runs before anything else loads, so a production request never reads a saved file.
export default async function LabFrame({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (process.env.NODE_ENV === 'production') notFound()
  const { join } = await import('node:path')
  const { loadFixtures } = await import('../../../src/ui/loadFixtures')
  const { frameNames, parseFrameQuery } = await import('../../../src/ui/labFrameScript')
  const { FrameDriver } = await import('./FrameDriver')

  const set = loadFixtures(join(process.cwd(), 'test', 'fixtures', 'live'))
  const q = parseFrameQuery(await searchParams, frameNames(set))
  if (q === null) notFound()
  return <FrameDriver set={set} file={q.file} delayMs={q.delayMs} motion={q.motion} />
}
