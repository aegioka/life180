import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import scripture from './api.mjs';

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '127.0.0.1';
const apiKey = process.env.API_BIBLE_KEY;
if (!apiKey) throw new Error('Set API_BIBLE_KEY in the server environment.');

const localhostOrigins = ['http://localhost:' + port, 'http://127.0.0.1:' + port];
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'https://aegioka.github.io')
  .split(',').map(origin => origin.trim()).filter(Boolean).concat(localhostOrigins);
const root = new URL('../', import.meta.url);
const files = new Set([
  'index.html', 'styles.css', 'app.js', 'books.js', 'cloud.js', 'firebase-config.js',
  'plan.js', 'schedule.js', 'scripture.js', 'scripture-copyright.html', 'assets/life180-logo.png',
]);
const mime = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  png: 'image/png',
};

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

async function serve(request) {
  const localOrigin = localhostOrigins[0];
  const url = new URL(request.url, localOrigin);
  if (url.pathname.startsWith('/scripture/')) {
    const headers = new Headers(request.headers);
    if (headers.get('Sec-Fetch-Site') === 'same-origin') {
      headers.set('Origin', localOrigin);
    }
    url.pathname = url.pathname.slice('/scripture'.length);
    return scripture.fetch(new Request(url, { method: request.method, headers }), {
      apiKey, allowedOrigins, cache, allowRequest: () => rateLimit(request.socket.remoteAddress),
    });
  }

  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
  if (url.pathname === '/scripture-config.js') {
    return new Response('export const scriptureProxyUrl = "/scripture";\n', {
      headers: { 'Content-Type': mime.js, 'Cache-Control': 'no-store' },
    });
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (!files.has(file)) return new Response(null, { status: 404 });
  return new Response(await readFile(new URL(file, root)), {
    headers: { 'Content-Type': mime[file.split('.').at(-1)], 'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff' },
  });
}

createServer(async (request, reply) => {
  try {
    const response = await serve(request);
    reply.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body || request.method === 'HEAD') return reply.end();
    const stream = Readable.fromWeb(response.body);
    stream.on('error', () => reply.destroy());
    reply.on('close', () => stream.destroy());
    stream.pipe(reply);
  } catch {
    if (!reply.headersSent) reply.writeHead(500);
    reply.end();
  }
}).listen(port, host, () => console.log('Life180 listening on http://' + host + ':' + port));
