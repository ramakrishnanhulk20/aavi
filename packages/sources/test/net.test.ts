// Does not cover real certificate checking, because the suite makes no live calls.
// A certificate failure is simulated by the transport throwing an error code.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_BODY_BYTES, TIMEOUT_MS, guardedFetch } from '../src/net.js';
import { bodyOfSize, createFakeFetch } from './helpers/fakeFetch.js';

const URL_A = 'https://data.example.test/query?f=json';

afterEach(() => {
  vi.useRealTimers();
});

describe('guardedFetch', () => {
  it('times out after 10 seconds including the body', async () => {
    vi.useFakeTimers();
    const fake = createFakeFetch(() => ({ fault: 'stalled-body', body: '{"a":' }));
    const pending = guardedFetch(URL_A, { fetch: fake.fetch });
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: false, reason: 'timeout' });
  });

  it('uses the given timeoutMs for the timer', async () => {
    vi.useFakeTimers();
    const fake = createFakeFetch(() => ({ fault: 'stalled-body', body: '{"a":' }));
    const pending = guardedFetch(URL_A, { fetch: fake.fetch }, 2_500);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(2_499);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: false, reason: 'timeout' });
  });

  it('defaults the timeout to 10,000 ms', () => {
    expect(TIMEOUT_MS).toBe(10_000);
  });

  it('still refuses an oversize body with a long timeout', async () => {
    const fake = createFakeFetch(() => ({ body: bodyOfSize(MAX_BODY_BYTES + 1) }));
    expect(await guardedFetch(URL_A, { fetch: fake.fetch }, 120_000)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('still refuses a cross-host redirect with a long timeout', async () => {
    const fake = createFakeFetch(() => ({ redirectTo: 'https://other.example.test/x' }));
    const result = await guardedFetch(URL_A, { fetch: fake.fetch }, 120_000);
    expect(result).toEqual({ ok: false, reason: 'redirect-host' });
    expect(fake.urls).toEqual([URL_A]);
  });

  it('accepts exactly 1,048,576 bytes', async () => {
    const fake = createFakeFetch(() => ({ body: bodyOfSize(MAX_BODY_BYTES) }));
    const result = await guardedFetch(URL_A, { fetch: fake.fetch });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.text.length).toBe(1_048_576);
  });

  it('refuses 1,048,577 bytes', async () => {
    const fake = createFakeFetch(() => ({ body: bodyOfSize(MAX_BODY_BYTES + 1) }));
    expect(await guardedFetch(URL_A, { fetch: fake.fetch })).toEqual({ ok: false, reason: 'too-large' });
  });

  it('a certificate error from the transport gives a failed call and no data', async () => {
    const fake = createFakeFetch(() => ({ fault: 'certificate-error' }));
    const result = await guardedFetch(URL_A, { fetch: fake.fetch });
    expect(result).toEqual({ ok: false, reason: 'tls' });
    expect('text' in result).toBe(false);
  });

  it('follows a redirect to the same host', async () => {
    const fake = createFakeFetch((url) =>
      url.pathname === '/old' ? { redirectTo: '/new' } : { body: '{"ok":true}' },
    );
    const result = await guardedFetch('https://data.example.test/old', { fetch: fake.fetch });
    expect(result).toEqual({ ok: true, text: '{"ok":true}' });
    expect(fake.calls()).toBe(2);
  });

  it('refuses a redirect to another host without requesting it', async () => {
    const fake = createFakeFetch(() => ({ redirectTo: 'https://other.example.test/x' }));
    const result = await guardedFetch(URL_A, { fetch: fake.fetch });
    expect(result).toEqual({ ok: false, reason: 'redirect-host' });
    expect(fake.calls()).toBe(1);
    expect(fake.urls).toEqual([URL_A]);
  });
});
