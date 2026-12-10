/* =============================================================
   Facebook Video Downloader

   How it resolves a video
   -----------------------
   Facebook does not send CORS headers, so a page on a static host
   cannot fetch a facebook.com URL directly. Two strategies, in order:

     1. A resolver API (a Cloudflare Worker — see /worker/ in the
        repo). Set `window.FBDL_API` to its origin and every lookup
        and download goes through it. This is the reliable path.

     2. No API configured → public CORS proxies fetch the public
        embed/mbasic page and the video URLs are pulled out of the
        returned HTML. Free, no backend, but Facebook often serves a
        login wall to datacentre IPs, so it fails some of the time.

   Nothing is stored and no link is logged here.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var form      = $('#fbForm');
  var input     = $('#fbInput');
  var goBtn     = $('#fbGo');
  var pasteBtn  = $('#fbPaste');
  var clearBtn  = $('#fbClear');
  var errorBox  = $('#fbError');
  var statusBox = $('#fbStatus');
  var statusTxt = $('#fbStatusText');
  var result    = $('#fbResult');
  var thumbWrap = $('#fbThumbWrap');
  var thumbImg  = $('#fbThumb');
  var titleEl   = $('#fbTitle');
  var metaEl    = $('#fbMeta');
  var dlSd      = $('#fbDlSd');
  var dlHd      = $('#fbDlHd');
  var copySd    = $('#fbCopySd');
  var copyHd    = $('#fbCopyHd');
  var sdRow     = $('#fbRowSd');
  var hdRow     = $('#fbRowHd');
  var progress  = $('#fbProgress');
  var progFill  = $('#fbProgressFill');
  var progText  = $('#fbProgressText');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!form || !input) return;

  /* ---------- Config ---------- */

  // Set window.FBDL_API in the page to your own resolver origin.
  var API = (window.FBDL_API || '').replace(/\/+$/, '');

  // Public CORS proxies, tried in order. Each takes a target URL and
  // returns its body with permissive CORS headers.
  //
  // Heads up: free relays come and go. As of this writing codetabs and
  // allorigins were both returning 5xx and corsproxy.io and cors.lol had
  // moved to paid API keys. They are kept here because they cost nothing
  // and may recover — but the Worker in /worker/ is the dependable path.
  var PROXIES = [
    function (u) { return 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u); },
    function (u) { return 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u); },
    function (u) { return 'https://corsproxy.io/?url=' + encodeURIComponent(u); },
    function (u) { return 'https://api.cors.lol/?url=' + encodeURIComponent(u); }
  ];

  var FETCH_TIMEOUT = 20000;

  /* ---------- Small helpers ---------- */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function showError(msg, html) {
    errorBox.innerHTML = html ? msg : esc(msg);
    errorBox.classList.add('show');
  }
  function clearError() {
    errorBox.classList.remove('show');
    errorBox.innerHTML = '';
  }

  function setStatus(msg) {
    if (!msg) { statusBox.hidden = true; return; }
    statusTxt.textContent = msg;
    statusBox.hidden = false;
  }

  function busy(on) {
    goBtn.disabled = on;
    goBtn.classList.toggle('is-busy', on);
    form.classList.toggle('is-busy', on);
  }

  function showToast(msg) {
    if (!toast) return;
    toastText.textContent = msg;
    toast.classList.add('show');
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(function () { toast.classList.remove('show'); }, 1800);
  }

  function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy') ? resolve() : reject(new Error('copy rejected'));
      } catch (e) { reject(e); } finally { document.body.removeChild(ta); }
    });
  }

  // fetch with a hard timeout, so one dead proxy cannot stall the chain
  function fetchText(url) {
    var ctl = ('AbortController' in window) ? new AbortController() : null;
    var timer = window.setTimeout(function () { if (ctl) ctl.abort(); }, FETCH_TIMEOUT);
    var opts = ctl ? { signal: ctl.signal } : {};
    return fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (t) {
      window.clearTimeout(timer);
      return t;
    }, function (e) {
      window.clearTimeout(timer);
      throw e;
    });
  }

  /* ---------- URL handling ---------- */

  var FB_HOSTS = /(^|\.)(facebook\.com|fb\.watch|fb\.me|facebookcorewwwi\.onion)$/i;

  // Returns a normalised https URL, or '' when the input is not a Facebook link.
  function normalise(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
    var u;
    try { u = new URL(s); } catch (e) { return ''; }
    if (!FB_HOSTS.test(u.hostname)) return '';
    u.protocol = 'https:';
    // m./web./mbasic. all serve the same content under www.
    if (/facebook\.com$/i.test(u.hostname)) u.hostname = 'www.facebook.com';
    u.hash = '';
    return u.toString();
  }

  // Best-effort id, used only to name the downloaded file.
  function videoId(url) {
    var m =
      url.match(/[?&]v=(\d+)/) ||
      url.match(/\/videos\/(?:[^\/]+\/)?(\d+)/) ||
      url.match(/\/reel\/(\d+)/) ||
      url.match(/\/watch\/?\?v=(\d+)/) ||
      url.match(/video(?:_id)?[=\/](\d+)/) ||
      url.match(/\/(\d{8,})\/?$/);
    return m ? m[1] : '';
  }

  /* ---------- HTML scraping ---------- */

  // Unescape a JSON string body such as  https:\/\/video.xx&bytestart=0
  function unesc(s) {
    if (!s) return '';
    var out = s;
    try { out = JSON.parse('"' + s.replace(/"/g, '\\"') + '"'); } catch (e) { /* keep raw */ }
    return out.replace(/\\\//g, '/').replace(/&amp;/g, '&');
  }

  function firstMatch(html, patterns) {
    for (var i = 0; i < patterns.length; i++) {
      var m = html.match(patterns[i]);
      if (m && m[1]) {
        var v = unesc(m[1]);
        if (/^https?:\/\//i.test(v)) return v;
      }
    }
    return '';
  }

  function scrape(html) {
    if (!html || html.length < 200) return null;

    var hd = firstMatch(html, [
      /"browser_native_hd_url"\s*:\s*"([^"]+)"/,
      /"playable_url_quality_hd"\s*:\s*"([^"]+)"/,
      /"hd_src_no_ratelimit"\s*:\s*"([^"]+)"/,
      /"hd_src"\s*:\s*"([^"]+)"/,
      /hd_src\s*:\s*"([^"]+)"/
    ]);

    var sd = firstMatch(html, [
      /"browser_native_sd_url"\s*:\s*"([^"]+)"/,
      /"playable_url"\s*:\s*"([^"]+)"/,
      /"sd_src_no_ratelimit"\s*:\s*"([^"]+)"/,
      /"sd_src"\s*:\s*"([^"]+)"/,
      /sd_src\s*:\s*"([^"]+)"/,
      /<meta[^>]+property="og:video"[^>]+content="([^"]+)"/i
    ]);

    if (!hd && !sd) return null;

    var thumb = firstMatch(html, [
      /"preferred_thumbnail"\s*:\s*\{[^}]*"uri"\s*:\s*"([^"]+)"/,
      /"thumbnailImage"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/,
      /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i
    ]);

    var title = '';
    var tm =
      html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i) ||
      html.match(/"savable_description"\s*:\s*\{\s*"text"\s*:\s*"([^"]+)"/) ||
      html.match(/"message"\s*:\s*\{\s*"text"\s*:\s*"([^"]+)"/) ||
      html.match(/<title[^>]*>([^<]*)<\/title>/i);
    if (tm && tm[1]) {
      title = unesc(tm[1]).replace(/\s+/g, ' ').trim();
      if (/^(facebook|log in|watch)\b/i.test(title)) title = '';
    }

    var dur = '';
    var dm = html.match(/"playable_duration_in_ms"\s*:\s*(\d+)/) ||
             html.match(/"video_duration"\s*:\s*([\d.]+)/);
    if (dm) {
      var secs = dm[0].indexOf('_ms') > -1 ? Math.round(+dm[1] / 1000) : Math.round(+dm[1]);
      if (secs > 0) {
        var mm = Math.floor(secs / 60), ss = secs % 60;
        dur = mm + ':' + (ss < 10 ? '0' + ss : ss);
      }
    }

    return { hd: hd, sd: sd, thumbnail: thumb, title: title, duration: dur };
  }

  /* ---------- Resolve ---------- */

  // Page variants worth asking for. The public embed player is first: it is
  // served without a login wall far more often than the canonical page.
  function targets(url) {
    var enc = encodeURIComponent(url);
    return [
      'https://www.facebook.com/plugins/video.php?href=' + enc + '&show_text=false',
      url.replace('://www.', '://mbasic.'),
      url + (url.indexOf('?') > -1 ? '&' : '?') + '_fb_noscript=1',
      url
    ];
  }

  function viaApi(url) {
    return fetchText(API + '/api/fb?url=' + encodeURIComponent(url)).then(function (txt) {
      var d = JSON.parse(txt);
      if (!d || d.ok === false) throw new Error(d && d.error ? d.error : 'Resolver failed');
      return d;
    });
  }

  function viaProxies(url) {
    var tries = [];
    var tgts = targets(url);
    // Interleave: proxy A over every target, then proxy B, and so on.
    for (var p = 0; p < PROXIES.length; p++) {
      for (var t = 0; t < tgts.length; t++) {
        tries.push({ proxy: PROXIES[p], target: tgts[t], n: p + 1 });
      }
    }

    var i = 0;
    var reached = 0;   // how many relays answered with a usable body

    function next() {
      if (i >= tries.length) {
        // No relay answered at all → the relays are the problem, not the video.
        return Promise.reject(new Error(reached ? 'blocked' : 'norelay'));
      }
      var step = tries[i++];
      setStatus('Resolving the video… (attempt ' + i + ' of ' + tries.length + ')');
      return fetchText(step.proxy(step.target))
        .then(function (html) {
          if (html && html.length > 500) reached++;
          var found = scrape(html);
          if (!found) return next();
          return found;
        })
        .catch(function () { return next(); });
    }
    return next();
  }

  var current = null; // last resolved video

  function resolve(url) {
    clearError();
    result.hidden = true;
    progress.hidden = true;
    busy(true);
    setStatus('Resolving the video…');

    var job = API ? viaApi(url).catch(function () { return viaProxies(url); })
                  : viaProxies(url);

    job.then(function (d) {
      if (!d.hd && !d.sd) throw new Error('blocked');
      current = { url: url, id: videoId(url) || String(Date.now()), data: d };
      render(current);
      setStatus('');
    }).catch(function (err) {
      setStatus('');
      if (err && err.message === 'norelay') {
        showError(
          'No lookup service answered. This page falls back on free public relays ' +
          'when no resolver is configured, and those relays are frequently down or ' +
          'now require an API key. If this is your site, deploy the Cloudflare Worker ' +
          'in <code>/worker/</code> and set <code>window.FBDL_API</code> — see the ' +
          'README. Otherwise, try again later.', true);
      } else if (err && err.message === 'blocked') {
        showError(
          'Could not read that video. Facebook answered with a login wall, which is ' +
          'what it does for <strong>private, friends-only and age-restricted</strong> ' +
          'videos — and sometimes for public ones, when it does not trust the network ' +
          'the lookup came from. Check the link is a public video and try again.', true);
      } else {
        showError('Something went wrong — ' + (err && err.message ? err.message : 'unknown error') + '.');
      }
    }).then(function () { busy(false); });
  }

  /* ---------- Render ---------- */

  function render(v) {
    var d = v.data;

    titleEl.textContent = d.title || 'Facebook video';

    var bits = [];
    if (d.duration) bits.push(d.duration);
    bits.push(v.id ? 'ID ' + v.id : 'Ready to download');
    if (d.hd && d.sd) bits.push('HD + SD available');
    else if (d.hd) bits.push('HD available');
    else bits.push('SD available');
    metaEl.textContent = bits.join('  ·  ');

    if (d.thumbnail) {
      thumbImg.src = d.thumbnail;
      thumbImg.alt = d.title ? 'Thumbnail — ' + d.title : 'Video thumbnail';
      thumbWrap.hidden = false;
    } else {
      thumbWrap.hidden = true;
    }

    hdRow.hidden = !d.hd;
    sdRow.hidden = !d.sd;

    result.hidden = false;
    result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ---------- Download ---------- */

  function filenameFor(quality) {
    var base = (current.data.title || 'facebook-video')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'facebook-video';
    return base + '-' + quality + '-' + current.id + '.mp4';
  }

  function setProgress(pct, label) {
    progress.hidden = false;
    progFill.style.width = (pct === null ? 100 : pct) + '%';
    progFill.classList.toggle('indeterminate', pct === null);
    progText.textContent = label;
  }

  function saveBlob(blob, name) {
    var a = document.createElement('a');
    var href = URL.createObjectURL(blob);
    a.href = href;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(href); }, 4000);
  }

  // Stream the file and report progress, so a long download does not look stuck.
  function streamDownload(url, name) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var total = +(r.headers.get('content-length') || 0);
      if (!r.body || !r.body.getReader) return r.blob();

      var reader = r.body.getReader();
      var chunks = [];
      var got = 0;

      return (function pump() {
        return reader.read().then(function (res) {
          if (res.done) return new Blob(chunks, { type: 'video/mp4' });
          chunks.push(res.value);
          got += res.value.length;
          if (total) {
            setProgress(Math.round(got / total * 100),
              Math.round(got / 1048576) + ' MB of ' + Math.round(total / 1048576) + ' MB');
          } else {
            setProgress(null, Math.round(got / 1048576) + ' MB downloaded');
          }
          return pump();
        });
      })();
    }).then(function (blob) {
      saveBlob(blob, name);
    });
  }

  function download(quality, btn) {
    if (!current) return;
    var src = quality === 'hd' ? current.data.hd : current.data.sd;
    if (!src) return;
    var name = filenameFor(quality);

    // With a resolver API, let it set Content-Disposition and the browser
    // saves the file straight off — no buffering in memory.
    if (API) {
      var u = API + '/api/dl?url=' + encodeURIComponent(src) + '&name=' + encodeURIComponent(name);
      var a = document.createElement('a');
      a.href = u;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('Download started');
      return;
    }

    btn.classList.add('is-busy');
    setProgress(null, 'Starting download…');

    streamDownload(src, name)
      .then(function () {
        setProgress(100, 'Saved as ' + name);
        showToast('Saved ' + name);
        window.setTimeout(function () { progress.hidden = true; }, 4000);
      })
      .catch(function () {
        progress.hidden = true;
        // Facebook's CDN refused a cross-origin read: open the file instead,
        // which the browser can still save from its own player.
        window.open(src, '_blank', 'noopener');
        showError(
          'Your browser was not allowed to save that file directly, so the video ' +
          'opened in a new tab. Right-click it and choose <strong>Save video as…</strong> ' +
          'to keep a copy.', true);
      })
      .then(function () { btn.classList.remove('is-busy'); });
  }

  /* ---------- Wiring ---------- */

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var url = normalise(input.value);
    if (!url) {
      showError('That does not look like a Facebook video link. Paste a URL from facebook.com or fb.watch.');
      input.focus();
      return;
    }
    resolve(url);
  });

  input.addEventListener('input', function () {
    clearError();
    clearBtn.hidden = !input.value;
  });

  clearBtn.addEventListener('click', function () {
    input.value = '';
    clearBtn.hidden = true;
    clearError();
    result.hidden = true;
    progress.hidden = true;
    input.focus();
  });

  pasteBtn.addEventListener('click', function () {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      input.focus();
      showToast('Press Ctrl+V to paste');
      return;
    }
    navigator.clipboard.readText().then(function (txt) {
      input.value = txt.trim();
      clearBtn.hidden = !input.value;
      clearError();
      input.focus();
      // Resolve directly — form.submit() would skip the handler and navigate.
      var n = normalise(input.value);
      if (n) resolve(n);
    }).catch(function () {
      input.focus();
      showToast('Clipboard blocked — press Ctrl+V');
    });
  });

  dlHd.addEventListener('click', function () { download('hd', dlHd); });
  dlSd.addEventListener('click', function () { download('sd', dlSd); });

  function copyLink(quality, label) {
    if (!current) return;
    var src = quality === 'hd' ? current.data.hd : current.data.sd;
    if (!src) return;
    writeClipboard(src)
      .then(function () { showToast(label + ' link copied'); })
      .catch(function () { showToast('Copy failed — select and copy manually'); });
  }

  copyHd.addEventListener('click', function () { copyLink('hd', 'HD'); });
  copySd.addEventListener('click', function () { copyLink('sd', 'SD'); });

  // Deep link: /tools/facebook-video-downloader/?url=…  resolves on load.
  var qs = new URLSearchParams(window.location.search).get('url');
  if (qs) {
    input.value = qs;
    clearBtn.hidden = false;
    var n = normalise(qs);
    if (n) resolve(n);
  }
})();
