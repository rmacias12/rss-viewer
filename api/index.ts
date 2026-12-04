import type { VercelRequest, VercelResponse } from '@vercel/node';
import { asc, desc, eq } from 'drizzle-orm';
import { authorizeSession, configuredPassword, createSession, sessionCookie, verifyOrigin, verifyPassword, feedUrl, HttpError, name, positiveId } from '../server/security.js';
import { fetchFeed } from '../server/rss.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    configuredPassword();
    const resource = req.query.resource;
    const method = req.method;
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method ?? '')) throw new HttpError(405, 'Method not allowed.');
    if (method !== 'GET' && !req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'JSON required.');
    const body = req.body ?? {};
    if (Buffer.byteLength(JSON.stringify(body)) > 8192) throw new HttpError(413, 'Request too large.');
    if (method !== 'GET') verifyOrigin(req.headers);
    if (resource === 'session' && method === 'POST') {
      verifyPassword(body.password);
      res.setHeader('Set-Cookie', sessionCookie(createSession()));
      return res.json({ ok: true });
    }
    // Logout clears the current browser cookie even if the session has expired.
    if (resource === 'session' && method === 'DELETE') {
      res.setHeader('Set-Cookie', sessionCookie('', true));
      return res.json({ ok: true });
    }
    authorizeSession(req.headers.cookie);
    if (resource === 'session' && method === 'GET') return res.json({ ok: true });
    if (resource === 'rss' && method === 'POST') return res.json({ xml: await fetchFeed(body.url) });
    if (!['state', 'feeds', 'categories'].includes(String(resource))) throw new HttpError(404, 'Not found.');
    const { db, schema: { feeds, rssFeedCategories: categories } } = await import('../server/db.js');
    if (resource === 'state' && method === 'GET') {
      const [rows, categoryRows] = await Promise.all([
        db.select().from(feeds).leftJoin(categories, eq(feeds.categoryId, categories.id)).orderBy(desc(feeds.createdAt)),
        db.select().from(categories).orderBy(asc(categories.name)),
      ]);
      return res.json({ feeds: rows.map(row => ({ ...row.feeds, category: row.rss_feed_categories })), categories: categoryRows });
    }
    if (resource === 'feeds' && (method === 'POST' || method === 'PUT')) {
      const values = { url: feedUrl(body.url), name: name(body.name, true), categoryId: body.categoryId == null ? null : positiveId(body.categoryId) };
      if (values.categoryId !== null) {
        const [category] = await db.select().from(categories).where(eq(categories.id, values.categoryId));
        if (!category) throw new HttpError(400, 'Category not found.');
      }
      if (method === 'POST') {
        const [row] = await db.insert(feeds).values(values).onConflictDoNothing({ target: feeds.url }).returning();
        const existing = row ?? (await db.select().from(feeds).where(eq(feeds.url, values.url)))[0];
        return res.status(row ? 201 : 200).json(existing);
      }
      const [row] = await db.update(feeds).set(values).where(eq(feeds.id, positiveId(body.id))).returning();
      if (!row) throw new HttpError(404, 'Feed not found.');
      return res.json(row);
    }
    if (resource === 'categories' && method === 'POST') {
      const value = name(body.name)!;
      const [row] = await db.insert(categories).values({ name: value }).onConflictDoNothing({ target: categories.name }).returning();
      return res.status(row ? 201 : 200).json(row ?? (await db.select().from(categories).where(eq(categories.name, value)))[0]);
    }
    if ((resource === 'feeds' || resource === 'categories') && method === 'DELETE') {
      const table = resource === 'feeds' ? feeds : categories;
      const rows = await db.delete(table).where(eq(table.id, positiveId(body.id))).returning({ id: table.id });
      if (!rows.length) throw new HttpError(404, 'Record not found.');
      return res.json({ ok: true });
    }
    throw new HttpError(405, 'Method not allowed.');
  } catch (error) {
    // Do not return/log database driver errors: they may contain SQL, URLs or secrets.
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (code === '23505') return res.status(409).json({ error: 'That URL or name already exists.' });
    if (code === '23503') return res.status(400).json({ error: 'Referenced category no longer exists.' });
    return res.status(500).json({ error: 'Request failed. Check server configuration or try again.' });
  }
}
