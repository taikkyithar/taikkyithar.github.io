/* =============================================================
   Password Breach Checker — Have I Been Pwned, k-anonymity

   How it works
   ------------
     1. SHA-1 the password locally with Web Crypto.
     2. Send only the first 5 hex characters of the hash to
        https://api.pwnedpasswords.com/range/<prefix>
        (CORS `*`; the `Add-Padding` request header is allowed by its
        preflight, so responses are padded with fake count-0 rows).
     3. Look for the remaining 35 characters in the response, locally.

   The password is never stored, logged or sent, and the box is
   emptied when the page is left (pagehide) or restored from the
   back/forward cache.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var form      = $('#pwbForm');
  var input     = $('#pwbInput');
  var eye       = $('#pwbEye');
  var clearBtn  = $('#pwbClear');
  var goBtn     = $('#pwbGo');
  var errorBox  = $('#pwbError');
  var statusEl  = $('#pwbStatus');
  var result    = $('#pwbResult');
  var verdict   = $('#pwbVerdict');
  var vIco      = $('#pwbVerdictIco');
  var vTitle    = $('#pwbVerdictTitle');
  var vText     = $('#pwbVerdictText');
  var tipsEl    = $('#pwbTips');
  var sentEl    = $('#pwbSent');
  var keptEl    = $('#pwbKept');
  var wireEl    = $('#pwbWire');
  var sLabel    = $('#pwbStrengthLabel');
  var sFill     = $('#pwbStrengthFill');
  var sBits     = $('#pwbStrengthBits');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!form || !input) return;

  var API = 'https://api.pwnedpasswords.com/range/';
  var seq = 0;

  var ICO_BAD = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';
  var ICO_OK  = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>';

  /* ---------- Helpers ---------- */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }

  function showError(msg) { errorBox.textContent = msg; errorBox.classList.add('show'); }
  function clearError() { errorBox.classList.remove('show'); errorBox.textContent = ''; }

  function showToast(msg) {
    if (!toast) return;
    toastText.textContent = msg;
    toast.classList.add('show');
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(function () { toast.classList.remove('show'); }, 1800);
  }

  function sha1Hex(text) {
    var bytes = new TextEncoder().encode(text);
    return window.crypto.subtle.digest('SHA-1', bytes).then(function (buf) {
      var a = new Uint8Array(buf), out = '';
      for (var i = 0; i < a.length; i++) out += (a[i] < 16 ? '0' : '') + a[i].toString(16);
      return out.toUpperCase();
    });
  }

  /* ---------- Strength estimate (local, rough) ---------- */

  // A short list of the most common base words. HIBP is the real test;
  // this only stops the meter calling "Password2024!" strong.
  var COMMON = ('password passw0rd qwerty qwertyuiop azerty asdf asdfgh asdfghjkl zxcvbn letmein welcome ' +
    'admin administrator login master monkey dragon football baseball soccer iloveyou princess sunshine ' +
    'shadow superman batman trustno1 abc abcd abcdef 111111 123123 654321 666666 696969 121212 000000 ' +
    'secret freedom whatever hello charlie michael jordan pokemon starwars computer internet samsung ' +
    'google facebook myanmar changeme default summer winter spring autumn love lovely flower').split(' ');
  var SEQS = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

  function estimateBits(pw) {
    if (!pw) return 0;
    var pool = 0;
    if (/[a-z]/.test(pw)) pool += 26;
    if (/[A-Z]/.test(pw)) pool += 26;
    if (/[0-9]/.test(pw)) pool += 10;
    if (/[^A-Za-z0-9]/.test(pw)) pool += 33;
    if (/[^\x00-\x7f]/.test(pw)) pool += 60;
    var len = Array.from(pw).length;
    var bits = len * Math.log2(Math.max(pool, 2));

    var low = pw.toLowerCase();
    var core = low.replace(/[0-9!@#$%^&*._\-?]+$/, '').replace(/^[0-9!@#$%^&*._\-?]+/, '')
                  .replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4|@/g, 'a').replace(/5|\$/g, 's');
    if (COMMON.indexOf(low) !== -1) return Math.min(bits, 8);
    if (COMMON.indexOf(core) !== -1) bits = Math.min(bits, 18 + (len - core.length) * 3.3);

    // Runs of the same character, and keyboard or alphabet sequences.
    bits -= (pw.match(/(.)\1{2,}/g) || []).join('').length * 3;
    for (var i = 0; i < SEQS.length; i++) {
      for (var n = Math.min(low.length, 10); n >= 4; n--) {
        var hit = false;
        for (var j = 0; j + n <= SEQS[i].length; j++) {
          var piece = SEQS[i].substr(j, n);
          if (low.indexOf(piece) !== -1 || low.indexOf(piece.split('').reverse().join('')) !== -1) { hit = true; break; }
        }
        if (hit) { bits -= n * 3; break; }
      }
    }
    if (/(19|20)\d\d/.test(pw)) bits -= 6;
    if (/^\d+$/.test(pw)) bits = Math.min(bits, len * 3.32);
    return Math.max(0, Math.round(bits));
  }

  function renderStrength() {
    var pw = input.value;
    if (!pw) {
      sLabel.textContent = '—';
      sFill.style.width = '0';
      sBits.textContent = '';
      sLabel.style.removeProperty('--sc');
      sFill.style.removeProperty('--sc');
      return;
    }
    var b = estimateBits(pw);
    var band = b < 28 ? ['Very weak', 'var(--sec-bad)']
             : b < 40 ? ['Weak', 'var(--sec-bad)']
             : b < 60 ? ['Fair', 'var(--sec-warn)']
             : b < 80 ? ['Strong', 'var(--sec-ok)']
             :          ['Very strong', 'var(--sec-ok)'];
    sLabel.textContent = band[0];
    sLabel.style.setProperty('--sc', band[1]);
    sFill.style.setProperty('--sc', band[1]);
    sFill.style.width = Math.min(100, Math.max(6, b / 1.0)) + '%';
    sBits.textContent = '~' + b + ' bits, estimated';
  }

  /* ---------- k-anonymity visual ---------- */

  function resetWire() {
    sentEl.innerHTML = '<span class="k-sent">?????</span>';
    keptEl.innerHTML = '<span class="k-dim">your password</span> &rarr; <span class="k-dim">the other 35 hash characters</span>';
    wireEl.innerHTML = 'Nothing has been sent yet. Press <strong>Check</strong> to look the password up.';
  }

  function showWire(hash) {
    var p = hash.slice(0, 5), s = hash.slice(5);
    sentEl.innerHTML = '<span class="k-sent">' + p + '</span><span class="k-dim">' + s + '</span>';
    keptEl.innerHTML = '<span class="k-dim">password</span> &rarr; <span class="k-dim">' + p + '</span><span class="k-kept">' + s + '</span>';
    wireEl.innerHTML = 'Sending <code class="mono">GET /range/' + p + '</code>…';
  }

  /* ---------- Check ---------- */

  function setBusy(on) {
    goBtn.classList.toggle('is-busy', on);
    statusEl.hidden = !on;
  }

  function check() {
    var pw = input.value;
    clearError();
    if (!pw) { showError('Type a password first.'); input.focus(); return; }
    if (!window.crypto || !window.crypto.subtle || !window.TextEncoder) {
      showError('This browser cannot hash locally (Web Crypto is missing or the page is not on HTTPS), so nothing was sent.');
      return;
    }

    var mine = ++seq;
    result.hidden = true;
    setBusy(true);

    sha1Hex(pw).then(function (hash) {
      if (mine !== seq) return null;
      pw = null;
      showWire(hash);
      var prefix = hash.slice(0, 5), suffix = hash.slice(5);
      return fetch(API + prefix, {
        headers: { 'Add-Padding': 'true' },
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        credentials: 'omit'
      }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (body) {
        if (mine !== seq) return;
        var lines = body.split(/\r?\n/), real = 0, pad = 0, count = 0;
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i];
          var c = line.indexOf(':');
          if (c !== 35) continue;
          var n = parseInt(line.slice(36), 10) || 0;
          if (n > 0) real++; else pad++;
          if (n > 0 && line.slice(0, 35) === suffix) count = n;
        }
        setBusy(false);
        render(count);
        wireEl.innerHTML = 'Sent <code class="mono">GET /range/' + prefix + '</code> with padding on. HIBP answered with <strong>' +
          fmt(real + pad) + '</strong> suffixes (' + fmt(real) + ' real, ' + fmt(pad) + ' padding) and could not tell which one, if any, was yours. ' +
          (count ? 'Yours was among them.' : 'Yours was not among them.');
      });
    }).catch(function (err) {
      if (mine !== seq) return;
      setBusy(false);
      showError('Could not reach Have I Been Pwned (' + (err && err.message ? err.message : 'network error') +
        '). Check your connection or an ad/script blocker, then try again. Only the 5-character prefix would have been sent.');
    });
  }

  function render(count) {
    var tips, strong = estimateBits(input.value) >= 60;
    if (count > 0) {
      verdict.className = 'sec-verdict bad';
      vIco.innerHTML = ICO_BAD;
      vTitle.textContent = 'Found in breaches ' + fmt(count) + ' time' + (count === 1 ? '' : 's');
      vText.innerHTML = 'This password is in leaked password lists that attackers try first. <strong>Do not use it anywhere</strong>, and change it on every account where you have.';
      tips = [
        '<strong>Change it now</strong> on every site that uses it — email first, since it can reset the rest.',
        '<strong>Use a unique random password</strong> per site. The <a href="/tools/password-generator/">password generator</a> makes one in a click.',
        '<strong>Turn on two-factor authentication</strong> so a leaked password alone is not enough.'
      ];
      if (strong) tips.unshift('The meter calls it strong, but <strong>strength stops mattering once a password is public</strong> — attackers try known passwords before guessing.');
    } else {
      verdict.className = 'sec-verdict ok';
      vIco.innerHTML = ICO_OK;
      vTitle.textContent = 'Not found in any known breach';
      vText.innerHTML = 'Have I Been Pwned has not seen this password in its breach corpus. That is good, but it is <strong>not proof of strength</strong> — check the meter above.';
      tips = [
        'A password can be absent from breach lists and still be easy to guess. <strong>Length and randomness</strong> matter most.',
        '<strong>Never reuse it.</strong> If one site leaks it later, every account that shares it is exposed.'
      ];
    }
    // Rewrite the generator link to the site's base path, in case the site lives under one.
    var genLink = document.querySelector('.fb-foot a[href*="password-generator"]');
    var genHref = genLink ? genLink.getAttribute('href') : '/tools/password-generator/';
    tipsEl.innerHTML = tips.map(function (t) { return '<li>' + t.replace('/tools/password-generator/', esc(genHref)) + '</li>'; }).join('');
    result.hidden = false;
  }

  /* ---------- Wiring ---------- */

  function stale() {
    seq++;
    setBusy(false);
    result.hidden = true;
    resetWire();
  }

  function wipe() {
    input.value = '';
    input.type = 'password';
    eye.setAttribute('aria-pressed', 'false');
    eye.setAttribute('aria-label', 'Show password');
    clearError();
    stale();
    renderStrength();
  }

  form.addEventListener('submit', function (e) { e.preventDefault(); check(); });

  input.addEventListener('input', function () {
    clearError();
    renderStrength();
    if (!result.hidden || seq) stale();
  });

  eye.addEventListener('click', function () {
    var show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    eye.setAttribute('aria-pressed', show ? 'true' : 'false');
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    input.focus();
  });

  clearBtn.addEventListener('click', function () {
    wipe();
    input.focus();
    showToast('Cleared');
  });

  // Never keep the password around: empty the box when the page is left,
  // and again if the browser restores it from the back/forward cache.
  window.addEventListener('pagehide', wipe);
  window.addEventListener('pageshow', function (e) { if (e.persisted) wipe(); });

  wipe();
})();
