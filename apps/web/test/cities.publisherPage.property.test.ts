// Covers the publisherPage value shapeCities returns for a spec whose stored link is not already
// in parsed form. It does not cover the other city fields, the route, or spec validation.
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';

const held = vi.hoisted(() => ({ page: 'https://example.com/' }));

vi.mock('@aavi/sources', async (importOriginal) => {
  const real = await importOriginal<typeof import('@aavi/sources')>();
  const dc = real.specs.get('dc')!;
  const only = new Map([
    [
      'dc',
      {
        ...dc,
        get publisherPage() {
          return held.page;
        },
      },
    ],
  ]);
  return { ...real, specs: only };
});

import { shapeCities } from '../src/cities';

// Mixed-case scheme and host, a space in the path and a default port: valid for `new URL`, but
// not equal to its own href.
const rawLink = fc
  .tuple(
    fc.domain(),
    fc.array(fc.stringMatching(/^[a-z0-9]{1,8}$/), { maxLength: 3 }),
    fc.boolean(),
    fc.boolean(),
  )
  .map(([host, path, space, port]) => {
    const tail = path.join('/') + (space ? ' x' : '');
    return `HTTPS://${host.toUpperCase()}${port ? ':443' : ''}/${tail}`;
  });

describe('publisherPage', () => {
  it('is always the parsed href of a valid https URL', () => {
    fc.assert(
      fc.property(rawLink, (raw) => {
        held.page = raw;
        const entry = shapeCities([], Date.now(), 'dc').body.cities[0]!;
        expect(entry.publisherPage).toBe(new URL(raw).href);
        expect(entry.publisherPage.startsWith('https://')).toBe(true);
      }),
    );
  });
});
