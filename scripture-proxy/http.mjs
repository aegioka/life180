import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import scripture from './api.mjs';

const entries = new Map();
const buckets = new Map();
const cache = {
  get(key) {
    const entry = entries.get(key);
    if (entry?.expires > Date.now()) return entry.data;
    entries.delete(key);
  },
  set(key, data, seconds) {
    if (seconds > 0) entries.set(key, { expires: Date.now() + seconds * 1000, data });
  },
};

function rateLimit(address) {
  const now = Date.now();
  const bucket = buckets.get(address);
  if (bucket?.until > now) return ++bucket.count <= 120;
  buckets.set(address, { count: 1, until: now + 60_000 });
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of entries) if (entry.expires <= now) entries.delete(key);
  for (const [key, bucket] of buckets) if (bucket.until <= now) buckets.delete(key);
}, 60_000).unref();

export function scriptureResponse(request, { apiKey, allowedOrigins, path, sameOrigin }) {
  const headers = new Headers(request.headers);
  if (sameOrigin && headers.get('Sec-Fetch-Site') === 'same-origin') {
    headers.set('Origin', sameOrigin);
  }
  const url = new URL('http://localhost');
  url.pathname = path;
  const address = request.ip || request.socket.remoteAddress;
  return scripture.fetch(new Request(url, { method: request.method, headers }), {
    apiKey, allowedOrigins, cache, allowRequest: () => rateLimit(address),
  });
}

export async function writeResponse(reply, response, method) {
  reply.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body || method === 'HEAD') {
    reply.end();
    return;
  }
  await pipeline(Readable.fromWeb(response.body), reply);
}
