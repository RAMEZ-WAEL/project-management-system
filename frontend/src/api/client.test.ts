import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, api, buildQuery, onUnauthorized } from './client';

describe('buildQuery', () => {
  it('skips empty values and repeats arrays', () => {
    expect(buildQuery({ a: 1, b: '', c: undefined, d: null, s: ['x', 'y'], t: true })).toBe(
      '?a=1&s=x&s=y&t=true',
    );
    expect(buildQuery({})).toBe('');
  });
});

describe('api', () => {
  beforeEach(() => {
    document.cookie = 'pms_csrftoken=tok123';
  });

  it('sends the CSRF header on unsafe methods only', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await api('/x/', { method: 'POST', body: { a: 1 } });
    await api('/y/');
    const [postInit, getInit] = fetchMock.mock.calls.map((c) => (c as unknown as [string, RequestInit])[1]);
    expect((postInit.headers as Record<string, string>)['X-CSRFToken']).toBe('tok123');
    expect(postInit.body).toBe('{"a":1}');
    expect((getInit.headers as Record<string, string>)['X-CSRFToken']).toBeUndefined();
  });

  it('normalizes validation errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ detail: 'Bad', code: 'invalid', errors: { title: ['Required'] } }), {
            status: 400,
          }),
      ),
    );
    const err = await api<never>('/tasks/', { method: 'POST', body: {} }).catch((e: ApiError) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(err.fieldErrors).toEqual({ title: ['Required'] });
  });

  it('reports network failures distinctly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('offline'))),
    );
    const err = await api<never>('/x/').catch((e: ApiError) => e);
    expect(err.isNetwork).toBe(true);
    expect(err.message).toMatch(/Cannot reach the server/);
  });

  it('notifies listeners when the session is gone', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"detail":"x","code":"not_authenticated"}', { status: 403 })),
    );
    const listener = vi.fn();
    const off = onUnauthorized(listener);
    await api('/x/').catch(() => undefined);
    off();
    expect(listener).toHaveBeenCalledOnce();
  });

  it('returns undefined for 204', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    await expect(api('/x/', { method: 'DELETE' })).resolves.toBeUndefined();
  });
});
