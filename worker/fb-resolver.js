/**
 * Facebook video resolver — Cloudflare Worker
 * ------------------------------------------------------------------
 * Optional backend for /tools/facebook-video-downloader/.
 *
 * Without it, the page relies on public CORS relays, which Facebook
 * frequently answers with a login wall. This Worker fetches the page
 * itself with a browser user-agent and returns clean JSON, and can
 * stream the resulting MP4 back with a Content-Disposition header so
 * the browser saves it instead of playing it.
 *
 *   GET /api/fb?url=<facebook url>
 *       -> { ok, id, title, thumbnail, duration, hd, sd }
 *
 *   GET /api/dl?url=<fbcdn url>&name=<filename.mp4>
 *       -> the video, as an attachment
 *
 * Deploy: see worker/README.md
 */

// Only these origins may call the Worker. Add your own before deploying.
const ALLOWED_ORIGINS = [
  'https://taikkyithar.github.io',
  'http://localhost:4000',
  'http://127.0.0.1:4000'
];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const FB_HOST = /(^|\.)(facebook\.com|fb\.watch|fb\.me)$/i;
const CDN_HOST = /(^|\.)(fbcdn\.net|facebook\.com)$/i;

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== 'GET') {
      return json({ ok: false, error: 'Method not allowed' }, 405, cors);
    }
    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
      return json({ ok: false, error: 'Origin not allowed' }, 403, cors);
    }

    try {
      if (url.pathname === '/api/fb') return await resolveVideo(url, cors);
      if (url.pathname === '/api/dl') return await streamVideo(url, cors);
    } catch (err) {
      return json({ ok: false, error: String(err && err.message || err) }, 502, cors);
    }
    return json({ ok: false, error: 'Not found' }, 404, cors);
  }
};

/* ---------- /api/fb ---------- */

async function resolveVideo(url, cors) {
  const raw = url.searchParams.get('url') || '';
  let target;
  try {
    target = new URL(raw);
  } catch {
    return json({ ok: false, error: 'Invalid URL' }, 400, cors);
  }
  if (!FB_HOST.test(target.hostname)) {
    return json({ ok: false, error: 'Not a Facebook link' }, 400, cors);
  }
  target.protocol = 'https:';

  const canonical = target.toString();
  const candidates = [
    'https://www.facebook.com/plugins/video.php?href=' +
      encodeURIComponent(canonical) + '&show_text=false',
    canonical.replace('://www.', '://mbasic.'),
    canonical
  ];

  for (const candidate of candidates) {
    const res = await fetch(candidate, {
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-site': 'none'
      },
      redirect: 'follow',
      cf: { cacheTtl: 0 }
    });
    if (!res.ok) continue;

    const html = await res.text();
    const found = scrape(html);
    if (found && (found.hd || found.sd)) {
      return json(
        { ok: true, id: videoId(canonical), source: candidate, ...found },
        200,
        { ...cors, 'Cache-Control': 'private, max-age=300' }
      );
    }
  }

  return json(
    { ok: false, error: 'Could not read that video — it may be private, deleted or age-restricted.' },
    404,
    cors
  );
}

/* ---------- /api/dl ---------- */

async function streamVideo(url, cors) {
  const raw = url.searchParams.get('url') || '';
  const name = sanitise(url.searchParams.get('name') || 'facebook-video.mp4');

  let target;
  try {
    target = new URL(raw);
  } catch {
    return json({ ok: false, error: 'Invalid URL' }, 400, cors);
  }
  // Only ever proxy Facebook's own CDN — never an arbitrary host.
  if (!CDN_HOST.test(target.hostname)) {
    return json({ ok: false, error: 'Not a Facebook CDN URL' }, 400, cors);
  }

  const upstream = await fetch(target.toString(), {
    headers: { 'User-Agent': UA, 'Accept': '*/*' },
    redirect: 'follow'
  });
  if (!upstream.ok || !upstream.body) {
    return json({ ok: false, error: 'Upstream returned ' + upstream.status }, 502, cors);
  }

  const headers = new Headers(cors);
  headers.set('Content-Type', 'video/mp4');
  headers.set('Content-Disposition', 'attachment; filename="' + name + '"');
  const len = upstream.headers.get('content-length');
  if (len) headers.set('Content-Length', len);
  headers.set('Cache-Control', 'no-store');

  return new Response(upstream.body, { status: 200, headers });
}

/* ---------- Extraction ---------- */

function unesc(s) {
  if (!s) return '';
  let out = s;
  try {
    out = JSON.parse('"' + s.replace(/"/g, '\\"') + '"');
  } catch { /* keep the raw value */ }
  return out.replace(/\\\//g, '/').replace(/&amp;/g, '&');
}

function firstMatch(html, patterns) {
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) {
      const v = unesc(m[1]);
      if (/^https?:\/\//i.test(v)) return v;
    }
  }
  return '';
}

function scrape(html) {
  if (!html || html.length < 200) return null;

  const hd = firstMatch(html, [
    /"browser_native_hd_url"\s*:\s*"([^"]+)"/,
    /"playable_url_quality_hd"\s*:\s*"([^"]+)"/,
    /"hd_src_no_ratelimit"\s*:\s*"([^"]+)"/,
    /"hd_src"\s*:\s*"([^"]+)"/,
    /hd_src\s*:\s*"([^"]+)"/
  ]);

  const sd = firstMatch(html, [
    /"browser_native_sd_url"\s*:\s*"([^"]+)"/,
    /"playable_url"\s*:\s*"([^"]+)"/,
    /"sd_src_no_ratelimit"\s*:\s*"([^"]+)"/,
    /"sd_src"\s*:\s*"([^"]+)"/,
    /sd_src\s*:\s*"([^"]+)"/,
    /<meta[^>]+property="og:video"[^>]+content="([^"]+)"/i
  ]);

  if (!hd && !sd) return null;

  const thumbnail = firstMatch(html, [
    /"preferred_thumbnail"\s*:\s*\{[^}]*"uri"\s*:\s*"([^"]+)"/,
    /"thumbnailImage"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/,
    /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i
  ]);

  let title = '';
  const tm =
    html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i) ||
    html.match(/"savable_description"\s*:\s*\{\s*"text"\s*:\s*"([^"]+)"/) ||
    html.match(/"message"\s*:\s*\{\s*"text"\s*:\s*"([^"]+)"/) ||
    html.match(/<title[^>]*>([^<]*)<\/title>/i);
  if (tm && tm[1]) {
    title = unesc(tm[1]).replace(/\s+/g, ' ').trim();
    if (/^(facebook|log in|watch)\b/i.test(title)) title = '';
  }

  let duration = '';
  const dm =
    html.match(/"playable_duration_in_ms"\s*:\s*(\d+)/) ||
    html.match(/"video_duration"\s*:\s*([\d.]+)/);
  if (dm) {
    const secs = dm[0].includes('_ms') ? Math.round(+dm[1] / 1000) : Math.round(+dm[1]);
    if (secs > 0) {
      duration = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
    }
  }

  return { hd, sd, thumbnail, title, duration };
}

function videoId(url) {
  const m =
    url.match(/[?&]v=(\d+)/) ||
    url.match(/\/videos\/(?:[^/]+\/)?(\d+)/) ||
    url.match(/\/reel\/(\d+)/) ||
    url.match(/\/(\d{8,})\/?$/);
  return m ? m[1] : '';
}

/* ---------- Plumbing ---------- */

function sanitise(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 120) || 'facebook-video.mp4';
}

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin'
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' }
  });
}
