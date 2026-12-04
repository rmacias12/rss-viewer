import { timingSafeEqual, createHash, createHmac, randomBytes } from 'node:crypto';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function positiveId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw new HttpError(400, 'Invalid ID.');
  return value;
}
export function name(value: unknown, optional = false): string | null {
  if (optional && (value === null || value === undefined || value === '')) return null;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 255) throw new HttpError(400, 'Name must contain 1–255 characters.');
  return value.trim();
}
export function feedUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) throw new HttpError(400, 'Invalid feed URL.');
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    return url.href;
  } catch { throw new HttpError(400, 'Enter an HTTP(S) URL without credentials.'); }
}

export const SESSION_SECONDS = 7 * 24 * 60 * 60;
export function configuredPassword(password = process.env.APP_PASSWORD): string {
  if (!password || password.length < 32) throw new HttpError(503, 'Server authentication is not configured.');
  return password;
}
function equal(left: string, right: string): boolean {
  return timingSafeEqual(createHash('sha256').update(left).digest(), createHash('sha256').update(right).digest());
}
export function verifyPassword(value: unknown, password = process.env.APP_PASSWORD): void {
  const expected = configuredPassword(password);
  if (typeof value !== 'string' || !equal(value, expected)) throw new HttpError(401, 'Incorrect app password.');
}
function signature(value: string, password: string): string {
  const key = createHmac('sha256', password).update('rss-viewer/session-key/v1').digest();
  return createHmac('sha256', key).update(value).digest('base64url');
}
export function createSession(password = process.env.APP_PASSWORD, now = Date.now()): string {
  const secret = configuredPassword(password);
  const payload = `v1.${Math.floor(now / 1000) + SESSION_SECONDS}.${randomBytes(32).toString('base64url')}`;
  return `${payload}.${signature(payload, secret)}`;
}
export function secureCookies(): boolean {
  return process.env.NODE_ENV === 'production' || (process.env.VERCEL === '1' && process.env.VERCEL_ENV !== 'development');
}
export function sessionCookieName(): string { return secureCookies() ? '__Host-rss_session' : 'rss_session_dev'; }
export function sessionCookie(token: string, clear = false): string {
  return `${sessionCookieName()}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${clear ? 0 : SESSION_SECONDS}${secureCookies() ? '; Secure' : ''}`;
}
export function authorizeSession(cookie: string | undefined, password = process.env.APP_PASSWORD, now = Date.now()): void {
  const secret = configuredPassword(password);
  const values = (cookie ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(`${sessionCookieName()}=`));
  if (values.length !== 1 || values[0].length > 512) throw new HttpError(401, 'Please sign in.');
  const token = values[0].slice(sessionCookieName().length + 1);
  const match = /^(v1\.(\d{10})\.[A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match || !equal(match[3], signature(match[1], secret)) || Number(match[2]) <= Math.floor(now / 1000)) {
    throw new HttpError(401, 'Your session has expired. Please sign in again.');
  }
}
export function verifyOrigin(headers: { origin?: string; host?: string; 'sec-fetch-site'?: string }): void {
  const { origin, host } = headers;
  if (!origin || !host || headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'Same-origin requests required.');
  try {
    const expected = new URL(`${secureCookies() ? 'https' : 'http'}://${host}`).origin;
    if (new URL(origin).origin === expected && origin !== 'null') return;
  } catch { /* Treat malformed Origin/Host values as untrusted. */ }
  throw new HttpError(403, 'Same-origin requests required.');
}
