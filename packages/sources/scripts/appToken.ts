import type { Deps } from '../src/types.js';

// Never prints. The token is a secret and may only travel as a request header to the spec's own host.
export function depsFromEnv(env: Record<string, string | undefined>): Deps {
  const token = env['SOCRATA_APP_TOKEN'];
  return typeof token === 'string' && token !== '' ? { appToken: token } : {};
}
