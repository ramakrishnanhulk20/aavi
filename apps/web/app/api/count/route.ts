import { census, checkFields, sourceAsOf, specs } from '@aavi/sources';
import { remaining, startDeadline, TIMED_OUT, withBudget } from '../../../src/budget';
import { socrataAppToken } from '../../../src/env';
import { runPipeline, type HandlerContext, type HandlerOutcome } from '../../../src/pipeline';

export const dynamic = 'force-dynamic';

const COUNT_SOURCE = 'detroit';
const REFRESH_BUDGET_MS = 20_000;
const FAILED_REFRESH_CACHE = 'public, s-maxage=30';

// A failed or refused refresh is cached for 30 seconds so a burst of callers cannot restart it (C38).
function nonAnswer(status: number): HandlerOutcome {
  return {
    state: 'source-unavailable',
    ok: false,
    status,
    body: { state: 'source-unavailable' },
    cacheOverride: FAILED_REFRESH_CACHE,
  };
}

function stateNonAnswer(state: 'source-changed' | 'source-unavailable'): HandlerOutcome {
  return { state, ok: false, status: 200, body: { state }, cacheOverride: FAILED_REFRESH_CACHE };
}

// One refresh per server instance. Callers that arrive while it runs share its result and draw nothing.
let inFlight: Promise<HandlerOutcome> | undefined;

async function refresh({ beforeRequest }: HandlerContext): Promise<HandlerOutcome> {
  const spec = specs.get(COUNT_SOURCE);
  if (spec === undefined) return nonAnswer(503);

  const deadline = startDeadline(REFRESH_BUDGET_MS);
  if (!(await beforeRequest('count-refresh'))) return nonAnswer(200);

  const appToken = socrataAppToken();
  const deps = appToken === undefined ? { beforeRequest } : { beforeRequest, appToken };

  // The field list is checked before the census, on the engine's 15 minute cache and the per-source draw.
  // A changed or unreadable list gives that state with no number and no census call (C14, C38).
  if (remaining(deadline) <= 0) return nonAnswer(503);

  let fieldCheck;
  try {
    fieldCheck = await withBudget(checkFields(spec, deps), remaining(deadline));
  } catch {
    return nonAnswer(503);
  }
  if (fieldCheck === TIMED_OUT) return nonAnswer(503);
  if (fieldCheck !== 'ok') return stateNonAnswer(fieldCheck);

  const left = remaining(deadline);
  if (left <= 0) return nonAnswer(503);

  let result;
  try {
    result = await withBudget(Promise.all([census(spec, deps), sourceAsOf(spec, deps)]), left);
  } catch {
    return nonAnswer(503);
  }
  if (result === TIMED_OUT) return nonAnswer(503);
  const [counted, asOf] = result;

  // takenAt is the time of our upstream call. asOf is the source's own date (C5).
  // A failed date read still answers 200, but the reply must not fill the shared cache (C50).
  return {
    state: 'counted',
    ok: asOf !== 'date unavailable',
    body: {
      source: counted.source,
      name: spec.name,
      askedAt: counted.takenAt,
      asOf,
      total: counted.total,
      counts: counted.counts,
      basis: counted.basis,
      version: counted.version,
    },
  };
}

export async function GET(request: Request): Promise<Response> {
  return runPipeline(request, 'count', async (context) => {
    const spec = specs.get(COUNT_SOURCE);
    if (spec === undefined) throw new Error('unregistered');
    context.report.addSourceKeys(spec.key);

    if (inFlight !== undefined) return inFlight;
    const shared = refresh(context).finally(() => {
      inFlight = undefined;
    });
    inFlight = shared;
    return shared;
  });
}
