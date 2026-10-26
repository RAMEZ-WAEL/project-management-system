import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';

import { makeQueryClient } from '../App';
import { ToastProvider } from '../components/Toast';

type Handler = (url: string, init: RequestInit) => { status: number; body?: unknown } | undefined;

/** Replace fetch with a router of canned API responses; records every call. */
export function mockApi(handler: Handler) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      const res = handler(url, init) ?? { status: 404, body: { detail: 'Not found.', code: 'not_found' } };
      return new Response(res.status === 204 ? null : JSON.stringify(res.body ?? {}), {
        status: res.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
}

export function renderWithProviders(ui: ReactNode, { route = '/', path = '*' } = {}) {
  const client = makeQueryClient();
  client.setDefaultOptions({ queries: { retry: false } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[route]}>
          <Routes>
            <Route path={path} element={ui} />
            <Route path="*" element={<div>other page</div>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
