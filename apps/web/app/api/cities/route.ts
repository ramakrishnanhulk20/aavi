import { TIMED_OUT, withBudget } from '../../../src/budget'
import { shapeCities } from '../../../src/cities'
import { readStoreRows } from '../../../src/db'
import { runPipeline } from '../../../src/pipeline'

export const dynamic = 'force-dynamic'

const CITIES_BUDGET_MS = 8_000

export async function GET(request: Request): Promise<Response> {
  return runPipeline(request, 'cities', async ({ guard, report }) => {
    // The guard has already checked `source` against the registry, so it goes to the query as the one value.
    const rows = await withBudget(readStoreRows(guard.source), CITIES_BUDGET_MS)
    // A throw here becomes the pipeline's store-unavailable reply, which carries no class.
    if (rows === TIMED_OUT) throw new Error('timed-out')
    const { body, flagged } = shapeCities([...rows.census, ...rows.fields], Date.now(), guard.source)
    // Keys only. A dropped row's contents never reach the log.
    report.addSourceKeys(...flagged)
    return { body, state: flagged.length > 0 ? 'flagged' : 'ok' }
  })
}
