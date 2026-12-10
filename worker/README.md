# Facebook resolver — Cloudflare Worker

**Deploy this.** `/tools/facebook-video-downloader/` can fall back on free public
CORS relays to fetch the Facebook page, and the code still does — but that path
is not dependable. When this was written, `api.codetabs.com` and
`api.allorigins.win` were both answering 5xx, and `corsproxy.io` and
`api.cors.lol` had moved to paid API keys. Free relays come and go; building on
them means the tool breaks without warning.

This Worker is the path that works. It fetches the page itself with a browser
user-agent, returns clean JSON, and streams the MP4 back with a
`Content-Disposition` header so the browser saves the file instead of playing it.

It costs nothing on Cloudflare's free plan (100,000 requests a day).

## Deploy

Authenticate once, in a terminal you can click in — this opens a browser:

```sh
npx wrangler login
```

Then, from this directory:

```sh
node deploy.mjs
```

That deploys the Worker **and** writes the resulting `workers.dev` URL into
`window.FBDL_API` in `../tools/facebook-video-downloader.html`, so there is
nothing to wire up by hand. Commit and push afterwards.

If you would rather use an API token than the browser flow, create one with the
**Edit Cloudflare Workers** template and run:

```sh
CLOUDFLARE_API_TOKEN=… node deploy.mjs
```

### Other uses of the script

```sh
node deploy.mjs --url=https://fb-resolver.<subdomain>.workers.dev   # wire only
node deploy.mjs --url=https://api.example.com                       # custom domain
node deploy.mjs --unset                                             # back to relays
```

## Wire it up manually

Only needed if you are not using `deploy.mjs`.

1. In [`fb-resolver.js`](fb-resolver.js), add your site to `ALLOWED_ORIGINS`.
   Anything not on that list is refused, so the Worker cannot be used as an
   open proxy by other sites.

2. In [`../tools/facebook-video-downloader.html`](../tools/facebook-video-downloader.html),
   set the origin near the bottom of the file:

   ```js
   window.FBDL_API = 'https://fb-resolver.your-subdomain.workers.dev';
   ```

Leave it as `''` only if you are content for lookups to fail whenever the free
relays are down.

## Verify

```sh
curl "https://fb-resolver.<subdomain>.workers.dev/api/fb?url=<public fb video url>"
```

A working resolver returns `{"ok":true,...,"hd":"https://video...","sd":"..."}`.
`{"ok":false,"error":"Could not read that video…"}` means Facebook showed a
login wall — expected for private, deleted or age-restricted videos.

## Endpoints

| Route | Returns |
|---|---|
| `GET /api/fb?url=<facebook url>` | `{ ok, id, title, thumbnail, duration, hd, sd }` |
| `GET /api/dl?url=<fbcdn url>&name=<file.mp4>` | the video, as an attachment |

`/api/dl` only proxies `*.fbcdn.net` and `*.facebook.com`, so it cannot be
turned into a general-purpose file proxy.

## Limits

The Worker reads exactly what a logged-out visitor sees. Private, friends-only,
group and age-restricted videos stay unreadable — that is Facebook's access
control working, not a bug to route around. Downloading is for your own uploads
and for content you have permission to keep.
