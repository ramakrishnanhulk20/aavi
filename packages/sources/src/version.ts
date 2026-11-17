import pkg from '../package.json' with { type: 'json' };

// Census rows are stamped with this value so a stored row can be tied to the
// classifier that produced it. A blank stamp would hide that, so it throws.
export function packageVersion(): string {
  const version: unknown = (pkg as { version?: unknown }).version;
  if (typeof version !== 'string' || version.trim() === '') {
    throw new Error('the package version could not be read');
  }
  return version;
}
