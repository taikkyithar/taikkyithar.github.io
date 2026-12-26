/* =============================================================
   Base64 & URL Encoder / Decoder

   Everything runs in this tab: text and files are never sent
   anywhere.

   Text is always converted to UTF-8 bytes before it is Base64
   encoded (and decoded back from UTF-8 bytes). btoa()/atob() on
   their own only handle code points up to 255, so they throw on
   Burmese, Thai, CJK or emoji, or silently produce Latin-1 Base64
   that no other system decodes the same way.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  var toast     = $('#toast');
  var toastText = $('#toastText');
  if (!$('#b64In')) return;

  var MAX_FILE = 100 * 1024 * 1024;     // File → Base64 limit
  var SHOW_MAX = 1000000;               // characters shown in a textarea before truncating

  /* ---------- Helpers ---------- */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function size(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1048576).toFixed(n < 10485760 ? 2 : 1) + ' MB';
  }

  function plural(n, word) { return n.toLocaleString() + ' ' + word + (n === 1 ? '' : 's'); }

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

  function copy(text, btn, msg) {
    if (!text) { showToast('Nothing to copy yet'); return; }
    writeClipboard(text).then(function () {
      showToast(msg || 'Copied');
      if (!btn || !btn.classList.contains('copy-btn')) return;
      var span = btn.querySelector('span');
      var prev = span ? span.textContent : btn.textContent;
      if (span) span.textContent = 'Copied'; else btn.textContent = 'Copied';
      btn.classList.add('copied');
      window.setTimeout(function () {
        if (span) span.textContent = prev; else btn.textContent = prev;
        btn.classList.remove('copied');
      }, 1400);
    }).catch(function () {
      showToast('Copy failed — select the text and copy it manually');
    });
  }

  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function note(el, msg) {
    el.textContent = msg || '';
    el.classList.toggle('show', !!msg);
  }

  /* ---------- Base64 core ---------- */

  var enc = new TextEncoder();
  var decStrict = new TextDecoder('utf-8', { fatal: true });
  var decLoose = new TextDecoder('utf-8');

  function bytesToB64(bytes) {
    var parts = [];
    for (var i = 0; i < bytes.length; i += 0x8000) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)));
    }
    return btoa(parts.join(''));
  }

  function styleB64(b64, urlSafe, pad, wrap) {
    if (urlSafe) b64 = b64.replace(/\+/g, '-').replace(/\//g, '_');
    if (!pad) b64 = b64.replace(/=+$/, '');
    if (wrap) b64 = b64.replace(/(.{76})(?=.)/g, '$1\n');
    return b64;
  }

  // Splits an optional data URI header off. Returns { mime, body, isB64 }.
  function splitDataUri(s) {
    var m = /^\s*data:([^,]*?),/i.exec(s);
    if (!m) return { mime: '', body: s, isB64: true, uri: false };
    var meta = m[1].split(';');
    var isB64 = meta.some(function (p) { return p.trim().toLowerCase() === 'base64'; });
    return { mime: (meta[0] || '').trim().toLowerCase(), body: s.slice(m[0].length), isB64: isB64, uri: true };
  }

  // Throws an Error with a human message when the input is not Base64.
  function b64ToBytes(input) {
    var bad = /[^A-Za-z0-9+\/=_\-\s]/.exec(input);
    if (bad) {
      var ch = bad[0];
      var shown = ch === '%' ? '% (this looks URL-encoded — decode it in the URL tab first)' : '“' + ch + '”';
      throw new Error('Not valid Base64: character ' + shown + ' at position ' + (bad.index + 1) + '. Base64 only uses A–Z, a–z, 0–9, + / (or - _) and = padding.');
    }
    var s = input.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    var eq = s.indexOf('=');
    if (eq !== -1 && !/^=+$/.test(s.slice(eq))) {
      throw new Error('Not valid Base64: “=” padding can only appear at the very end, but there is more data after it (position ' + (eq + 1) + ' of the cleaned text). Two Base64 strings may have been joined.');
    }
    s = s.replace(/=+$/, '');
    if (s.length % 4 === 1) {
      throw new Error('Not valid Base64: the length (' + s.length + ' characters) is impossible — one character too many or too few. The text may have been cut off when it was copied.');
    }
    while (s.length % 4) s += '=';
    var bin;
    try { bin = atob(s); } catch (e) { throw new Error('Not valid Base64.'); }
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* ---------- File type sniffing ---------- */

  var EXT = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif',
    'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico',
    'image/heic': 'heic', 'image/tiff': 'tif', 'application/pdf': 'pdf', 'application/zip': 'zip',
    'application/gzip': 'gz', 'application/x-7z-compressed': '7z', 'application/vnd.rar': 'rar',
    'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/flac': 'flac', 'video/mp4': 'mp4',
    'video/webm': 'webm', 'font/woff': 'woff', 'font/woff2': 'woff2', 'font/ttf': 'ttf', 'font/otf': 'otf',
    'application/json': 'json', 'text/plain': 'txt', 'text/html': 'html', 'text/css': 'css',
    'application/javascript': 'js', 'text/javascript': 'js', 'application/xml': 'xml', 'text/xml': 'xml',
    'application/x-msdownload': 'exe', 'application/wasm': 'wasm', 'application/octet-stream': 'bin'
  };

  var NAMES = {
    'image/png': 'PNG image', 'image/jpeg': 'JPEG image', 'image/gif': 'GIF image', 'image/webp': 'WebP image',
    'image/avif': 'AVIF image', 'image/svg+xml': 'SVG image', 'image/bmp': 'BMP image', 'image/x-icon': 'ICO icon',
    'image/heic': 'HEIC image', 'image/tiff': 'TIFF image', 'application/pdf': 'PDF document',
    'application/zip': 'ZIP archive (also DOCX, XLSX, APK…)', 'application/gzip': 'Gzip archive',
    'application/x-7z-compressed': '7-Zip archive', 'application/vnd.rar': 'RAR archive', 'audio/mpeg': 'MP3 audio',
    'audio/ogg': 'Ogg audio', 'audio/wav': 'WAV audio', 'audio/flac': 'FLAC audio', 'video/mp4': 'MP4 video',
    'video/webm': 'WebM video', 'font/woff': 'WOFF font', 'font/woff2': 'WOFF2 font', 'font/ttf': 'TrueType font',
    'font/otf': 'OpenType font', 'application/json': 'JSON', 'text/plain': 'Plain text', 'application/wasm': 'WebAssembly',
    'application/x-msdownload': 'Windows executable', 'application/octet-stream': 'Binary data'
  };

  function ascii(b, from, len) {
    var s = '';
    for (var i = from; i < from + len && i < b.length; i++) s += String.fromCharCode(b[i]);
    return s;
  }

  function sniff(b) {
    if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return 'image/png';
    if (b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
    if (ascii(b, 0, 4) === 'GIF8') return 'image/gif';
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return 'audio/wav';
    if (ascii(b, 4, 4) === 'ftyp') {
      var brand = ascii(b, 8, 4);
      if (brand === 'avif' || brand === 'avis') return 'image/avif';
      if (/^(heic|heix|mif1|msf1)$/.test(brand)) return 'image/heic';
      return 'video/mp4';
    }
    if (ascii(b, 0, 4) === '%PDF') return 'application/pdf';
    if (b[0] === 0x50 && b[1] === 0x4B && b[2] === 0x03 && b[3] === 0x04) return 'application/zip';
    if (b[0] === 0x1F && b[1] === 0x8B) return 'application/gzip';
    if (ascii(b, 0, 6) === '7z\xBC\xAF\x27\x1C') return 'application/x-7z-compressed';
    if (ascii(b, 0, 4) === 'Rar!') return 'application/vnd.rar';
    if (ascii(b, 0, 2) === 'BM' && b.length > 26) return 'image/bmp';
    if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0 && b.length > 6) return 'image/x-icon';
    if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2A && b[3] === 0) || (b[0] === 0x4D && b[1] === 0x4D && b[2] === 0 && b[3] === 0x2A)) return 'image/tiff';
    if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0 && b.length > 4)) return 'audio/mpeg';
    if (ascii(b, 0, 4) === 'OggS') return 'audio/ogg';
    if (ascii(b, 0, 4) === 'fLaC') return 'audio/flac';
    if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return 'video/webm';
    if (ascii(b, 0, 4) === 'wOFF') return 'font/woff';
    if (ascii(b, 0, 4) === 'wOF2') return 'font/woff2';
    if (ascii(b, 0, 4) === 'OTTO') return 'font/otf';
    if (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0 && b.length > 12) return 'font/ttf';
    if (b[0] === 0 && ascii(b, 1, 3) === 'asm') return 'application/wasm';
    if (ascii(b, 0, 2) === 'MZ') return 'application/x-msdownload';

    // Text-ish: valid UTF-8 with no control bytes other than tab/CR/LF.
    var text;
    try { text = decStrict.decode(b.subarray(0, 4096)); } catch (e) {
      // a multi-byte character may straddle the 4096-byte cut
      try { text = decStrict.decode(b.subarray(0, 4093)); } catch (e2) { return 'application/octet-stream'; }
    }
    if (/[\x00-\x08\x0E-\x1F]/.test(text)) return 'application/octet-stream';
    var t = text.replace(/^\uFEFF/, '').trim();
    if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(t)) return 'image/svg+xml';
    if (/^<!doctype html|^<html[\s>]/i.test(t)) return 'text/html';
    if (/^<\?xml/i.test(t)) return 'application/xml';
    if (/^[\[{]/.test(t)) {
      try { JSON.parse(decLoose.decode(b)); return 'application/json'; } catch (e) { /* not JSON */ }
    }
    return 'text/plain';
  }

  var PREVIEWABLE = /^image\/(png|jpeg|gif|webp|avif|svg\+xml|bmp|x-icon|vnd\.microsoft\.icon)$/;

  /* ---------- Tabs ---------- */

  var tabs = $$('.qr-tab');
  var panes = $$('.tf-pane[data-pane]');
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var name = tab.getAttribute('data-pane');
      tabs.forEach(function (t) {
        var on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      panes.forEach(function (p) { p.hidden = p.getAttribute('data-pane') !== name; });
    });
  });

  function wireSeg(pane, onChange) {
    var btns = $$('.tf-seg button', pane);
    var api = {
      mode: 'encode',
      set: function (m) {
        api.mode = m;
        btns.forEach(function (b) {
          var on = b.getAttribute('data-mode') === m;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        onChange();
      }
    };
    btns.forEach(function (b) {
      b.addEventListener('click', function () { api.set(b.getAttribute('data-mode')); });
    });
    return api;
  }

  // Run fn on input, but debounce when the text is large so typing stays smooth.
  function live(el, fn) {
    var t = 0;
    el.addEventListener('input', function () {
      window.clearTimeout(t);
      if (el.value.length > 200000) t = window.setTimeout(fn, 150);
      else fn();
    });
  }

  function charStats(s) {
    var bytes = enc.encode(s).length;
    var chars = Array.from ? Array.from(s).length : s.length;
    return plural(chars, 'character') + (bytes !== chars ? ' · ' + plural(bytes, 'byte') + ' UTF-8' : '');
  }

  /* ---------- Base64 text ---------- */

  (function () {
    var pane     = $('#b64PaneText');
    var input    = $('#b64In');
    var output   = $('#b64Out');
    var inLabel  = $('#b64InLabel');
    var outLabel = $('#b64OutLabel');
    var inStats  = $('#b64InStats');
    var outStats = $('#b64OutStats');
    var err      = $('#b64Err');
    var warn     = $('#b64Warn');
    var urlSafe  = $('#b64UrlSafe');
    var pad      = $('#b64Pad');
    var wrap     = $('#b64Wrap');

    var seg = wireSeg(pane, function () {
      var encMode = seg.mode === 'encode';
      inLabel.textContent = encMode ? 'Text' : 'Base64';
      outLabel.textContent = encMode ? 'Base64' : 'Text';
      input.placeholder = encMode ? 'Type or paste text — try မင်္ဂလာပါ 👋' : 'Paste Base64 or a data URI — e.g. 4YCZ4YCE4YC64YC54YCC4YCc4YCs4YCV4YCr';
      // Output options only shape encoded output.
      [urlSafe, pad, wrap].forEach(function (o) { o.disabled = !encMode; });
      run();
    });

    function run() {
      var s = input.value;
      note(err, '');
      note(warn, '');
      output.classList.remove('is-bad');
      inStats.textContent = charStats(s);
      if (!s) { output.value = ''; outStats.innerHTML = '&nbsp;'; return; }

      if (seg.mode === 'encode') {
        var bytes = enc.encode(s);
        var out = styleB64(bytesToB64(bytes), urlSafe.checked, pad.checked, wrap.checked);
        output.value = out;
        outStats.textContent = plural(out.length, 'character') + ' · ' + plural(bytes.length, 'byte') + ' in → ' +
          Math.round(out.replace(/\n/g, '').length / Math.max(1, bytes.length) * 100) + '% of the input size';
        return;
      }

      var parts = splitDataUri(s);
      if (parts.uri && !parts.isB64) {
        note(err, 'This data URI is not Base64 (it has no ;base64 marker), so its content is URL-encoded text. Decode it in the URL tab instead.');
        output.value = '';
        outStats.innerHTML = '&nbsp;';
        return;
      }
      var raw;
      try { raw = b64ToBytes(parts.body); } catch (e) {
        note(err, e.message);
        output.value = '';
        outStats.innerHTML = '&nbsp;';
        return;
      }
      var text, ok = true;
      try { text = decStrict.decode(raw); } catch (e) { ok = false; text = decLoose.decode(raw); }
      output.value = text;
      outStats.textContent = plural(raw.length, 'byte') + ' decoded' + (parts.uri ? ' · data URI' + (parts.mime ? ' (' + parts.mime + ')' : '') : '');
      if (!ok) {
        var kind = sniff(raw);
        output.classList.add('is-bad');
        note(warn, 'The decoded bytes are not valid UTF-8 text' +
          (kind !== 'application/octet-stream' && kind !== 'text/plain' ? ' — they look like a ' + (NAMES[kind] || kind) : ' — this is probably binary data') +
          '. Unreadable bytes are shown as �. Use the Base64 → File tab to save it as a file.');
      }
    }

    live(input, run);
    [urlSafe, pad, wrap].forEach(function (o) { o.addEventListener('change', run); });

    $('#b64Swap').addEventListener('click', function () {
      if (output.classList.contains('is-bad')) { showToast('The result is binary — swapping would lose data'); return; }
      var out = output.value;
      seg.set(seg.mode === 'encode' ? 'decode' : 'encode');
      input.value = out;
      run();
      input.focus();
    });
    $('#b64Copy').addEventListener('click', function () { copy(output.value, this, 'Copied ' + outLabel.textContent.toLowerCase()); });
    $('#b64Clear').addEventListener('click', function () { input.value = ''; run(); input.focus(); });

    run();
  })();

  /* ---------- URL encode ---------- */

  (function () {
    var pane     = $('#b64PaneUrl');
    var input    = $('#urlIn');
    var output   = $('#urlOut');
    var inLabel  = $('#urlInLabel');
    var outLabel = $('#urlOutLabel');
    var inStats  = $('#urlInStats');
    var outStats = $('#urlOutStats');
    var err      = $('#urlErr');
    var kind     = $('#urlKind');
    var plus     = $('#urlPlus');
    var plusText = $('#urlPlusText');

    var seg = wireSeg(pane, function () {
      var encMode = seg.mode === 'encode';
      inLabel.textContent = encMode ? 'Text' : 'Encoded';
      outLabel.textContent = encMode ? 'Encoded' : 'Text';
      plusText.textContent = encMode ? 'Spaces as +' : 'Treat + as space';
      kind.options[0].textContent = encMode ? 'A value or query parameter (encodeURIComponent)' : 'A value or query parameter (decodeURIComponent)';
      kind.options[1].textContent = encMode ? 'A whole URL (encodeURI)' : 'A whole URL (decodeURI)';
      input.placeholder = encMode ? 'e.g. café & croissants / 50% off?' : 'e.g. caf%C3%A9%20%26%20croissants';
      run();
    });

    function hex(c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }

    function encode(s) {
      if (kind.value === 'uri') {
        var u = encodeURI(s);
        return plus.checked ? u.replace(/%20/g, '+') : u;
      }
      var c = encodeURIComponent(s);
      // application/x-www-form-urlencoded, as URLSearchParams writes it
      return plus.checked ? c.replace(/[!'()~]/g, hex).replace(/%20/g, '+') : c;
    }

    function decode(s) {
      if (plus.checked) s = s.replace(/\+/g, ' ');
      try {
        return kind.value === 'uri' ? decodeURI(s) : decodeURIComponent(s);
      } catch (e) {
        var bad = /%(?![0-9A-Fa-f]{2})/.exec(s);
        if (bad) throw new Error('Can’t decode: the “%” at position ' + (bad.index + 1) + ' is not followed by two hex digits. A literal % sign should be written as %25.');
        throw new Error('Can’t decode: the %-escapes do not form valid UTF-8. The text may have been encoded as Latin-1 by an old system (for example é as %E9 instead of %C3%A9).');
      }
    }

    function run() {
      var s = input.value;
      note(err, '');
      inStats.textContent = charStats(s);
      if (!s) { output.value = ''; outStats.innerHTML = '&nbsp;'; return; }
      try {
        var out = seg.mode === 'encode' ? encode(s) : decode(s);
        output.value = out;
        outStats.textContent = plural(out.length, 'character');
      } catch (e) {
        output.value = '';
        outStats.innerHTML = '&nbsp;';
        note(err, e instanceof URIError ? 'Can’t encode: the text contains a broken (unpaired) surrogate character, which has no UTF-8 form.' : e.message);
      }
    }

    live(input, run);
    kind.addEventListener('change', run);
    plus.addEventListener('change', run);

    $('#urlSwap').addEventListener('click', function () {
      var out = output.value;
      seg.set(seg.mode === 'encode' ? 'decode' : 'encode');
      input.value = out;
      run();
      input.focus();
    });
    $('#urlCopy').addEventListener('click', function () { copy(output.value, this, 'Copied ' + outLabel.textContent.toLowerCase() + ' text'); });
    $('#urlClear').addEventListener('click', function () { input.value = ''; run(); input.focus(); });

    run();
  })();

  /* ---------- Drag & drop helper ---------- */

  function wireDrop(zone, input, onFiles) {
    ['dragenter', 'dragover'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add('is-over'); });
    });
    ['dragleave', 'dragend', 'drop'].forEach(function (ev) {
      zone.addEventListener(ev, function () { zone.classList.remove('is-over'); });
    });
    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
    });
    input.addEventListener('change', function () {
      if (input.files.length) onFiles(input.files);
      input.value = '';
    });
  }

  function fileRow(name, meta, thumbUrl, label) {
    return '<li class="tf-file">' +
      '<span class="tf-file-ico">' + (thumbUrl ? '<img src="' + esc(thumbUrl) + '" alt="">' : esc(label || 'FILE')) + '</span>' +
      '<span class="tf-file-main"><span class="tf-file-name">' + esc(name) + '</span>' +
      '<span class="tf-file-meta">' + esc(meta) + '</span></span></li>';
  }

  /* ---------- File → Base64 ---------- */

  (function () {
    var drop    = $('#fileDrop');
    var finput  = $('#fileInput');
    var info    = $('#fileInfo');
    var opts    = $('#fileOpts');
    var asUri   = $('#fileDataUri');
    var wrap    = $('#fileWrap');
    var out     = $('#fileOut');
    var stats   = $('#fileStats');
    var warn    = $('#fileWarn');
    var err     = $('#fileErr');
    var actions = $('#fileActions');
    var cssBtn  = $('#fileCss');
    var imgBtn  = $('#fileImg');

    var cur = null;     // { name, size, mime, b64 }
    var thumb = '';
    var full = '';      // complete output text (the textarea may show a truncated copy)

    function reset() {
      cur = null; full = '';
      if (thumb) { URL.revokeObjectURL(thumb); thumb = ''; }
      info.innerHTML = '';
      out.value = '';
      [opts, out, stats, actions].forEach(function (el) { el.hidden = true; });
      note(warn, ''); note(err, '');
    }

    function render() {
      if (!cur) return;
      var body = wrap.checked ? cur.b64.replace(/(.{76})(?=.)/g, '$1\n') : cur.b64;
      full = asUri.checked ? 'data:' + cur.mime + ';base64,' + (wrap.checked ? '\n' : '') + body : body;
      if (full.length > SHOW_MAX) {
        out.value = full.slice(0, SHOW_MAX) + '\n…';
        note(warn, 'The text is ' + size(full.length) + ', too long to show in full here. Only the start is displayed — Copy and Download give you all of it.');
      } else {
        out.value = full;
        note(warn, '');
      }
      var b64len = cur.b64.length;
      var grow = cur.size ? ((b64len / cur.size - 1) * 100) : 0;
      stats.innerHTML = 'File <b>' + esc(size(cur.size)) + '</b> → Base64 <b>' + esc(size(full.length)) + '</b> ' +
        '<span class="tf-up">(+' + grow.toFixed(1) + '%)</span> · ' + esc(plural(full.length, 'character'));
      var isImg = /^image\//.test(cur.mime);
      cssBtn.hidden = !isImg;
      imgBtn.hidden = !isImg;
    }

    function load(files) {
      reset();
      var f = files[0];
      if (!f) return;
      if (f.size > MAX_FILE) {
        note(err, '“' + f.name + '” is ' + size(f.size) + '. This tool handles files up to 100 MB — the Base64 text of a bigger file is too large for a browser text box to be useful.');
        return;
      }
      if (f.size === 0) { note(err, '“' + f.name + '” is empty (0 bytes), so there is nothing to encode.'); return; }

      var reader = new FileReader();
      reader.onerror = function () { note(err, 'The browser could not read “' + f.name + '”.'); };
      reader.onload = function () {
        var res = String(reader.result);
        var comma = res.indexOf(',');
        var b64 = res.slice(comma + 1);
        // Trust the browser's type, but fall back to sniffing for unknown files.
        var mime = f.type;
        if (!mime) {
          var head = b64ToBytes(b64.slice(0, 5464)); // ~4 KB
          mime = sniff(head);
        }
        cur = { name: f.name, size: f.size, mime: mime, b64: b64 };
        if (/^image\//.test(mime) && f.size < 30 * 1024 * 1024) thumb = URL.createObjectURL(f);
        info.innerHTML = fileRow(f.name, size(f.size) + ' · ' + mime, thumb, (f.name.split('.').pop() || 'file').slice(0, 4).toUpperCase());
        [opts, out, stats, actions].forEach(function (el) { el.hidden = false; });
        render();
        if (files.length > 1) note(warn, 'Only the first file is converted — drop one file at a time.');
      };
      reader.readAsDataURL(f);
    }

    wireDrop(drop, finput, load);
    asUri.addEventListener('change', render);
    wrap.addEventListener('change', render);

    $('#fileCopy').addEventListener('click', function () { copy(full, null, 'Copied ' + size(full.length) + ' of Base64'); });
    $('#fileSave').addEventListener('click', function () {
      if (!cur) return;
      download(new Blob([full], { type: 'text/plain' }), cur.name + '.base64.txt');
      showToast('Downloaded');
    });
    cssBtn.addEventListener('click', function () {
      if (cur) copy("url('data:" + cur.mime + ';base64,' + cur.b64 + "')", null, 'Copied CSS url()');
    });
    imgBtn.addEventListener('click', function () {
      if (cur) copy('<img src="data:' + cur.mime + ';base64,' + cur.b64 + '" alt="">', null, 'Copied <img> tag');
    });
  })();

  /* ---------- Base64 → File ---------- */

  (function () {
    var input   = $('#outIn');
    var err     = $('#outErr');
    var info    = $('#outInfo');
    var preview = $('#outPreview');
    var img     = $('#outImg');
    var saveRow = $('#outSaveRow');
    var name    = $('#outName');

    var blob = null;
    var url = '';
    var lastExt = 'bin';

    function clear() {
      blob = null;
      if (url) { URL.revokeObjectURL(url); url = ''; }
      info.innerHTML = '';
      preview.hidden = true;
      img.removeAttribute('src');
      saveRow.hidden = true;
    }

    function run() {
      clear();
      note(err, '');
      var s = input.value.trim();
      if (!s) return;

      var parts = splitDataUri(s);
      var bytes;
      if (parts.uri && !parts.isB64) {
        try { bytes = enc.encode(decodeURIComponent(parts.body)); } catch (e) {
          note(err, 'This data URI is URL-encoded, and its %-escapes are broken, so it can’t be decoded.');
          return;
        }
      } else {
        try { bytes = b64ToBytes(parts.body); } catch (e) { note(err, e.message); return; }
      }
      if (!bytes.length) { note(err, 'There is no data after the data URI header.'); return; }

      var sniffed = sniff(bytes);
      var declared = parts.mime;
      var mime = declared || sniffed;
      // A declared type wins, but a generic one is replaced by what the bytes say.
      if (!declared || declared === 'application/octet-stream') mime = sniffed;

      blob = new Blob([bytes], { type: mime });
      var ext = EXT[mime] || (mime.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
      var label = NAMES[mime] || mime;
      var meta = size(bytes.length) + ' · ' + mime;
      if (declared && declared !== sniffed && sniffed !== 'application/octet-stream' && sniffed !== 'text/plain' && declared !== 'application/octet-stream') {
        meta += ' · the data itself looks like ' + (NAMES[sniffed] || sniffed);
      }
      info.innerHTML = fileRow(label, meta, '', ext.toUpperCase());

      // Keep a name the user typed; only swap the extension we added.
      var curName = name.value.trim();
      if (!curName || curName === 'decoded.' + lastExt) name.value = 'decoded.' + ext;
      lastExt = ext;
      saveRow.hidden = false;

      if (PREVIEWABLE.test(mime)) {
        url = URL.createObjectURL(blob);
        img.onerror = function () { preview.hidden = true; };
        img.onload = function () {
          preview.hidden = false;
          info.querySelector('.tf-file-meta').textContent = meta + ' · ' + img.naturalWidth + ' × ' + img.naturalHeight + ' px';
        };
        img.src = url;
      }
    }

    live(input, run);
    $('#outClear').addEventListener('click', function () { input.value = ''; run(); input.focus(); });
    $('#outSave').addEventListener('click', function () {
      if (!blob) return;
      var n = name.value.trim().replace(/[\\\/:*?"<>|]+/g, '_') || ('decoded.' + lastExt);
      download(blob, n);
      showToast('Downloaded ' + n);
    });
  })();
})();
