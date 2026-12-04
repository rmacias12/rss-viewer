import { test, afterEach, vi } from 'vitest';
import assert from 'node:assert/strict';
import { verifyPassword, authorizeSession, createSession, sessionCookieName, positiveId, name, feedUrl, HttpError } from '../server/security.js';
import { isPublicAddress, fetchFeed } from '../server/rss.js';
import handler from '../api/index.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

afterEach(() => vi.unstubAllEnvs());

const password = 'test-only-password-with-at-least-32-characters';
test('authentication fails closed and compares the complete login password', () => {
  for (const value of [undefined, '', 'short']) assert.throws(() => verifyPassword(undefined, value ?? ''), { status: 503 });
  for (const value of [undefined, '', 'wrong', `${password}extra`]) assert.throws(() => verifyPassword(value, password), { status: 401 });
  assert.doesNotThrow(() => verifyPassword(password, password));
});
test('IDs and names are validated server-side', () => {
  for (const value of [null, '1', 0, -1, 1.5, Infinity]) assert.throws(() => positiveId(value), HttpError);
  assert.equal(positiveId(1), 1);
  assert.equal(name(' name '), 'name');
  assert.equal(name(null, true), null);
  for (const value of [null, '', {}, 'x'.repeat(256)]) assert.throws(() => name(value), HttpError);
});
test('URLs reject credentials, non-web schemes and oversized input', () => {
  for (const value of ['file:///etc/passwd', 'javascript:alert(1)', 'https://user:pass@example.com/', 'invalid', 'x'.repeat(2049)]) {
    assert.throws(() => feedUrl(value), HttpError);
  }
  assert.equal(feedUrl(' https://example.com/feed '), 'https://example.com/feed');
});
test('SSRF guard excludes private, loopback, link-local, mapped and reserved IPs', () => {
  for (const address of ['127.0.0.1', '0.0.0.0', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '224.0.0.1', '::1', '::', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '2001:db8::1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal(isPublicAddress('1.1.1.1'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
});
test('RSS fetch refuses internal hosts and unusual ports before making requests', async () => {
  for (const url of ['http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/', 'https://example.com:444/']) {
    await assert.rejects(fetchFeed(url), { status: 400 });
  }
});
function response() {
  const result = { statusCode: 200, body: undefined as unknown, headers: {} as Record<string, unknown>,
    setHeader(key: string, value: unknown) { this.headers[key] = value; return this; },
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
  return result;
}
test('every API resource rejects anonymous calls before database initialization', async () => {
  vi.stubEnv('APP_PASSWORD', password);
  for (const resource of ['state', 'feeds', 'categories', 'rss', 'session']) {
    const res = response();
    await handler({ query: { resource }, method: 'GET', headers: {}, body: {} } as unknown as VercelRequest, res as unknown as VercelResponse);
    assert.equal(res.statusCode, 401);
    assert.equal(res.headers['Cache-Control'], 'private, no-store');
  }
});
test('API checks content type, route, body size and method without touching DB', async () => {
  vi.stubEnv('APP_PASSWORD', password);
  const cases = [
    { method: 'GET', resource: 'session', headers: {}, body: undefined, expected: 200 },
    { method: 'OPTIONS', resource: 'session', headers: {}, body: {}, expected: 405 },
    { method: 'POST', resource: 'rss', headers: {}, body: {}, expected: 415 },
    { method: 'GET', resource: 'unknown', headers: {}, body: {}, expected: 404 },
    { method: 'POST', resource: 'rss', headers: { 'content-type': 'application/json' }, body: { url: 'x'.repeat(9000) }, expected: 413 },
  ];
  for (const item of cases) {
    const res = response();
    await handler({ ...item, query: { resource: item.resource }, headers: { host: 'localhost:3000', origin: 'http://localhost:3000', cookie: `${sessionCookieName()}=${createSession()}`, ...item.headers } } as unknown as VercelRequest, res as unknown as VercelResponse);
    assert.equal(res.statusCode, item.expected);
  }
});

test('old browser bearer credentials no longer authorize API requests', async () => {
  vi.stubEnv('APP_PASSWORD', password);
  const res = response();
  await handler({ query: { resource: 'session' }, method: 'GET', headers: { authorization: `Bearer ${password}` } } as unknown as VercelRequest, res as unknown as VercelResponse);
  assert.equal(res.statusCode, 401);
  assert.throws(() => authorizeSession(undefined), { status: 401 });
});
