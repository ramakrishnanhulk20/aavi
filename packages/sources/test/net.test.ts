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

  it('sends the given headers on the request', async () => {
    const fake = createFakeFetch(() => ({ body: '{}' }));
    await guardedFetch(URL_A, { fetch: fake.fetch }, TIMEOUT_MS, { 'x-app-token': 'tok-1' });
    expect(fake.requestHeaders[0]?.['x-app-token']).toBe('tok-1');
    expect(fake.requestHeaders[0]?.accept).toBe('application/json');
  });

  it('does not let a caller replace accept', async () => {
    const fake = createFakeFetch(() => ({ body: '{}' }));
    await guardedFetch(URL_A, { fetch: fake.fetch }, TIMEOUT_MS, { accept: 'text/html', Accept: 'text/xml' });
    expect(fake.requestHeaders[0]?.accept).toBe('application/json');
  });

  it('sends the same headers on each hop of a same-host redirect', async () => {
    const fake = createFakeFetch((url) =>
      url.pathname === '/old' ? { redirectTo: '/new' } : { body: '{}' },
    );
    const result = await guardedFetch('https://data.example.test/old', { fetch: fake.fetch }, TIMEOUT_MS, {
      'x-app-token': 'tok-2',
    });
    expect(result.ok).toBe(true);
    expect(fake.requestHeaders).toHaveLength(2);
    for (const sent of fake.requestHeaders) {
      expect(sent['x-app-token']).toBe('tok-2');
      expect(sent.accept).toBe('application/json');
    }
  });

  it('makes no second request on a cross-host redirect when headers are set', async () => {
    const fake = createFakeFetch(() => ({ redirectTo: 'https://other.example.test/x' }));
    const result = await guardedFetch(URL_A, { fetch: fake.fetch }, TIMEOUT_MS, { 'x-app-token': 'tok-3' });
    expect(result).toEqual({ ok: false, reason: 'redirect-host' });
    expect(fake.calls()).toBe(1);
  });

  it('keeps the size cap and certificate checks when headers are set', async () => {
    const headers = { 'x-app-token': 'tok-4' };
    const big = createFakeFetch(() => ({ body: bodyOfSize(MAX_BODY_BYTES + 1) }));
    expect(await guardedFetch(URL_A, { fetch: big.fetch }, TIMEOUT_MS, headers)).toEqual({
      ok: false,
      reason: 'too-large',
    });
    const cert = createFakeFetch(() => ({ fault: 'certificate-error' }));
    expect(await guardedFetch(URL_A, { fetch: cert.fetch }, TIMEOUT_MS, headers)).toEqual({
      ok: false,
      reason: 'tls',
    });
  });

  it('keeps the timeout when headers are set', async () => {
    vi.useFakeTimers();
    const fake = createFakeFetch(() => ({ fault: 'stalled-body', body: '{"a":' }));
    const pending = guardedFetch(URL_A, { fetch: fake.fetch }, 1_000, { 'x-app-token': 'tok-5' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await pending).toEqual({ ok: false, reason: 'timeout' });
  });

  it('names only the reason when a request that carried a header fails', async () => {
    const token = 'secret-token-value';
    for (const fault of ['transport-error', 'certificate-error', 'server-error'] as const) {
      const fake = createFakeFetch(() => ({ fault }));
      const result = await guardedFetch(URL_A, { fetch: fake.fetch }, TIMEOUT_MS, { 'x-app-token': token });
      expect(result.ok).toBe(false);
      expect(Object.keys(result).sort()).toEqual(['ok', 'reason']);
      const text = JSON.stringify(result);
      expect(text).not.toContain(token);
      expect(text).not.toContain('data.example.test');
    }
  });

  it('refuses a redirect to another host without requesting it', async () => {
    const fake = createFakeFetch(() => ({ redirectTo: 'https://other.example.test/x' }));
    const result = await guardedFetch(URL_A, { fetch: fake.fetch });
    expect(result).toEqual({ ok: false, reason: 'redirect-host' });
    expect(fake.calls()).toBe(1);
    expect(fake.urls).toEqual([URL_A]);
  });
});
