import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { lookup } from 'node:dns/promises';
import ipaddr from 'ipaddr.js';
import { feedUrl, HttpError } from './security.js';

export function isPublicAddress(address: string): boolean {
  try { return ipaddr.process(address).range() === 'unicast'; } catch { return false; }
}
// Resolve once, reject non-public networks, then pin the connection to that address.
// Revalidate every redirect; never forward app auth or cookies to a feed host.
export async function fetchFeed(value: unknown, redirects = 0, deadline = Date.now() + 12000): Promise<string> {
  const url = new URL(feedUrl(value));
  if (url.port && url.port !== '80' && url.port !== '443') throw new HttpError(400, 'Only standard HTTP(S) ports are supported.');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = await lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) throw new HttpError(400, 'Feed host must use public IP addresses.');
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new HttpError(504, 'Feed request timed out.');
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = transport(url, {
      agent: false,
      family: addresses[0].family,
      lookup: (_host, _options, callback) => callback(null, addresses[0].address, addresses[0].family),
      headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml', 'User-Agent': 'RSSViewer/1.0', 'Accept-Encoding': 'identity' },
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode ?? 0)) {
        res.resume();
        if (!res.headers.location || redirects >= 3) { reject(new HttpError(502, 'Too many feed redirects.')); return; }
        resolve(fetchFeed(new URL(res.headers.location, url).href, redirects + 1, deadline));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new HttpError(502, 'Feed source returned an error.')); return; }
      const chunks: Buffer[] = [];
      let bytes = 0;
      res.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 2 * 1024 * 1024) { res.destroy(); reject(new HttpError(502, 'Feed exceeds 2 MiB.')); }
        else chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new HttpError(504, 'Feed request timed out.')), remaining);
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
    req.end();
  });
}
