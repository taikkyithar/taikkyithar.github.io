/* =============================================================
   Hash Generator — MD5, SHA-1, SHA-256, SHA-384, SHA-512 (+ HMAC)

   Everything runs in this tab; text and files are never uploaded.

   • SHA family: the browser's Web Crypto API (crypto.subtle). It
     only hashes a complete buffer, so a file is read fully into
     memory first. Above SHA_MAX bytes only MD5 is computed.
   • MD5 is not in Web Crypto, so it is implemented below as an
     incremental hash (RFC 1321) and fed the file in 4 MB pieces —
     it works for files of any size.
   • HMAC (RFC 2104): Web Crypto for SHA, hand-rolled for MD5.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  var textIn    = $('#hashText');
  var textStats = $('#hashTextStats');
  var drop      = $('#hashDrop');
  var fileIn    = $('#hashFile');
  var fileInfo  = $('#hashFileInfo');
  var progress  = $('#hashProgress');
  var progFill  = $('#hashProgressFill');
  var progText  = $('#hashProgressText');
  var cancelBtn = $('#hashCancel');
  var warn      = $('#hashWarn');
  var upper     = $('#hashUpper');
  var hmacOn    = $('#hashHmac');
  var keyField  = $('#hashKeyField');
  var keyIn     = $('#hashKey');
  var rowsEl    = $('#hashRows');
  var verifyBox = $('#hashVerify');
  var compare   = $('#hashCompare');
  var verdict   = $('#hashVerdict');
  var timeEl    = $('#hashTime');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!textIn || !rowsEl) return;

  var CHUNK    = 4 * 1024 * 1024;
  var SHA_WARN = 500 * 1024 * 1024;
  var SHA_MAX  = 2 * 1024 * 1024 * 1024 - 1;

  var ALGOS = [
    { id: 'md5',    name: 'MD5',     subtle: null,      hex: 32 },
    { id: 'sha1',   name: 'SHA-1',   subtle: 'SHA-1',   hex: 40 },
    { id: 'sha256', name: 'SHA-256', subtle: 'SHA-256', hex: 64 },
    { id: 'sha384', name: 'SHA-384', subtle: 'SHA-384', hex: 96 },
    { id: 'sha512', name: 'SHA-512', subtle: 'SHA-512', hex: 128 }
  ];

  var subtle = window.crypto && window.crypto.subtle;
  var enc = new TextEncoder();

  /* ---------- MD5 (RFC 1321), incremental ---------- */

  // The 64 steps are written out in full, with no helper calls: V8 stops
  // inlining after a few dozen call sites, and every non-inlined call boxes
  // its 32-bit arguments, which made a loop-based version ~30x slower.
  function Md5() {
    this.h = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]);
    this.buf = new Uint8Array(64);
    this.len = 0;        // bytes waiting in buf
    this.total = 0;      // total bytes hashed
  }

  Md5.prototype._block = function (m, o) {
    var h = this.h;
    var x0 = m[o + 0] | (m[o + 1] << 8) | (m[o + 2] << 16) | (m[o + 3] << 24);
    var x1 = m[o + 4] | (m[o + 5] << 8) | (m[o + 6] << 16) | (m[o + 7] << 24);
    var x2 = m[o + 8] | (m[o + 9] << 8) | (m[o + 10] << 16) | (m[o + 11] << 24);
    var x3 = m[o + 12] | (m[o + 13] << 8) | (m[o + 14] << 16) | (m[o + 15] << 24);
    var x4 = m[o + 16] | (m[o + 17] << 8) | (m[o + 18] << 16) | (m[o + 19] << 24);
    var x5 = m[o + 20] | (m[o + 21] << 8) | (m[o + 22] << 16) | (m[o + 23] << 24);
    var x6 = m[o + 24] | (m[o + 25] << 8) | (m[o + 26] << 16) | (m[o + 27] << 24);
    var x7 = m[o + 28] | (m[o + 29] << 8) | (m[o + 30] << 16) | (m[o + 31] << 24);
    var x8 = m[o + 32] | (m[o + 33] << 8) | (m[o + 34] << 16) | (m[o + 35] << 24);
    var x9 = m[o + 36] | (m[o + 37] << 8) | (m[o + 38] << 16) | (m[o + 39] << 24);
    var x10 = m[o + 40] | (m[o + 41] << 8) | (m[o + 42] << 16) | (m[o + 43] << 24);
    var x11 = m[o + 44] | (m[o + 45] << 8) | (m[o + 46] << 16) | (m[o + 47] << 24);
    var x12 = m[o + 48] | (m[o + 49] << 8) | (m[o + 50] << 16) | (m[o + 51] << 24);
    var x13 = m[o + 52] | (m[o + 53] << 8) | (m[o + 54] << 16) | (m[o + 55] << 24);
    var x14 = m[o + 56] | (m[o + 57] << 8) | (m[o + 58] << 16) | (m[o + 59] << 24);
    var x15 = m[o + 60] | (m[o + 61] << 8) | (m[o + 62] << 16) | (m[o + 63] << 24);
    var a = h[0], b = h[1], c = h[2], d = h[3];
    a = (a + ((b & c) | (~b & d)) + x0 + -680876936) | 0; a = (((a << 7) | (a >>> 25)) + b) | 0;
    d = (d + ((a & b) | (~a & c)) + x1 + -389564586) | 0; d = (((d << 12) | (d >>> 20)) + a) | 0;
    c = (c + ((d & a) | (~d & b)) + x2 + 606105819) | 0; c = (((c << 17) | (c >>> 15)) + d) | 0;
    b = (b + ((c & d) | (~c & a)) + x3 + -1044525330) | 0; b = (((b << 22) | (b >>> 10)) + c) | 0;
    a = (a + ((b & c) | (~b & d)) + x4 + -176418897) | 0; a = (((a << 7) | (a >>> 25)) + b) | 0;
    d = (d + ((a & b) | (~a & c)) + x5 + 1200080426) | 0; d = (((d << 12) | (d >>> 20)) + a) | 0;
    c = (c + ((d & a) | (~d & b)) + x6 + -1473231341) | 0; c = (((c << 17) | (c >>> 15)) + d) | 0;
    b = (b + ((c & d) | (~c & a)) + x7 + -45705983) | 0; b = (((b << 22) | (b >>> 10)) + c) | 0;
    a = (a + ((b & c) | (~b & d)) + x8 + 1770035416) | 0; a = (((a << 7) | (a >>> 25)) + b) | 0;
    d = (d + ((a & b) | (~a & c)) + x9 + -1958414417) | 0; d = (((d << 12) | (d >>> 20)) + a) | 0;
    c = (c + ((d & a) | (~d & b)) + x10 + -42063) | 0; c = (((c << 17) | (c >>> 15)) + d) | 0;
    b = (b + ((c & d) | (~c & a)) + x11 + -1990404162) | 0; b = (((b << 22) | (b >>> 10)) + c) | 0;
    a = (a + ((b & c) | (~b & d)) + x12 + 1804603682) | 0; a = (((a << 7) | (a >>> 25)) + b) | 0;
    d = (d + ((a & b) | (~a & c)) + x13 + -40341101) | 0; d = (((d << 12) | (d >>> 20)) + a) | 0;
    c = (c + ((d & a) | (~d & b)) + x14 + -1502002290) | 0; c = (((c << 17) | (c >>> 15)) + d) | 0;
    b = (b + ((c & d) | (~c & a)) + x15 + 1236535329) | 0; b = (((b << 22) | (b >>> 10)) + c) | 0;
    a = (a + ((b & d) | (c & ~d)) + x1 + -165796510) | 0; a = (((a << 5) | (a >>> 27)) + b) | 0;
    d = (d + ((a & c) | (b & ~c)) + x6 + -1069501632) | 0; d = (((d << 9) | (d >>> 23)) + a) | 0;
    c = (c + ((d & b) | (a & ~b)) + x11 + 643717713) | 0; c = (((c << 14) | (c >>> 18)) + d) | 0;
    b = (b + ((c & a) | (d & ~a)) + x0 + -373897302) | 0; b = (((b << 20) | (b >>> 12)) + c) | 0;
    a = (a + ((b & d) | (c & ~d)) + x5 + -701558691) | 0; a = (((a << 5) | (a >>> 27)) + b) | 0;
    d = (d + ((a & c) | (b & ~c)) + x10 + 38016083) | 0; d = (((d << 9) | (d >>> 23)) + a) | 0;
    c = (c + ((d & b) | (a & ~b)) + x15 + -660478335) | 0; c = (((c << 14) | (c >>> 18)) + d) | 0;
    b = (b + ((c & a) | (d & ~a)) + x4 + -405537848) | 0; b = (((b << 20) | (b >>> 12)) + c) | 0;
    a = (a + ((b & d) | (c & ~d)) + x9 + 568446438) | 0; a = (((a << 5) | (a >>> 27)) + b) | 0;
    d = (d + ((a & c) | (b & ~c)) + x14 + -1019803690) | 0; d = (((d << 9) | (d >>> 23)) + a) | 0;
    c = (c + ((d & b) | (a & ~b)) + x3 + -187363961) | 0; c = (((c << 14) | (c >>> 18)) + d) | 0;
    b = (b + ((c & a) | (d & ~a)) + x8 + 1163531501) | 0; b = (((b << 20) | (b >>> 12)) + c) | 0;
    a = (a + ((b & d) | (c & ~d)) + x13 + -1444681467) | 0; a = (((a << 5) | (a >>> 27)) + b) | 0;
    d = (d + ((a & c) | (b & ~c)) + x2 + -51403784) | 0; d = (((d << 9) | (d >>> 23)) + a) | 0;
    c = (c + ((d & b) | (a & ~b)) + x7 + 1735328473) | 0; c = (((c << 14) | (c >>> 18)) + d) | 0;
    b = (b + ((c & a) | (d & ~a)) + x12 + -1926607734) | 0; b = (((b << 20) | (b >>> 12)) + c) | 0;
    a = (a + (b ^ c ^ d) + x5 + -378558) | 0; a = (((a << 4) | (a >>> 28)) + b) | 0;
    d = (d + (a ^ b ^ c) + x8 + -2022574463) | 0; d = (((d << 11) | (d >>> 21)) + a) | 0;
    c = (c + (d ^ a ^ b) + x11 + 1839030562) | 0; c = (((c << 16) | (c >>> 16)) + d) | 0;
    b = (b + (c ^ d ^ a) + x14 + -35309556) | 0; b = (((b << 23) | (b >>> 9)) + c) | 0;
    a = (a + (b ^ c ^ d) + x1 + -1530992060) | 0; a = (((a << 4) | (a >>> 28)) + b) | 0;
    d = (d + (a ^ b ^ c) + x4 + 1272893353) | 0; d = (((d << 11) | (d >>> 21)) + a) | 0;
    c = (c + (d ^ a ^ b) + x7 + -155497632) | 0; c = (((c << 16) | (c >>> 16)) + d) | 0;
    b = (b + (c ^ d ^ a) + x10 + -1094730640) | 0; b = (((b << 23) | (b >>> 9)) + c) | 0;
    a = (a + (b ^ c ^ d) + x13 + 681279174) | 0; a = (((a << 4) | (a >>> 28)) + b) | 0;
    d = (d + (a ^ b ^ c) + x0 + -358537222) | 0; d = (((d << 11) | (d >>> 21)) + a) | 0;
    c = (c + (d ^ a ^ b) + x3 + -722521979) | 0; c = (((c << 16) | (c >>> 16)) + d) | 0;
    b = (b + (c ^ d ^ a) + x6 + 76029189) | 0; b = (((b << 23) | (b >>> 9)) + c) | 0;
    a = (a + (b ^ c ^ d) + x9 + -640364487) | 0; a = (((a << 4) | (a >>> 28)) + b) | 0;
    d = (d + (a ^ b ^ c) + x12 + -421815835) | 0; d = (((d << 11) | (d >>> 21)) + a) | 0;
    c = (c + (d ^ a ^ b) + x15 + 530742520) | 0; c = (((c << 16) | (c >>> 16)) + d) | 0;
    b = (b + (c ^ d ^ a) + x2 + -995338651) | 0; b = (((b << 23) | (b >>> 9)) + c) | 0;
    a = (a + (c ^ (b | ~d)) + x0 + -198630844) | 0; a = (((a << 6) | (a >>> 26)) + b) | 0;
    d = (d + (b ^ (a | ~c)) + x7 + 1126891415) | 0; d = (((d << 10) | (d >>> 22)) + a) | 0;
    c = (c + (a ^ (d | ~b)) + x14 + -1416354905) | 0; c = (((c << 15) | (c >>> 17)) + d) | 0;
    b = (b + (d ^ (c | ~a)) + x5 + -57434055) | 0; b = (((b << 21) | (b >>> 11)) + c) | 0;
    a = (a + (c ^ (b | ~d)) + x12 + 1700485571) | 0; a = (((a << 6) | (a >>> 26)) + b) | 0;
    d = (d + (b ^ (a | ~c)) + x3 + -1894986606) | 0; d = (((d << 10) | (d >>> 22)) + a) | 0;
    c = (c + (a ^ (d | ~b)) + x10 + -1051523) | 0; c = (((c << 15) | (c >>> 17)) + d) | 0;
    b = (b + (d ^ (c | ~a)) + x1 + -2054922799) | 0; b = (((b << 21) | (b >>> 11)) + c) | 0;
    a = (a + (c ^ (b | ~d)) + x8 + 1873313359) | 0; a = (((a << 6) | (a >>> 26)) + b) | 0;
    d = (d + (b ^ (a | ~c)) + x15 + -30611744) | 0; d = (((d << 10) | (d >>> 22)) + a) | 0;
    c = (c + (a ^ (d | ~b)) + x6 + -1560198380) | 0; c = (((c << 15) | (c >>> 17)) + d) | 0;
    b = (b + (d ^ (c | ~a)) + x13 + 1309151649) | 0; b = (((b << 21) | (b >>> 11)) + c) | 0;
    a = (a + (c ^ (b | ~d)) + x4 + -145523070) | 0; a = (((a << 6) | (a >>> 26)) + b) | 0;
    d = (d + (b ^ (a | ~c)) + x11 + -1120210379) | 0; d = (((d << 10) | (d >>> 22)) + a) | 0;
    c = (c + (a ^ (d | ~b)) + x2 + 718787259) | 0; c = (((c << 15) | (c >>> 17)) + d) | 0;
    b = (b + (d ^ (c | ~a)) + x9 + -343485551) | 0; b = (((b << 21) | (b >>> 11)) + c) | 0;
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
  };

  Md5.prototype.update = function (data) {
    var i = 0, n = data.length;
    this.total += n;
    if (this.len) {
      while (this.len < 64 && i < n) this.buf[this.len++] = data[i++];
      if (this.len < 64) return this;
      this._block(this.buf, 0);
      this.len = 0;
    }
    for (; i + 64 <= n; i += 64) this._block(data, i);
    while (i < n) this.buf[this.len++] = data[i++];
    return this;
  };

  Md5.prototype.digest = function () {
    var bits = this.total * 8;
    var padLen = (this.len < 56 ? 56 : 120) - this.len;
    var pad = new Uint8Array(padLen + 8);
    pad[0] = 0x80;
    // 64-bit little-endian bit length (lo, hi)
    var lo = bits >>> 0, hi = Math.floor(bits / 4294967296) >>> 0;
    for (var k = 0; k < 4; k++) {
      pad[padLen + k] = (lo >>> (8 * k)) & 255;
      pad[padLen + 4 + k] = (hi >>> (8 * k)) & 255;
    }
    var total = this.total;
    this.update(pad);
    this.total = total;
    var out = new Uint8Array(16);
    for (var w = 0; w < 4; w++) {
      for (var q = 0; q < 4; q++) out[w * 4 + q] = (this.h[w] >>> (8 * q)) & 255;
    }
    return out;
  };

  function md5(bytes) { return new Md5().update(bytes).digest(); }

  // HMAC-MD5 as an incremental object with the same update/digest shape.
  function HmacMd5(key) {
    if (key.length > 64) key = md5(key);
    var k = new Uint8Array(64);
    k.set(key);
    this.opad = new Uint8Array(64);
    var ipad = new Uint8Array(64);
    for (var i = 0; i < 64; i++) { ipad[i] = k[i] ^ 0x36; this.opad[i] = k[i] ^ 0x5c; }
    this.inner = new Md5().update(ipad);
  }
  HmacMd5.prototype.update = function (d) { this.inner.update(d); return this; };
  HmacMd5.prototype.digest = function () {
    return new Md5().update(this.opad).update(this.inner.digest()).digest();
  };

  /* ---------- Helpers ---------- */

  var HEX = [];
  for (var hi2 = 0; hi2 < 256; hi2++) HEX[hi2] = (hi2 + 0x100).toString(16).slice(1);
  function toHex(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += HEX[b[i]];
    return s;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function size(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }

  function note(el, msg) {
    el.textContent = msg || '';
    el.classList.toggle('show', !!msg);
  }

  function showToast(msg) {
    if (!toast) return;
    toastText.textContent = msg;
    toast.classList.add('show');
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(function () { toast.classList.remove('show'); }, 1800);
  }

  function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy rejected')); }
      catch (e) { reject(e); } finally { document.body.removeChild(ta); }
    });
  }

  function copy(text, btn, msg) {
    writeClipboard(text).then(function () {
      showToast(msg || 'Copied');
      if (!btn) return;
      var prev = btn.textContent;
      btn.textContent = 'Copied';
      btn.classList.add('copied');
      window.setTimeout(function () { btn.textContent = prev; btn.classList.remove('copied'); }, 1400);
    }).catch(function () { showToast('Copy failed — select and copy manually'); });
  }

  /* ---------- Results rows ---------- */

  // results[id] = lowercase hex, or null (not computed) / '' (pending)
  var results = {};
  var reasons = {};   // id -> why it is missing
  var rowEls = {};

  ALGOS.forEach(function (a) {
    var row = document.createElement('div');
    row.className = 'tf-hash';
    row.innerHTML = '<span class="tf-hash-name"></span><code class="is-empty">—</code>' +
      '<button type="button" class="copy-btn" disabled>Copy</button>';
    var btn = row.querySelector('button');
    btn.setAttribute('aria-label', 'Copy ' + a.name);
    btn.addEventListener('click', function () {
      if (results[a.id]) copy(fmt(results[a.id]), btn, 'Copied ' + label(a));
    });
    rowsEl.appendChild(row);
    rowEls[a.id] = row;
  });

  function fmt(hex) { return upper.checked ? hex.toUpperCase() : hex; }
  function label(a) { return (hmacOn.checked ? 'HMAC-' : '') + a.name; }

  function render() {
    ALGOS.forEach(function (a) {
      var row = rowEls[a.id];
      var v = results[a.id];
      var code = row.querySelector('code');
      row.querySelector('.tf-hash-name').textContent = label(a);
      code.classList.toggle('is-empty', !v);
      code.textContent = v ? fmt(v) : (v === '' ? 'Calculating…' : (reasons[a.id] || '—'));
      row.querySelector('button').disabled = !v;
    });
    check();
  }

  /* ---------- Compare / verify ---------- */

  // Accepts hex with spaces/colons, "hash  filename" lines, and SRI
  // ("sha256-<base64>") values.
  function normalise(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    var sri = /^sha(256|384|512)-([A-Za-z0-9+\/=]+)$/.exec(s);
    if (sri) {
      try {
        var bin = atob(sri[2]), h = '';
        for (var i = 0; i < bin.length; i++) h += HEX[bin.charCodeAt(i)];
        return h;
      } catch (e) { return s; }
    }
    // "SHA256 (file) = abc…" (BSD style): keep what follows the "="
    var bsd = /\)\s*=\s*(.+)$/.exec(s);
    if (bsd) s = bsd[1];
    // Join leading hex groups ("BA78 16BF …" or "ba:78:…") and keep the
    // longest run that has a real hash length, so a trailing file name —
    // even one made of hex letters, like "abc.txt" or "cafe.iso" — is ignored.
    var tokens = s.split(/[\s:]+/), acc = '', best = '';
    for (var t = 0; t < tokens.length; t++) {
      if (!/^[0-9a-fA-F]+$/.test(tokens[t])) break;
      acc += tokens[t];
      if (LENGTHS.indexOf(acc.length) !== -1) best = acc;
      if (acc.length > 128) break;
    }
    if (best) return best.toLowerCase();
    var run = /[0-9a-fA-F]{32,}/.exec(s);
    return (run ? run[0] : s.replace(/[\s:]/g, '')).toLowerCase();
  }

  var LENGTHS = ALGOS.map(function (a) { return a.hex; });

  function check() {
    var want = normalise(compare.value);
    ALGOS.forEach(function (a) { rowEls[a.id].classList.remove('is-match'); });
    verifyBox.classList.remove('is-match', 'is-nomatch');
    verdict.className = 'tf-verdict';
    verdict.textContent = '';
    if (!want) return;

    var have = ALGOS.filter(function (a) { return results[a.id]; });
    if (!have.length) {
      verdict.textContent = 'Add some text or a file first, then the checksum is compared automatically.';
      return;
    }
    var hit = null;
    have.forEach(function (a) { if (results[a.id] === want) hit = a; });
    if (hit) {
      rowEls[hit.id].classList.add('is-match');
      verifyBox.classList.add('is-match');
      verdict.classList.add('ok');
      verdict.textContent = '✓ Match — this is the ' + label(hit) + ' of your ' + (mode === 'file' ? 'file' : 'text') + '.';
      return;
    }
    verifyBox.classList.add('is-nomatch');
    verdict.classList.add('bad');
    if (!/^[0-9a-f]+$/.test(want)) {
      verdict.textContent = '✗ That isn’t a hex checksum — it should only contain 0–9 and a–f.';
      return;
    }
    var same = ALGOS.filter(function (a) { return a.hex === want.length; })[0];
    if (same && !results[same.id]) {
      verdict.textContent = '✗ This looks like a ' + same.name + ' checksum, which hasn’t been calculated for this ' + (mode === 'file' ? 'file' : 'input') + '.';
    } else if (same) {
      verdict.textContent = '✗ No match. It is the length of a ' + same.name + ', but the ' + label(same) + ' is different — the ' +
        (mode === 'file' ? 'file is damaged, incomplete or not the original.' : 'input is not the same.');
    } else {
      verdict.textContent = '✗ No match, and ' + want.length + ' hex characters isn’t the length of any of these algorithms (32, 40, 64, 96 or 128).';
    }
  }

  /* ---------- Hashing ---------- */

  var mode = 'text';
  var job = 0;              // bumped to cancel any running hash

  function getKey() { return enc.encode(keyIn.value); }

  function needsKey() { return hmacOn.checked && !keyIn.value; }

  function subtleHash(a, data, key) {
    if (!key) return subtle.digest(a.subtle, data);
    return subtle.importKey('raw', key, { name: 'HMAC', hash: a.subtle }, false, ['sign'])
      .then(function (k) { return subtle.sign('HMAC', k, data); });
  }

  function newMd5(key) { return key ? new HmacMd5(key) : new Md5(); }

  function clearResults(reason) {
    ALGOS.forEach(function (a) { results[a.id] = null; reasons[a.id] = reason || ''; });
  }

  function hashText() {
    var my = ++job;
    var s = textIn.value;
    var bytes = enc.encode(s);
    textStats.textContent = bytes.length.toLocaleString() + ' byte' + (bytes.length === 1 ? '' : 's') + ' (UTF-8)';
    timeEl.textContent = '';
    if (needsKey()) { clearResults('Enter a secret key above'); render(); return; }
    var key = hmacOn.checked ? getKey() : null;

    clearResults();
    results.md5 = toHex(newMd5(key).update(bytes).digest());
    if (!subtle) {
      ALGOS.forEach(function (a) { if (a.subtle) reasons[a.id] = 'Needs Web Crypto (HTTPS)'; });
      render();
      return;
    }
    ALGOS.forEach(function (a) { if (a.subtle) results[a.id] = ''; });
    render();
    Promise.all(ALGOS.filter(function (a) { return a.subtle; }).map(function (a) {
      return subtleHash(a, bytes, key).then(function (d) { return [a.id, toHex(d)]; });
    })).then(function (list) {
      if (my !== job) return;
      list.forEach(function (p) { results[p[0]] = p[1]; });
      render();
    }).catch(function (e) {
      if (my !== job) return;
      ALGOS.forEach(function (a) { if (a.subtle) { results[a.id] = null; reasons[a.id] = 'Web Crypto error'; } });
      render();
      note(warn, 'The browser refused to hash: ' + (e && e.message ? e.message : e));
    });
  }

  var currentFile = null;

  function readChunk(file, start, end) {
    var blob = file.slice(start, end);
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.readAsArrayBuffer(blob);
    });
  }

  function setProgress(done, total) {
    var pct = total ? Math.min(100, done / total * 100) : 100;
    progFill.style.width = pct.toFixed(1) + '%';
    progText.textContent = Math.floor(pct) + '% · ' + size(done) + ' / ' + size(total);
  }

  function hashFile() {
    var file = currentFile;
    var my = ++job;
    note(warn, '');
    timeEl.textContent = '';
    if (!file) { clearResults(); render(); return; }
    if (needsKey()) { clearResults('Enter a secret key above'); render(); return; }
    var key = hmacOn.checked ? getKey() : null;

    var doSha = !!subtle && file.size <= SHA_MAX;
    var whole = null;
    if (doSha) {
      try { whole = new Uint8Array(file.size); } catch (e) { doSha = false; }
    }
    clearResults();
    ALGOS.forEach(function (a) {
      if (!a.subtle) results[a.id] = '';
      else if (doSha) results[a.id] = '';
      else reasons[a.id] = !subtle ? 'Needs Web Crypto (HTTPS)' : 'Not computed — file too large for Web Crypto';
    });
    render();

    if (!subtle) {
      note(warn, 'This browser has no Web Crypto (it needs HTTPS), so only MD5 can be computed here.');
    } else if (!doSha) {
      note(warn, 'At ' + size(file.size) + ' this file is too large for the browser to hold in memory for SHA hashing, so only MD5 is computed. For SHA-256 run:  certutil -hashfile "' + file.name + '" SHA256  (Windows),  shasum -a 256  (macOS) or  sha256sum  (Linux).');
    } else if (file.size > SHA_WARN) {
      note(warn, 'Large file: SHA hashes need the whole ' + size(file.size) + ' in memory at once, because Web Crypto can’t hash in pieces. If the tab runs out of memory (more likely on phones), MD5 still works for any size.');
    }

    var h = newMd5(key);
    var t0 = performance.now();
    var pos = 0;
    progress.hidden = false;
    setProgress(0, file.size);

    function next() {
      if (my !== job) return;
      if (pos >= file.size) return finish();
      var end = Math.min(pos + CHUNK, file.size);
      readChunk(file, pos, end).then(function (buf) {
        if (my !== job) return;
        var bytes = new Uint8Array(buf);
        h.update(bytes);
        if (whole) whole.set(bytes, pos);
        pos = end;
        setProgress(pos, file.size);
        next();
      }).catch(function (e) {
        if (my !== job) return;
        progress.hidden = true;
        clearResults('Could not read the file');
        render();
        note(warn, 'The browser could not read “' + file.name + '”' + (e && e.message ? ': ' + e.message : '') + '. If it is on a network drive or was moved, copy it to your computer and try again.');
      });
    }

    function finish() {
      results.md5 = toHex(h.digest());
      render();
      if (!doSha) return done();
      progText.textContent = 'SHA…';
      var algos = ALGOS.filter(function (a) { return a.subtle; });
      // One at a time keeps peak memory lower than four in parallel.
      var p = Promise.resolve();
      algos.forEach(function (a) {
        p = p.then(function () {
          if (my !== job) return;
          return subtleHash(a, whole, key).then(function (d) {
            if (my !== job) return;
            results[a.id] = toHex(d);
            render();
          });
        });
      });
      p.then(done).catch(function (e) {
        if (my !== job) return;
        algos.forEach(function (a) { if (!results[a.id]) { results[a.id] = null; reasons[a.id] = 'Failed — out of memory?'; } });
        render();
        note(warn, 'The browser could not compute the SHA hashes (' + (e && e.message ? e.message : 'unknown error') + '). This usually means the file is too large for the memory available. MD5 above is still correct.');
        done();
      });
    }

    function done() {
      whole = null;
      if (my !== job) return;
      progress.hidden = true;
      var secs = (performance.now() - t0) / 1000;
      timeEl.textContent = 'Hashed ' + size(file.size) + ' in ' + (secs < 10 ? secs.toFixed(2) : secs.toFixed(1)) + ' s';
    }

    next();
  }

  function run() { if (mode === 'text') hashText(); else hashFile(); }

  /* ---------- Wiring ---------- */

  $$('.qr-tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      mode = tab.getAttribute('data-pane');
      $$('.qr-tab').forEach(function (t) {
        var on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $$('.tf-pane[data-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-pane') !== mode; });
      job++;
      progress.hidden = true;
      run();
    });
  });

  var tTimer = 0;
  textIn.addEventListener('input', function () {
    window.clearTimeout(tTimer);
    tTimer = window.setTimeout(hashText, textIn.value.length > 100000 ? 200 : 40);
  });
  $('#hashClear').addEventListener('click', function () { textIn.value = ''; hashText(); textIn.focus(); });

  function onFiles(files) {
    var f = files[0];
    if (!f) return;
    currentFile = f;
    fileInfo.innerHTML = '<li class="tf-file"><span class="tf-file-ico">' +
      esc((f.name.split('.').pop() || 'file').slice(0, 4).toUpperCase()) + '</span>' +
      '<span class="tf-file-main"><span class="tf-file-name">' + esc(f.name) + '</span>' +
      '<span class="tf-file-meta">' + esc(size(f.size) + (f.size >= 1024 ? ' · ' + f.size.toLocaleString() + ' bytes' : '')) + '</span></span></li>';
    drop.classList.add('is-compact');
    hashFile();
  }

  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
  });
  ['dragleave', 'dragend', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function () { drop.classList.remove('is-over'); });
  });
  drop.addEventListener('drop', function (e) {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
  });
  fileIn.addEventListener('change', function () {
    if (fileIn.files.length) onFiles(fileIn.files);
    fileIn.value = '';
  });

  cancelBtn.addEventListener('click', function () {
    job++;
    progress.hidden = true;
    clearResults('Cancelled');
    render();
  });

  upper.addEventListener('change', render);
  hmacOn.addEventListener('change', function () {
    keyField.hidden = !hmacOn.checked;
    if (hmacOn.checked) keyIn.focus();
    run();
  });
  var kTimer = 0;
  keyIn.addEventListener('input', function () {
    window.clearTimeout(kTimer);
    kTimer = window.setTimeout(run, mode === 'file' ? 400 : 60);
  });
  compare.addEventListener('input', check);

  $('#hashCopyAll').addEventListener('click', function () {
    var lines = ALGOS.filter(function (a) { return results[a.id]; }).map(function (a) {
      return label(a) + ': ' + fmt(results[a.id]);
    });
    if (!lines.length) { showToast('Nothing to copy yet'); return; }
    if (mode === 'file' && currentFile) lines.unshift(currentFile.name + ' (' + currentFile.size + ' bytes)');
    copy(lines.join('\n'), null, 'Copied ' + (lines.length - (mode === 'file' && currentFile ? 1 : 0)) + ' hashes');
  });

  hashText();
})();
