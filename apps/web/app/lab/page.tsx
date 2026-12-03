import { notFound } from 'next/navigation'

// The guard runs before anything else loads, so a production request never reads a saved file.
export default async function LabPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { loadFixtures } = await import('../../src/ui/loadFixtures')
  const { readTokens } = await import('./tokens')
  const { LabShell } = await import('./LabShell')
  const { railGroups } = await import('../../src/ui/labFrameScript')

  const set = loadFixtures(join(process.cwd(), 'test', 'fixtures', 'live'))
  const tokens = readTokens(readFileSync(join(process.cwd(), 'app', 'globals.css'), 'utf8'))
  return <LabShell rail={railGroups(set)} newestSavedAt={set.newestSavedAt} tokens={tokens} />
}
