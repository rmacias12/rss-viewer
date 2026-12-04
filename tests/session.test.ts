import { afterEach, expect, test, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import handler from '../api/index';
import { authorizeSession, createSession, SESSION_SECONDS, sessionCookie, sessionCookieName, verifyOrigin } from '../server/security';

const password = 'test-only-session-password-at-least-32-characters';
afterEach(() => vi.unstubAllEnvs());
function setup() {
  vi.stubEnv('APP_PASSWORD', password);
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('VERCEL_ENV', 'preview');
}
function response() {
  return { statusCode: 200, body: undefined as unknown, headers: {} as Record<string, string>,
    setHeader(key: string, value: string) { this.headers[key] = value; return this; },
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
}
async function call(method: string, body?: unknown, cookie?: string, origin = 'https://app.example.com') {
  const res = response();
  await handler({ method, query: { resource: 'session' }, body,
    headers: { host: 'app.example.com', origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
  } as unknown as VercelRequest, res as unknown as VercelResponse);
  return res;
}
test('successful login sets a protected persistent cookie, not a password/token in JSON', async () => {
  setup();
  const res = await call('POST', { password });
  expect(res.statusCode).toBe(200);
  expect(res.body).toEqual({ ok: true });
  const cookie = res.headers['Set-Cookie'];
  expect(cookie).toMatch(/^__Host-rss_session=/);
  for (const attribute of ['Path=/', 'HttpOnly', 'SameSite=Strict', 'Secure', `Max-Age=${SESSION_SECONDS}`]) expect(cookie).toContain(attribute);
  expect(cookie).not.toContain('Domain=');
  expect(cookie).not.toContain(password);
  expect(res.headers['Cache-Control']).toBe('private, no-store');
  // A separate refresh request authenticates from the cookie, with no password/header.
  const restored = await call('GET', undefined, cookie.split(';')[0]);
  expect(restored.statusCode).toBe(200);
});
test('wrong credentials never create a session', async () => {
  setup(); const res = await call('POST', { password: 'wrong' });
  expect(res.statusCode).toBe(401);
  expect(res.headers['Set-Cookie']).toBeUndefined();
});
test('sessions reject tampering, malformed and duplicate cookies, expiry and password rotation', () => {
  setup(); const now = 1800000000000;
  const token = createSession(password, now);
  const cookie = `${sessionCookieName()}=${token}`;
  expect(() => authorizeSession(cookie, password, now)).not.toThrow();
  expect(() => authorizeSession(cookie, password, now + SESSION_SECONDS * 1000)).toThrow();
  expect(() => authorizeSession(cookie, `${password}-rotated`, now)).toThrow();
  for (const value of [undefined, '', `${sessionCookieName()}=junk`, `${cookie}; ${cookie}`, cookie.slice(0, -1), `${cookie}x`, cookie.replace('v1.', 'v2.')]) {
    expect(() => authorizeSession(value, password, now)).toThrow();
  }
  const parts = token.split('.'); parts[1] = String(Number(parts[1]) + SESSION_SECONDS);
  expect(() => authorizeSession(`${sessionCookieName()}=${parts.join('.')}`, password, now)).toThrow();
  expect(createSession(password, now)).not.toBe(token);
});
test('logout deletes the browser cookie, including expired sessions', async () => {
  setup();
  const expired = createSession(password, Date.now() - SESSION_SECONDS * 2000);
  const res = await call('DELETE', {}, `${sessionCookieName()}=${expired}`);
  expect(res.statusCode).toBe(200);
  expect(res.headers['Set-Cookie']).toContain('__Host-rss_session=;');
  expect(res.headers['Set-Cookie']).toContain('Max-Age=0');
});
test('login and logout reject cross-origin, missing-Origin and cross-site requests', async () => {
  setup();
  for (const method of ['POST', 'DELETE']) {
    for (const origin of ['https://evil.example.com', 'http://app.example.com', 'null', '']) {
      const res = await call(method, { password }, undefined, origin);
      expect(res.statusCode).toBe(403);
      expect(res.headers['Set-Cookie']).toBeUndefined();
    }
  }
  expect(() => verifyOrigin({ host: 'app.example.com', origin: 'https://app.example.com', 'sec-fetch-site': 'cross-site' })).toThrow();
});
test('all cookie-authenticated API writes enforce the Origin guard before database work', async () => {
  setup();
  for (const resource of ['feeds', 'categories', 'rss']) {
    const res = response();
    await handler({ method: 'POST', query: { resource }, body: {}, headers: {
      host: 'app.example.com', origin: 'https://evil.example.com', 'content-type': 'application/json',
      cookie: `${sessionCookieName()}=${createSession()}`,
    } } as unknown as VercelRequest, res as unknown as VercelResponse);
    expect(res.statusCode).toBe(403);
  }
});
test('HTTP localhost development uses a distinct HttpOnly cookie without Secure', () => {
  vi.stubEnv('VERCEL', ''); vi.stubEnv('NODE_ENV', 'development');
  expect(sessionCookie('test')).toMatch(/^rss_session_dev=/);
  expect(sessionCookie('test')).toContain('HttpOnly');
  expect(sessionCookie('test')).not.toContain('; Secure');
  expect(() => verifyOrigin({ host: 'localhost:3000', origin: 'http://localhost:3000' })).not.toThrow();
});

test('Vercel dev can use HTTP localhost without weakening deployed cookies', () => {
  vi.stubEnv('VERCEL', '1'); vi.stubEnv('VERCEL_ENV', 'development'); vi.stubEnv('NODE_ENV', 'development');
  expect(sessionCookie('test')).toMatch(/^rss_session_dev=/);
  expect(() => verifyOrigin({ host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' })).not.toThrow();
});
