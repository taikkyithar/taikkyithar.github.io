/* =============================================================
   YouTube Downloader — thumbnails + yt-dlp command builder

   What runs where
   ---------------
   Everything here runs in the browser, with no backend:

     • The title and channel come from YouTube's oEmbed endpoint,
       which answers cross-origin requests.
     • Thumbnails come from i.ytimg.com, which sends
       `Access-Control-Allow-Origin: *`, so they can be fetched as
       blobs and saved with a proper filename.
     • The video itself is not fetched. YouTube serves HD as separate
       video and audio streams and cuts a stream off after ~1 MB
       unless the request carries a BotGuard proof-of-origin token,
       so a static page (or a free Cloudflare Worker) cannot download
       it reliably. Instead the page builds a yt-dlp command, which
       does all of that properly on the visitor's own machine.

   Nothing is stored and no link is logged here.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var form       = $('#ytForm');
  var input      = $('#ytInput');
  var pasteBtn   = $('#ytPaste');
  var clearBtn   = $('#ytClear');
  var errorBox   = $('#ytError');
  var result     = $('#ytResult');
  var player     = $('#ytPlayer');
  var previewBtn = $('#ytPreview');
  var thumbImg   = $('#ytThumb');
  var titleEl    = $('#ytTitle');
  var metaEl     = $('#ytMeta');
  var warnEl     = $('#ytWarn');
  var thumbsEl   = $('#ytThumbs');

  var fmtSel     = $('#ytFormat');
  var optSubs    = $('#ytOptSubs');
  var optSubsW   = $('#ytOptSubsWrap');
  var optMeta    = $('#ytOptMeta');
  var optSponsor = $('#ytOptSponsor');
  var optList    = $('#ytOptList');
  var optListW   = $('#ytOptListWrap');
  var clipFrom   = $('#ytClipFrom');
  var clipTo     = $('#ytClipTo');
  var cmdEl      = $('#ytCmd');
  var cmdNote    = $('#ytCmdNote');
  var copyCmd    = $('#ytCopyCmd');

  var toast      = $('#toast');
  var toastText  = $('#toastText');

  if (!form || !input) return;

  var THUMBS = [
    { key: 'maxresdefault', badge: 'MAX', w: 1280, h: 720 },
    { key: 'sddefault',     badge: 'SD',  w: 640,  h: 480 },
    { key: 'hqdefault',     badge: 'HQ',  w: 480,  h: 360 },
    { key: 'mqdefault',     badge: 'MQ',  w: 320,  h: 180 },
    { key: 'default',       badge: 'S',   w: 120,  h: 90 }
  ];

  var current = null;   // { id, list, title, author }
  var seq = 0;          // guards against a slow lookup overwriting a newer one

  /* ---------- Small helpers ---------- */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.classList.add('show');
  }
  function clearError() {
    errorBox.classList.remove('show');
    errorBox.textContent = '';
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

  function slug(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50);
  }

  function kb(bytes) {
    if (!bytes) return '';
    return bytes < 1048576 ? Math.round(bytes / 1024) + ' KB'
                           : (bytes / 1048576).toFixed(1) + ' MB';
  }

  /* ---------- URL handling ---------- */

  var ID_RE  = /^[A-Za-z0-9_-]{11}$/;
  var YT_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i;

  // Returns { id, list } (either may be ''), or null when the input is not
  // a YouTube link at all.
  function parse(raw) {
    var s = String(raw || '').trim();
    if (!s) return null;
    if (ID_RE.test(s)) return { id: s, list: '' };

    if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    if (!YT_HOST.test(u.hostname)) return null;

    var id = '';
    var path = u.pathname;
    var m;
    if (/youtu\.be$/i.test(u.hostname)) {
      id = path.split('/')[1] || '';
    } else if ((m = path.match(/^\/(?:shorts|live|embed|v|e)\/([^\/?#]+)/))) {
      id = m[1];
    } else {
      id = u.searchParams.get('v') || '';
    }
    if (!ID_RE.test(id)) id = '';

    var list = u.searchParams.get('list') || '';
    if (!/^[A-Za-z0-9_-]{2,64}$/.test(list)) list = '';

    if (!id && !list) return null;
    return { id: id, list: list };
  }

  function watchUrl(id) { return 'https://www.youtube.com/watch?v=' + id; }
  function playlistUrl(list) { return 'https://www.youtube.com/playlist?list=' + list; }
  function thumbUrl(id, key) { return 'https://i.ytimg.com/vi/' + id + '/' + key + '.jpg'; }

  /* ---------- Lookup ---------- */

  function oembed(id) {
    var url = 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(watchUrl(id));
    return fetch(url).then(function (r) {
      if (r.ok) return r.json();
      // 401/403: the video exists but its owner disabled embedding.
      // 400/404: private, deleted or never existed.
      return { _status: r.status };
    }).catch(function () { return { _status: 0 }; });
  }

  // HEAD each size; YouTube answers 404 for sizes it never generated.
  function probeThumbs(id) {
    return Promise.all(THUMBS.map(function (t) {
      return fetch(thumbUrl(id, t.key), { method: 'HEAD' }).then(function (r) {
        return r.ok ? { t: t, bytes: +(r.headers.get('content-length') || 0) } : null;
      }).catch(function () { return null; });
    })).then(function (rows) { return rows.filter(Boolean); });
  }

  function lookup(parsed) {
    var mine = ++seq;
    clearError();
    current = { id: parsed.id, list: parsed.list, title: '', author: '' };

    optListW.hidden = !parsed.list;
    // A playlist-only link has nothing to download but the playlist.
    optList.checked = !!parsed.list && !parsed.id;
    optList.disabled = !parsed.id;
    buildCommand();

    if (!parsed.id) {
      result.hidden = true;
      showToast('Playlist link — command updated below');
      $('#ytBuilder').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    resetPlayer(parsed.id);
    titleEl.textContent = 'Loading…';
    metaEl.textContent = 'ID ' + parsed.id;
    warnEl.hidden = true;
    thumbsEl.innerHTML = '<p class="yt-loading">Checking which sizes exist…</p>';
    result.hidden = false;

    Promise.all([oembed(parsed.id), probeThumbs(parsed.id)]).then(function (res) {
      if (mine !== seq) return;
      var info = res[0], thumbs = res[1];

      if (!thumbs.length && info._status !== undefined) {
        result.hidden = true;
        showError('YouTube has no video with that ID — check the link. It may have been deleted or set to private.');
        return;
      }

      if (info.title) {
        current.title = info.title;
        current.author = info.author_name || '';
        titleEl.textContent = info.title;
        thumbImg.alt = 'Thumbnail — ' + info.title;
      } else {
        titleEl.textContent = 'YouTube video';
        warnEl.textContent = (info._status === 401 || info._status === 403)
          ? 'The owner has turned off embedding, so the title and preview are unavailable here. Thumbnails and yt-dlp still work.'
          : 'YouTube did not return a title. The video may be private, age-restricted or region-blocked; yt-dlp may need --cookies-from-browser.';
        warnEl.hidden = false;
      }

      var bits = [];
      if (current.author) bits.push(current.author);
      bits.push('ID ' + parsed.id);
      if (thumbs.length && thumbs[0].t.key === 'maxresdefault') bits.push('HD upload');
      metaEl.textContent = bits.join('  ·  ');

      renderThumbs(thumbs);
      buildCommand();
      result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  /* ---------- Render ---------- */

  function resetPlayer(id) {
    var frame = player.querySelector('iframe');
    if (frame) frame.remove();
    previewBtn.hidden = false;
    thumbImg.src = thumbUrl(id, 'hqdefault');
    thumbImg.alt = 'Video thumbnail';
  }

  function renderThumbs(list) {
    var icoDl = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 11l5 5 5-5"/><path d="M4 21h16"/></svg>';
    var icoCp = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';

    thumbsEl.innerHTML = list.map(function (row, i) {
      var t = row.t;
      var label = t.w + '×' + t.h + (row.bytes ? ' · ' + kb(row.bytes) : '');
      return '<div class="fb-dl-row">' +
        '<span class="fb-q ' + (i === 0 ? 'fb-q-hd' : 'fb-q-sd') + '">' + t.badge + '</span>' +
        '<span class="fb-q-label">' + esc(label) + '</span>' +
        '<button type="button" class="btn ' + (i === 0 ? 'btn-primary' : 'btn-ghost') + ' fb-dl" data-dl="' + t.key + '">' +
          icoDl + 'Save</button>' +
        '<button type="button" class="copy-btn" data-copy="' + t.key + '">' + icoCp + '<span>Copy</span></button>' +
      '</div>';
    }).join('');
  }

  /* ---------- Thumbnail download ---------- */

  function saveThumb(key, btn) {
    if (!current || !current.id) return;
    var url = thumbUrl(current.id, key);
    var name = (slug(current.title) || 'youtube-thumbnail') + '-' + key + '-' + current.id + '.jpg';

    btn.classList.add('is-busy');
    fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.blob();
    }).then(function (blob) {
      var a = document.createElement('a');
      var href = URL.createObjectURL(blob);
      a.href = href;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(function () { URL.revokeObjectURL(href); }, 4000);
      showToast('Saved ' + name);
    }).catch(function () {
      // Could not read it cross-origin: open it so it can be saved by hand.
      window.open(url, '_blank', 'noopener');
      showToast('Opened in a new tab — right-click to save');
    }).then(function () { btn.classList.remove('is-busy'); });
  }

  thumbsEl.addEventListener('click', function (e) {
    var dl = e.target.closest('[data-dl]');
    if (dl) { saveThumb(dl.getAttribute('data-dl'), dl); return; }
    var cp = e.target.closest('[data-copy]');
    if (cp && current && current.id) {
      writeClipboard(thumbUrl(current.id, cp.getAttribute('data-copy')))
        .then(function () { showToast('Image link copied'); })
        .catch(function () { showToast('Copy failed — select and copy manually'); });
    }
  });

  previewBtn.addEventListener('click', function () {
    if (!current || !current.id) return;
    var f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/' + current.id + '?autoplay=1&rel=0';
    f.title = current.title || 'YouTube video preview';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    previewBtn.hidden = true;
    player.appendChild(f);
  });

  /* ---------- yt-dlp command builder ---------- */

  // 1:30, 90, 1:02:03 or 90.5 → normalised for --download-sections
  var TIME_RE = /^\d{1,3}(:\d{1,2}){0,2}(\.\d+)?$/;

  function q(s) { return '"' + s + '"'; }

  function buildCommand() {
    var fmt = fmtSel.value;
    var isVideo = /^(best|\d+)$/.test(fmt);
    var isAudio = fmt === 'mp3' || fmt === 'm4a';
    var media = isVideo || isAudio;

    // Options that only make sense for some formats.
    optSubsW.hidden = !isVideo;
    optSponsor.disabled = !media;
    optMeta.disabled = !media;
    clipFrom.disabled = clipTo.disabled = !media;

    var useList = current && current.list && optList.checked;
    var target = !current ? 'https://www.youtube.com/watch?v=VIDEO_ID'
               : useList ? playlistUrl(current.list)
               : watchUrl(current.id);

    var args = ['yt-dlp'];
    var notes = [];

    if (isVideo) {
      var sort = fmt === 'best' ? 'res,ext:mp4:m4a' : 'res:' + fmt + ',ext:mp4:m4a';
      args.push('-S ' + q(sort), '--merge-output-format mp4/mkv');
      notes.push('Picks the best stream' + (fmt === 'best' ? '' : ' up to ' + fmt + 'p') +
        ', preferring MP4. Resolutions YouTube only has in VP9 or AV1 are saved as MKV.');
    } else if (fmt === 'mp3') {
      args.push('-x', '--audio-format mp3', '--audio-quality 0');
      notes.push('Converts the best audio stream to a variable-bitrate MP3 (needs ffmpeg).');
    } else if (fmt === 'm4a') {
      args.push('-f ' + q('ba[ext=m4a]/ba'));
      notes.push('Saves the original AAC audio as it is stored on YouTube — no re-encoding, no quality loss.');
    } else if (fmt === 'subs') {
      args.push('--skip-download', '--write-subs', '--write-auto-subs', '--sub-langs ' + q('en.*'), '--convert-subs srt');
      notes.push('English captions, falling back to auto-generated ones. Swap en.* for another language code, e.g. my for Burmese, or run with --list-subs to see what exists.');
    } else if (fmt === 'thumb') {
      args.push('--skip-download', '--write-thumbnail', '--convert-thumbnails jpg');
      notes.push('Saves the largest thumbnail yt-dlp can find — or use the Save buttons above.');
    }

    if (isVideo && optSubs.checked) {
      args.push('--embed-subs', '--write-auto-subs', '--sub-langs ' + q('en.*'));
    }
    if (media && optMeta.checked) {
      args.push('--embed-thumbnail', '--embed-metadata');
    }
    if (media && optSponsor.checked) {
      args.push('--sponsorblock-remove sponsor');
      notes.push('Sponsored segments are cut using the community SponsorBlock database.');
    }

    var from = clipFrom.value.trim(), to = clipTo.value.trim();
    var badClip = (from && !TIME_RE.test(from)) || (to && !TIME_RE.test(to));
    clipFrom.classList.toggle('is-bad', !!from && !TIME_RE.test(from));
    clipTo.classList.toggle('is-bad', !!to && !TIME_RE.test(to));
    if (media && (from || to) && !badClip) {
      args.push('--download-sections ' + q('*' + (from || '0') + '-' + (to || 'inf')), '--force-keyframes-at-cuts');
      notes.push('Downloads only that part of the video.');
    } else if (media && badClip) {
      notes.push('Clip times look like 1:30, 90 or 1:02:03.');
    }

    if (useList) {
      args.push('-o ' + q('%(playlist_index)03d - %(title)s [%(id)s].%(ext)s'));
      notes.push('Downloads every video in the playlist, numbered in order.');
    }

    args.push(q(target));
    cmdEl.textContent = args.join(' ');

    if (!current) notes.unshift('Paste a link above to fill in the video.');
    cmdNote.textContent = notes.join(' ');
  }

  [fmtSel, optSubs, optMeta, optSponsor, optList].forEach(function (el) {
    el.addEventListener('change', buildCommand);
  });
  [clipFrom, clipTo].forEach(function (el) {
    el.addEventListener('input', buildCommand);
  });

  copyCmd.addEventListener('click', function () {
    writeClipboard(cmdEl.textContent).then(function () {
      copyCmd.classList.add('copied');
      window.setTimeout(function () { copyCmd.classList.remove('copied'); }, 1400);
      showToast(current ? 'Command copied — paste it in a terminal' : 'Copied — replace VIDEO_ID first');
    }).catch(function () { showToast('Copy failed — select and copy manually'); });
  });

  /* ---------- Wiring ---------- */

  function submit(value) {
    var parsed = parse(value);
    if (!parsed) {
      showError('That does not look like a YouTube link. Paste a URL from youtube.com or youtu.be, or an 11-character video ID.');
      input.focus();
      return;
    }
    lookup(parsed);
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    submit(input.value);
  });

  input.addEventListener('input', function () {
    clearError();
    clearBtn.hidden = !input.value;
  });

  clearBtn.addEventListener('click', function () {
    seq++;
    input.value = '';
    clearBtn.hidden = true;
    clearError();
    result.hidden = true;
    current = null;
    optListW.hidden = true;
    optList.checked = false;
    buildCommand();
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
      if (parse(input.value)) submit(input.value);
    }).catch(function () {
      input.focus();
      showToast('Clipboard blocked — press Ctrl+V');
    });
  });

  buildCommand();

  // Deep link: /tools/youtube-downloader/?url=…  (or ?v=ID) resolves on load.
  var params = new URLSearchParams(window.location.search);
  var qs = params.get('url') || params.get('v');
  if (qs) {
    input.value = qs;
    clearBtn.hidden = false;
    submit(qs);
  }
})();
