import { plan } from '../plan.js';

const textEdition = '78a9f6124f344018-01'; // NIV 2011
const audioEdition = 'c80b6b4728544ba1-01'; // NIV Anglicised, read by David Suchet
const apiBase = 'https://rest.api.bible/v1';
const audioHost = 'api-bible-audio-assets-prod.s3.amazonaws.com';
const textCacheSeconds = 7 * 24 * 60 * 60;

const chaptersByDay = plan.map(({ passages }) => passages.flatMap(({ book, first, last }) =>
  Array.from({ length: last - first + 1 }, (_, offset) => book + '.' + (first + offset))
));
const chapterIds = new Set(chaptersByDay.flat());

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function requestChapter(env, kind, edition, chapter, query = '') {
  const response = await fetch(apiBase + '/' + kind + '/' + edition + '/chapters/' + chapter + query, {
    headers: { 'api-key': env.API_BIBLE_KEY, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (response.status === 429) throw new RequestError(429, 'The NIV service has reached its request limit.');
  if (!response.ok) throw new RequestError(502, 'The NIV service could not provide this chapter.');
  const { data, meta } = await response.json();
  if (!data || typeof data.copyright !== 'string' || !data.copyright.trim()) {
    throw new RequestError(502, 'This chapter is missing its copyright information.');
  }
  return { data, fumsToken: typeof meta?.fumsToken === 'string' ? meta.fumsToken : '' };
}

async function cachedChapter(url, path, load, lifetime) {
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(new URL('/_life180_cache/v1/' + path, url));
  const cached = await cache?.match(cacheKey);
  if (cached) return cached.json();
  const data = await load();
  const seconds = lifetime(data);
  if (cache && seconds > 0) {
    await cache.put(cacheKey, Response.json(data, { headers: { 'Cache-Control': 'public, max-age=' + seconds } }));
  }
  return data;
}

function readText(url, env, chapter) {
  return cachedChapter(url, 'text/' + chapter, async () => {
    const { data, fumsToken } = await requestChapter(
      env, 'bibles', textEdition, chapter, '?include-notes=false&include-titles=true&include-verse-numbers=true',
    );
    if (typeof data.content !== 'string' || !data.content.trim()) {
      throw new RequestError(502, 'This chapter is missing its NIV text.');
    }
    return { id: chapter, html: data.content, copyright: data.copyright, fumsToken };
  }, () => textCacheSeconds);
}

function readAudio(url, env, chapter) {
  return cachedChapter(url, 'audio/' + chapter, async () => {
    const { data, fumsToken } = await requestChapter(env, 'audio-bibles', audioEdition, chapter);
    const resource = new URL(data.resourceUrl);
    const expiresAt = Number(data.expiresAt);
    if (resource.protocol !== 'https:' || resource.host !== audioHost || !Number.isFinite(expiresAt)) {
      throw new RequestError(502, 'This recording is missing a usable audio source.');
    }
    return { resource: resource.href, expiresAt, copyright: data.copyright, fumsToken };
  }, data => Math.min(1800, Math.floor(data.expiresAt - Date.now() / 1000 - 60)));
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map(value => value.trim());
    if (!origin || !allowed.includes(origin)) return new Response(null, { status: 403 });

    const headers = new Headers({
      'Access-Control-Allow-Origin': origin,
      'Cache-Control': 'no-store',
      'Vary': 'Origin',
      'X-Content-Type-Options': 'nosniff',
    });
    const json = (data, status = 200) => Response.json(data, { status, headers });

    if (request.method === 'OPTIONS') {
      headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Range');
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'GET') return json({ error: 'Only GET is supported.' }, 405);

    const url = new URL(request.url);
    const reading = /^\/reading\/([1-9]\d{0,2})$/.exec(url.pathname);
    const audio = /^\/audio\/([A-Z0-9]{3}\.\d{1,3})(\/stream)?$/.exec(url.pathname);
    const chapters = reading && chaptersByDay[Number(reading[1]) - 1];
    if (!chapters && !(audio && chapterIds.has(audio[1]))) return json({ error: 'Reading not found.' }, 404);
    if (!env.API_BIBLE_KEY) return json({ error: 'The NIV service is not configured.' }, 503);

    try {
      const limit = await env.SCRIPTURE_RATE_LIMIT?.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'local' });
      if (limit && !limit.success) return json({ error: 'Too many requests. Please try again in a minute.' }, 429);

      if (chapters) {
        const results = await Promise.all(chapters.map(chapter => readText(url, env, chapter)));
        return json({ chapters: results });
      }

      const recording = await readAudio(url, env, audio[1]);
      if (!audio[2]) return json({ copyright: recording.copyright, fumsToken: recording.fumsToken });
      const range = request.headers.get('Range');
      if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return json({ error: 'Invalid audio range.' }, 416);

      const upstream = await fetch(recording.resource, {
        headers: range ? { Range: range } : {},
        redirect: 'error',
      });
      if (!upstream.ok && upstream.status !== 416) {
        await upstream.body?.cancel();
        throw new RequestError(502, 'The audio stream could not be opened.');
      }
      for (const name of ['Content-Range', 'Content-Length', 'Accept-Ranges']) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
      }
      headers.set('Content-Type', 'audio/mpeg');
      headers.set('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges');
      return new Response(upstream.body, { status: upstream.status, headers });
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      return json({ error: 'The NIV service is temporarily unavailable.' }, 502);
    }
  },
};
