import { census, sourceAsOf, specs } from '@aavi/sources';
import { socrataAppToken } from '../../../src/env';
import { runPipeline } from '../../../src/pipeline';

export const dynamic = 'force-dynamic';

const COUNT_SOURCE = 'detroit';

export async function GET(request: Request): Promise<Response> {
  return runPipeline(request, 'count', async ({ beforeRequest, report }) => {
    const spec = specs.get(COUNT_SOURCE);
    if (spec === undefined) throw new Error('unregistered');
    report.addSourceKeys(spec.key);

    const appToken = socrataAppToken();
    const deps = appToken === undefined ? { beforeRequest } : { beforeRequest, appToken };

    const [counted, asOf] = await Promise.all([census(spec, deps), sourceAsOf(spec, deps)]);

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
  });
}
