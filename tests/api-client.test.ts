// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/lib/api';
afterEach(() => vi.unstubAllGlobals());
test('ordinary API calls use same-origin cookies, not password or Authorization headers', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ feeds: [] }) });
  vi.stubGlobal('fetch', fetch);
  await api('state');
  expect(fetch).toHaveBeenCalledWith('/api?resource=state', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store', headers: {}, body: undefined }));
});
test('expired-cookie responses notify the gate and preserve the HTTP status', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: 'Session expired' }) }));
  const expired = vi.fn(); window.addEventListener('auth-expired', expired);
  try { await expect(api('state')).rejects.toMatchObject({ status: 401 }); expect(expired).toHaveBeenCalledOnce(); }
  finally { window.removeEventListener('auth-expired', expired); }
});
