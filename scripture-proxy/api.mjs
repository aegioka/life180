import { plan } from '../plan.js';

const textEdition = '78a9f6124f344018-01'; // NIV 2011
const audioEdition = 'c80b6b4728544ba1-11'; // NIV Anglicised with verse timing, read by David Suchet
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

async function requestChapter(apiKey, kind, edition, chapter, query = '') {
  const response = await fetch(apiBase + '/' + kind + '/' + edition + '/chapters/' + chapter + query, {
    headers: { 'api-key': apiKey, Accept: 'application/json' },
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

async function cachedChapter(cache, path, load, lifetime) {
  const cached = cache.get(path);
  if (cached) return cached;
  const data = await load();
  cache.set(path, data, lifetime(data));
  return data;
}

function readText(cache, apiKey, chapter) {
  return cachedChapter(cache, 'text/' + chapter, async () => {
    const { data, fumsToken } = await requestChapter(
      apiKey, 'bibles', textEdition, chapter, '?include-notes=false&include-titles=true&include-verse-numbers=true',
    );
    if (typeof data.content !== 'string' || !data.content.trim()) {
      throw new RequestError(502, 'This chapter is missing its NIV text.');
    }
    return { id: chapter, html: data.content, copyright: data.copyright, fumsToken };
  }, () => textCacheSeconds);
}

function readAudio(cache, apiKey, chapter) {
  return cachedChapter(cache, 'audio/' + chapter, async () => {
    const { data, fumsToken } = await requestChapter(apiKey, 'audio-bibles', audioEdition, chapter, '?include-timecodes=true');
    const resource = new URL(data.resourceUrl);
    const expiresAt = Number(data.expiresAt);
    if (resource.protocol !== 'https:' || resource.host !== audioHost || !Number.isFinite(expiresAt)) {
      throw new RequestError(502, 'This recording is missing a usable audio source.');
    }
    const chapterPrefix = chapter + '.';
    const timecodes = (Array.isArray(data.timecodes) ? data.timecodes : []).flatMap(code => {
      const start = Number(code.start);
      const end = Number(code.end);
      if (typeof code.verseId !== 'string' || !code.verseId.startsWith(chapterPrefix) ||
          code.start == null || !Number.isFinite(start) || start < 0 || !Number.isFinite(end) || end <= start) return [];
      return [{ verse: code.verseId.slice(chapterPrefix.length), start, end }];
    }).sort((a, b) => a.start - b.start);
    return { resource: resource.href, expiresAt, copyright: data.copyright, fumsToken, timecodes };
  }, data => Math.min(1800, Math.floor(data.expiresAt - Date.now() / 1000 - 60)));
}

export default {
  async fetch(request, { apiKey, allowedOrigins, cache, allowRequest }) {
    const origin = request.headers.get('Origin');
    if (!origin || !allowedOrigins.includes(origin)) return new Response(null, { status: 403 });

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
    const text = /^\/chapter\/([A-Z0-9]{3}\.\d{1,3})$/.exec(url.pathname);
    const audio = /^\/audio\/([A-Z0-9]{3}\.\d{1,3})(\/stream)?$/.exec(url.pathname);
    const chapters = reading && chaptersByDay[Number(reading[1]) - 1];
    const chapter = text?.[1] ?? audio?.[1];
    if (!chapters && !chapterIds.has(chapter)) return json({ error: 'Reading not found.' }, 404);
    if (!apiKey) return json({ error: 'The NIV service is not configured.' }, 503);

    try {
      if (!allowRequest()) return json({ error: 'Too many requests. Please try again in a minute.' }, 429);

      if (chapters) {
        const results = await Promise.all(chapters.map(chapter => readText(cache, apiKey, chapter)));
        return json({ chapters: results });
      }

      if (text) return json(await readText(cache, apiKey, chapter));

      const recording = await readAudio(cache, apiKey, chapter);
      if (!audio[2]) {
        const { copyright, fumsToken, timecodes } = recording;
        return json({ copyright, fumsToken, timecodes });
      }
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
