import { shapeCities } from '../../../src/cities'
import { readStoreRows } from '../../../src/db'
import { runPipeline } from '../../../src/pipeline'

export const dynamic = 'force-dynamic'

export async function GET(request: Request): Promise<Response> {
  return runPipeline(request, 'cities', async ({ guard, report }) => {
    // The guard has already checked `source` against the registry, so it goes to the query as the one value.
    const rows = await readStoreRows(guard.source)
    const { body, flagged } = shapeCities([...rows.census, ...rows.fields], Date.now(), guard.source)
    // Keys only. A dropped row's contents never reach the log.
    report.addSourceKeys(...flagged)
    return { body, state: flagged.length > 0 ? 'flagged' : 'ok' }
  })
}
