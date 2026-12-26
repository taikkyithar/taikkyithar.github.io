/* =============================================================
   JWT Decoder — decode, explain and verify JSON Web Tokens

   Everything runs locally:
     • base64url → UTF-8 → JSON for the header and payload
     • signature checks through the Web Crypto API
       (HMAC, RSASSA-PKCS1-v1_5, RSA-PSS, ECDSA, Ed25519)
     • keys accepted as a secret, PEM (SPKI, PKCS#1, X.509
       certificate), JWK or JWKS — PEM parsing uses a tiny DER
       walker below, no libraries.

   No request is made with the token or key, and both boxes are
   emptied on pagehide. All token content is attacker-controlled,
   so every value is escaped before it reaches innerHTML.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var input     = $('#jwtInput');
  var encEl     = $('#jwtEnc');
  var sampleBtn = $('#jwtSample');
  var clearBtn  = $('#jwtClear');
  var errorBox  = $('#jwtError');
  var out       = $('#jwtOut');
  var pillsEl   = $('#jwtPills');
  var flagsEl   = $('#jwtFlags');
  var headerEl  = $('#jwtHeader');
  var payloadEl = $('#jwtPayload');
  var payloadLb = $('#jwtPayloadLabel');
  var claimsBlk = $('#jwtClaimsBlock');
  var claimsEl  = $('#jwtClaims');
  var verifyBlk = $('#jwtVerifyBlock');
  var verifyUi  = $('#jwtVerifyUi');
  var algNote   = $('#jwtAlgNote');
  var keyEl     = $('#jwtKey');
  var keyLabel  = $('#jwtKeyLabel');
  var keyHint   = $('#jwtKeyHint');
  var b64Wrap   = $('#jwtB64Wrap');
  var b64Box    = $('#jwtB64');
  var verifyBtn = $('#jwtVerify');
  var verifyOut = $('#jwtVerifyOut');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!input) return;

  var SAMPLE_SECRET = 'sample-secret-for-the-jwt-decoder-demo';
  var current = null;     // parsed token
  var vseq = 0;

  /* ---------- Helpers ---------- */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function showError(msg) { errorBox.textContent = msg; errorBox.classList.add('show'); }
  function clearError() { errorBox.classList.remove('show'); errorBox.textContent = ''; }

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
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy rejected')); }
      catch (e) { reject(e); } finally { document.body.removeChild(ta); }
    });
  }

  var B64URL_RE = /^[A-Za-z0-9_-]*={0,2}$/;

  function b64urlToBytes(s) {
    if (!B64URL_RE.test(s)) throw new Error('not base64url');
    s = s.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
    if (s.length % 4 === 1) throw new Error('bad base64url length');
    while (s.length % 4) s += '=';
    var bin = atob(s), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }
  function b64ToBytes(s) {
    return b64urlToBytes(s.replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_'));
  }
  function bytesToB64url(a) {
    var bin = '';
    for (var i = 0; i < a.length; i++) bin += String.fromCharCode(a[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function utf8(a) { return new TextDecoder('utf-8', { fatal: true }).decode(a); }
  function enc(s) { return new TextEncoder().encode(s); }

  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

  /* ---------- JSON syntax colouring (escaped) ---------- */

  var TOKEN_RE = /("(?:\\u[0-9a-fA-F]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

  function highlight(value) {
    var json = JSON.stringify(value, null, 2);
    var html = '', last = 0, m;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(json))) {
      html += esc(json.slice(last, m.index));
      var cls = m[1] ? (m[2] ? 'j-k' : 'j-s') : m[3] ? 'j-b' : m[0] === 'null' ? 'j-z' : 'j-n';
      if (m[1] && m[2]) html += '<span class="j-k">' + esc(m[1]) + '</span>' + esc(m[2]);
      else html += '<span class="' + cls + '">' + esc(m[0]) + '</span>';
      last = TOKEN_RE.lastIndex;
    }
    return html + esc(json.slice(last));
  }

  /* ---------- Time formatting ---------- */

  function rel(seconds) {
    var s = Math.abs(seconds), v, u;
    if (s < 60) { v = Math.round(s); u = 'second'; }
    else if (s < 3600) { v = Math.round(s / 60); u = 'minute'; }
    else if (s < 129600) { v = Math.round(s / 3600); u = 'hour'; }
    else if (s < 63072000) { v = Math.round(s / 86400); u = 'day'; }
    else { v = Math.round(s / 31557600); u = 'year'; }
    return v + ' ' + u + (v === 1 ? '' : 's');
  }
  function ago(sec) { return sec >= 0 ? rel(sec) + ' ago' : 'in ' + rel(sec); }

  function fmtUtc(d) { return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'); }
  function fmtLocal(d) {
    try {
      return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
    } catch (e) { return d.toString(); }
  }

  var TIME_CLAIMS = { exp: 1, nbf: 1, iat: 1, auth_time: 1, updated_at: 1 };

  /* ---------- Claim dictionary ---------- */

  var CLAIMS = {
    iss: 'Issuer — who created and signed the token (usually the identity provider URL).',
    sub: 'Subject — the user or client the token is about. Unique within the issuer.',
    aud: 'Audience — the API or app the token is meant for. A server must reject tokens for other audiences.',
    exp: 'Expiration time — the token must not be accepted after this moment.',
    nbf: 'Not before — the token must not be accepted before this moment.',
    iat: 'Issued at — when the token was created.',
    jti: 'JWT ID — a unique ID, used to stop the same token being replayed.',
    scope: 'Scopes (OAuth 2.0) — the permissions granted, separated by spaces.',
    scp: 'Scopes — the permissions granted (Microsoft and Okta style).',
    azp: 'Authorized party — the client ID the token was issued to.',
    client_id: 'Client ID — the OAuth client the token was issued to.',
    nonce: 'Nonce — a value from the login request, used to stop ID-token replay.',
    auth_time: 'Authentication time — when the user actually signed in.',
    acr: 'Authentication context class — how strongly the user authenticated.',
    amr: 'Authentication methods — how the user signed in, e.g. pwd, mfa, otp, hwk.',
    sid: 'Session ID — the login session this token belongs to.',
    at_hash: 'Access-token hash — binds an ID token to the access token issued with it.',
    c_hash: 'Code hash — binds an ID token to the authorization code.',
    cnf: 'Confirmation — the key the token is bound to (proof-of-possession, DPoP or mTLS).',
    act: 'Actor — the party acting on behalf of the subject (token exchange).',
    name: 'Full name of the user.',
    given_name: 'First name of the user.',
    family_name: 'Last name of the user.',
    preferred_username: 'The username the user prefers to be shown.',
    email: 'Email address of the user.',
    email_verified: 'Whether the identity provider has verified the email address.',
    phone_number: 'Phone number of the user.',
    picture: 'URL of the user’s profile picture.',
    locale: 'The user’s language and region.',
    zoneinfo: 'The user’s time zone.',
    updated_at: 'When the user’s profile was last updated.',
    roles: 'Roles assigned to the user — commonly used for authorization.',
    groups: 'Groups the user belongs to.',
    permissions: 'Permissions granted (Auth0 RBAC style).',
    tid: 'Tenant ID (Microsoft Entra ID).',
    oid: 'Object ID of the user in Microsoft Entra ID.',
    upn: 'User principal name (Microsoft).',
    appid: 'Application ID of the client (Microsoft v1 tokens).',
    ver: 'Token format version.',
    typ: 'Token type.',
    idp: 'Identity provider that authenticated the user.',
    org_id: 'Organisation ID.',
    'cognito:username': 'Username in an Amazon Cognito user pool.',
    'cognito:groups': 'Amazon Cognito groups the user belongs to.',
    token_use: 'Amazon Cognito token kind: id or access.'
  };
  var HEADER_INFO = {
    alg: 'Signing algorithm.', typ: 'Media type of the token, usually JWT.', kid: 'Key ID — which key signed it.',
    cty: 'Content type of the payload (JWT for nested tokens).', jku: 'URL of a JWK Set holding the key.',
    jwk: 'Public key embedded in the token itself.', x5u: 'URL of an X.509 certificate chain.',
    x5c: 'X.509 certificate chain embedded in the token.', x5t: 'SHA-1 thumbprint of the signing certificate.',
    'x5t#S256': 'SHA-256 thumbprint of the signing certificate.', crit: 'Header parameters the receiver must understand.',
    enc: 'Content-encryption algorithm (JWE).', zip: 'Compression applied before encryption (JWE).'
  };

  /* ---------- Parsing ---------- */

  function parse(raw) {
    var t = String(raw || '').trim().replace(/^bearer\s+/i, '').replace(/^["']|["']$/g, '').replace(/\s+/g, '');
    if (!t) return null;
    var parts = t.split('.');
    var tok = { raw: t, parts: parts, jwe: false, header: null, payload: null, payloadText: null, errors: [] };

    if (parts.length === 5) tok.jwe = true;
    else if (parts.length !== 3) {
      throw new Error('A JWT has 3 parts separated by dots (5 for an encrypted JWE). This has ' + parts.length + '.');
    }

    try { tok.header = JSON.parse(utf8(b64urlToBytes(parts[0]))); }
    catch (e) { throw new Error('The header (first part) is not valid base64url-encoded JSON, so this is not a JWT.'); }
    if (!isObj(tok.header)) throw new Error('The header decodes, but it is not a JSON object.');

    if (tok.jwe) return tok;

    var pBytes;
    try { pBytes = b64urlToBytes(parts[1]); }
    catch (e) { throw new Error('The payload (second part) is not valid base64url.'); }
    try { tok.payloadText = utf8(pBytes); }
    catch (e) { tok.payloadText = null; tok.errors.push('The payload is not UTF-8 text.'); }
    if (tok.payloadText !== null) {
      try { tok.payload = JSON.parse(tok.payloadText); }
      catch (e) { tok.errors.push('The payload is not JSON — shown as plain text.'); }
    }
    try { tok.sig = b64urlToBytes(parts[2]); }
    catch (e) { tok.sig = null; tok.errors.push('The signature (third part) is not valid base64url.'); }
    return tok;
  }

  /* ---------- Checks ---------- */

  var SIG_LEN = { HS256: 32, HS384: 48, HS512: 64, ES256: 64, ES384: 96, ES512: 132, EdDSA: 64, Ed25519: 64 };

  function analyse(tok) {
    var flags = [], h = tok.header, p = isObj(tok.payload) ? tok.payload : null;
    var now = Date.now() / 1000;
    var alg = typeof h.alg === 'string' ? h.alg : '';

    if (tok.jwe) {
      flags.push(['info', 'Encrypted token (JWE)', 'The payload is encrypted with ' + esc(h.enc || 'an unknown algorithm') +
        ' and can only be read by the holder of the recipient key. This tool shows the header but does not decrypt.']);
      return flags;
    }

    if (!alg) flags.push(['bad', 'No alg in the header', 'A JWS must name its algorithm. Libraries handle this inconsistently.']);
    else if (alg.toLowerCase() === 'none') flags.push(['bad', 'alg: none — unsigned token', 'Anyone can create or change this token. A server must never accept it as proof of anything.' +
      (tok.sig && tok.sig.length ? ' It also carries a signature, which is unusual for alg none.' : '')]);

    if (tok.sig && SIG_LEN[alg] && tok.sig.length !== SIG_LEN[alg]) {
      flags.push(['warn', 'Unexpected signature length', alg + ' signatures are ' + SIG_LEN[alg] + ' bytes; this one is ' + tok.sig.length + '. The token may be truncated or the alg header may be wrong.']);
    }
    if (tok.sig && /^(RS|PS)/.test(alg) && tok.sig.length && tok.sig.length < 256) {
      flags.push(['warn', 'Short RSA key', 'The signature is ' + tok.sig.length + ' bytes, so the key is about ' + tok.sig.length * 8 + ' bits. Use at least 2048-bit RSA.']);
    }

    if (h.jku) flags.push(['warn', 'jku header (key URL)', 'The token tells the server where to fetch its key: <code>' + esc(h.jku) + '</code>. Servers must only fetch keys from an allow-listed URL.']);
    if (h.x5u) flags.push(['warn', 'x5u header (certificate URL)', 'Points to a certificate at <code>' + esc(h.x5u) + '</code>. Only trust it if the URL is allow-listed.']);
    if (h.jwk) flags.push(['warn', 'Embedded jwk header', 'The token carries its own public key. Verifying with a key the token supplies proves nothing unless that key is pinned.']);
    if (typeof h.kid === 'string' && /\.\.|[\/\\'";|`$]|\s/.test(h.kid)) {
      flags.push(['warn', 'Suspicious kid', 'The key ID <code>' + esc(h.kid) + '</code> contains characters used in path-traversal or injection attacks.']);
    }
    if (h.crit) flags.push(['info', 'crit header', 'The receiver must understand these header parameters or reject the token: ' + esc(JSON.stringify(h.crit)) + '.']);

    tok.errors.forEach(function (e) { flags.push(['warn', 'Payload', esc(e)]); });

    if (p) {
      var exp = p.exp, nbf = p.nbf, iat = p.iat;
      ['exp', 'nbf', 'iat'].forEach(function (k) {
        if (p[k] !== undefined && typeof p[k] !== 'number') flags.push(['warn', k + ' is not a number', 'Time claims must be NumericDate values (seconds since 1970). Many libraries will reject or ignore it.']);
        else if (typeof p[k] === 'number' && p[k] > 1e11) flags.push(['warn', k + ' looks like milliseconds', 'JWT times are in seconds. ' + p[k] + ' is in the year ' + new Date(p[k]).getUTCFullYear() + ' if read as milliseconds.']);
      });
      if (typeof exp === 'number' && exp < 1e11) {
        if (now >= exp) flags.push(['bad', 'Expired ' + ago(now - exp), 'exp was ' + fmtUtc(new Date(exp * 1000)) + '. A server should reject it (most allow a minute or two of clock skew).']);
        else flags.push(['ok', 'Not expired — valid for ' + rel(exp - now), 'Expires ' + fmtUtc(new Date(exp * 1000)) + ' (' + esc(fmtLocal(new Date(exp * 1000))) + ' your time).']);
      } else if (exp === undefined) {
        flags.push(['warn', 'No expiry (exp)', 'This token never expires. If it leaks, it works until the signing key is rotated.']);
      }
      if (typeof nbf === 'number' && nbf < 1e11 && nbf > now) flags.push(['warn', 'Not valid yet', 'nbf is ' + fmtUtc(new Date(nbf * 1000)) + ', ' + ago(now - nbf) + '.']);
      if (typeof iat === 'number' && iat < 1e11 && iat > now + 60) flags.push(['warn', 'Issued in the future', 'iat is ' + ago(now - iat) + '. The issuer’s clock or yours is wrong.']);
      if (typeof iat === 'number' && typeof exp === 'number' && exp - iat > 30 * 86400 && exp < 1e11) {
        flags.push(['info', 'Long lifetime: ' + rel(exp - iat), 'Access tokens usually last minutes to hours. Long-lived tokens raise the damage of a leak.']);
      }
      var sensitive = Object.keys(p).filter(function (k) { return /pass(word|wd)?$|secret|ssn|credit|card.?(no|num)|cvv|private.?key|api.?key/i.test(k); });
      if (sensitive.length) flags.push(['warn', 'Sensitive-looking claims', 'The payload is readable by anyone holding the token, and it contains: ' + sensitive.map(function (k) { return '<code>' + esc(k) + '</code>'; }).join(', ') + '.']);
    }

    return flags;
  }

  /* ---------- Render ---------- */

  function renderEncoded(tok) {
    var cls = tok.jwe ? ['jwt-h', 'jwt-e', 'jwt-p', 'jwt-e', 'jwt-s'] : ['jwt-h', 'jwt-p', 'jwt-s'];
    encEl.innerHTML = tok.parts.map(function (p, i) {
      return '<span class="' + cls[i] + '">' + esc(p) + '</span>';
    }).join('<span class="jwt-dot">.</span>');
    encEl.hidden = false;
  }

  function claimValue(k, v) {
    if (TIME_CLAIMS[k] && typeof v === 'number' && v < 1e11) {
      var d = new Date(v * 1000), now = Date.now() / 1000;
      var relTxt = k === 'exp' ? (v <= now ? 'expired ' + ago(now - v) : 'expires in ' + rel(v - now))
                 : k === 'nbf' ? (v > now ? 'valid ' + ago(now - v) : 'valid since ' + ago(now - v))
                 : ago(now - v);
      return '<span class="mono">' + esc(v) + '</span><small>' + esc(fmtUtc(d)) + ' · ' + esc(relTxt) + '</small><small>' + esc(fmtLocal(d)) + '</small>';
    }
    if (k === 'scope' && typeof v === 'string') {
      return '<span class="sec-chips">' + v.split(/\s+/).filter(Boolean).map(function (s) { return '<span class="sec-chip">' + esc(s) + '</span>'; }).join('') + '</span>';
    }
    var s = typeof v === 'string' ? v : JSON.stringify(v);
    if (s.length > 300) s = s.slice(0, 300) + '…';
    return '<span class="mono">' + esc(s) + '</span>';
  }

  function render(tok) {
    current = tok;
    renderEncoded(tok);

    var h = tok.header, alg = typeof h.alg === 'string' ? h.alg : '';
    var pills = [];
    pills.push('<span class="sec-pill ' + (tok.jwe ? 'info' : (!alg || alg.toLowerCase() === 'none') ? 'bad' : 'info') + '">' + esc(tok.jwe ? 'JWE · ' + (h.alg || '?') : (alg || 'no alg')) + '</span>');
    if (h.typ) pills.push('<span class="sec-pill">' + esc(h.typ) + '</span>');
    pillsEl.innerHTML = pills.join(' ');

    var flags = analyse(tok);
    flagsEl.innerHTML = flags.map(function (f) {
      var word = { bad: 'Risk', warn: 'Warn', info: 'Note', ok: 'OK' }[f[0]];
      return '<li class="sec-flag ' + f[0] + '"><span class="sec-pill ' + f[0] + '">' + word + '</span><div><strong>' + esc(f[1]) + '</strong><br><span>' + f[2] + '</span></div></li>';
    }).join('') || '<li class="sec-flag ok"><span class="sec-pill ok">OK</span><div><strong>Nothing unusual in the header or claims</strong></div></li>';

    headerEl.innerHTML = highlight(h);

    if (tok.jwe) {
      payloadLb.textContent = 'Encrypted parts';
      var names = ['Protected header', 'Encrypted key', 'Initialisation vector', 'Ciphertext', 'Authentication tag'];
      payloadEl.innerHTML = tok.parts.map(function (p, i) {
        var n = 0;
        try { n = b64urlToBytes(p).length; } catch (e) { n = -1; }
        return '<span class="j-k">' + esc(names[i]) + '</span>: ' + (n < 0 ? '<span class="j-z">invalid base64url</span>' : '<span class="j-n">' + n + '</span> bytes');
      }).join('\n') + '\n\n<span class="j-z">The payload is encrypted. Decrypting needs the recipient’s private key or shared secret.</span>';
      claimsBlk.hidden = true;
      verifyBlk.hidden = true;
      out.hidden = false;
      return;
    }

    payloadLb.textContent = 'Payload';
    if (tok.payload !== null) payloadEl.innerHTML = highlight(tok.payload);
    else payloadEl.textContent = tok.payloadText !== null ? tok.payloadText : '(binary payload)';

    // Claims table: header parameters first, then payload claims.
    var rows = [];
    Object.keys(h).forEach(function (k) {
      rows.push('<tr><td><code>' + esc(k) + '</code><small>header</small></td><td data-l="Value">' + claimValue(k, h[k]) + '</td><td data-l="Meaning">' + esc(HEADER_INFO[k] || 'Custom header parameter.') + '</td></tr>');
    });
    if (isObj(tok.payload)) {
      Object.keys(tok.payload).forEach(function (k) {
        var info = CLAIMS[k] || (/^https?:\/\//.test(k) ? 'Namespaced custom claim.' : 'Custom (private) claim — its meaning is defined by the issuer.');
        rows.push('<tr><td><code>' + esc(k) + '</code></td><td data-l="Value">' + claimValue(k, tok.payload[k]) + '</td><td data-l="Meaning">' + esc(info) + '</td></tr>');
      });
    }
    claimsEl.innerHTML = rows.join('');
    claimsBlk.hidden = false;

    setupVerify(tok);
    out.hidden = false;
  }

  /* ---------- Signature verification ---------- */

  function algSpec(alg) {
    var m = /^(HS|RS|PS|ES)(256|384|512)$/.exec(alg);
    if (m) {
      var hash = 'SHA-' + m[2];
      if (m[1] === 'HS') return { kind: 'hmac', imp: { name: 'HMAC', hash: hash }, ver: { name: 'HMAC' }, hlen: +m[2] / 8 };
      if (m[1] === 'RS') return { kind: 'rsa', kty: 'RSA', imp: { name: 'RSASSA-PKCS1-v1_5', hash: hash }, ver: { name: 'RSASSA-PKCS1-v1_5' } };
      if (m[1] === 'PS') return { kind: 'rsa', kty: 'RSA', imp: { name: 'RSA-PSS', hash: hash }, ver: { name: 'RSA-PSS', saltLength: +m[2] / 8 } };
      var curve = { 256: 'P-256', 384: 'P-384', 512: 'P-521' }[m[2]];
      return { kind: 'ec', kty: 'EC', imp: { name: 'ECDSA', namedCurve: curve }, ver: { name: 'ECDSA', hash: hash } };
    }
    if (alg === 'EdDSA' || alg === 'Ed25519') return { kind: 'ed', kty: 'OKP', imp: { name: 'Ed25519' }, ver: { name: 'Ed25519' } };
    return null;
  }

  function setupVerify(tok) {
    var alg = typeof tok.header.alg === 'string' ? tok.header.alg : '';
    var spec = algSpec(alg);
    verifyBlk.hidden = false;
    verifyOut.innerHTML = '';
    vseq++;

    if (!alg || alg.toLowerCase() === 'none') {
      verifyUi.hidden = true;
      algNote.textContent = '';
      verifyOut.innerHTML = result('bad', 'Nothing to verify', 'This token is unsigned (alg: none). It cannot prove who made it.');
      return;
    }
    if (!spec) {
      verifyUi.hidden = true;
      algNote.textContent = alg;
      verifyOut.innerHTML = result('warn', 'Algorithm not supported here', esc(alg) + ' cannot be checked with the browser’s Web Crypto API' + (alg === 'ES256K' ? ' (it has no secp256k1 curve)' : '') + '.');
      return;
    }
    verifyUi.hidden = false;
    algNote.textContent = alg;
    var hmac = spec.kind === 'hmac';
    keyLabel.textContent = hmac ? 'Secret' : 'Public key';
    b64Wrap.hidden = !hmac;
    keyEl.placeholder = hmac ? 'The shared secret used to sign the token'
      : '-----BEGIN PUBLIC KEY-----\n…\n-----END PUBLIC KEY-----\n\nor a certificate, a JWK, or a JWKS ({"keys":[…]})';
    keyHint.innerHTML = hmac
      ? 'HMAC tokens are checked with the same secret that signed them. Keep real secrets out of any website — use a test secret where you can.'
      : 'Paste the issuer’s <strong>public</strong> key: PEM (<code>BEGIN PUBLIC KEY</code>, <code>BEGIN RSA PUBLIC KEY</code> or <code>BEGIN CERTIFICATE</code>), a JWK, or the whole JWKS from the issuer’s <code>jwks_uri</code>' +
        (tok.header.kid ? ' — the key with kid <code>' + esc(tok.header.kid) + '</code> is picked automatically' : '') + '.';
    if (keyEl.value.trim()) verify();
  }

  function result(cls, title, text) {
    var ico = cls === 'ok'
      ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>'
      : '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';
    return '<div class="sec-verdict ' + cls + '"><span class="sec-verdict-ico">' + ico + '</span><div class="sec-verdict-body">' +
      '<p class="sec-verdict-title">' + esc(title) + '</p><p class="sec-verdict-text">' + text + '</p></div></div>';
  }

  /* --- Minimal DER helpers (for PKCS#1 and certificates) --- */

  function derNode(b, pos) {
    var tag = b[pos], len = b[pos + 1], off = pos + 2;
    if (len === undefined) throw new Error('truncated DER');
    if (len & 0x80) {
      var n = len & 0x7f; len = 0;
      if (n > 4) throw new Error('DER length too long');
      for (var i = 0; i < n; i++) len = len * 256 + b[off++];
    }
    if (off + len > b.length) throw new Error('truncated DER');
    return { tag: tag, start: pos, val: off, end: off + len };
  }
  function derChildren(b, node) {
    var kids = [], p = node.val;
    while (p < node.end) { var c = derNode(b, p); kids.push(c); p = c.end; }
    return kids;
  }
  function derLen(n) {
    if (n < 128) return [n];
    var a = [];
    while (n) { a.unshift(n & 0xff); n = Math.floor(n / 256); }
    return [0x80 | a.length].concat(a);
  }
  function concat(arrs) {
    var len = 0, i; for (i = 0; i < arrs.length; i++) len += arrs[i].length;
    var o = new Uint8Array(len), p = 0;
    for (i = 0; i < arrs.length; i++) { o.set(arrs[i], p); p += arrs[i].length; }
    return o;
  }
  // RSAPublicKey (PKCS#1) → SubjectPublicKeyInfo
  function pkcs1ToSpki(pk1) {
    var algId = new Uint8Array([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
    var bit = concat([new Uint8Array([0x03].concat(derLen(pk1.length + 1)).concat([0])), pk1]);
    return concat([new Uint8Array([0x30].concat(derLen(algId.length + bit.length))), algId, bit]);
  }
  // X.509 Certificate → its SubjectPublicKeyInfo
  function certToSpki(der) {
    var cert = derNode(der, 0);
    var tbs = derChildren(der, cert)[0];
    var f = derChildren(der, tbs);
    var spki = f[f[0].tag === 0xa0 ? 6 : 5];
    if (!spki || spki.tag !== 0x30) throw new Error('no public key in certificate');
    return der.slice(spki.start, spki.end);
  }

  // Returns { format: 'spki'|'jwk', data, note }
  function readPublicKey(text, spec, kid) {
    var t = text.trim();
    if (t.charAt(0) === '{' || t.charAt(0) === '[') {
      var j;
      try { j = JSON.parse(t); } catch (e) { throw new Error('That looks like JSON but does not parse.'); }
      var note = '';
      if (Array.isArray(j)) j = { keys: j };
      if (Array.isArray(j.keys)) {
        var cands = j.keys.filter(function (k) { return k && k.kty === spec.kty; });
        var pick = kid ? cands.filter(function (k) { return k.kid === kid; })[0] : null;
        if (!pick && cands.length === 1) pick = cands[0];
        if (!pick && cands.length) { pick = cands[0]; note = 'No key in the set matches the token’s kid, so the first ' + spec.kty + ' key was used. '; }
        if (!pick) throw new Error('The JWKS has no ' + spec.kty + ' key for ' + (current.header.alg) + '.');
        if (pick.kid) note += 'Used the key with kid "' + pick.kid + '". ';
        j = pick;
      }
      if (j.kty !== spec.kty) throw new Error('This is a ' + (j.kty || 'unknown') + ' key, but ' + current.header.alg + ' needs a ' + spec.kty + ' key.');
      var jwk = {};
      Object.keys(j).forEach(function (k) { jwk[k] = j[k]; });
      if (jwk.d) note += 'This JWK contains a PRIVATE key — only the public part was used. Never paste private keys into websites. ';
      ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'key_ops', 'use', 'alg'].forEach(function (k) { delete jwk[k]; });
      jwk.ext = true;
      return { format: 'jwk', data: jwk, note: note };
    }

    var m = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(t);
    if (m) {
      var label = m[1], der;
      if (/PRIVATE KEY/.test(label)) throw new Error('That is a PRIVATE key. Verification only needs the public key — and a private key should never be pasted into a website. If it was a real key, consider it exposed.');
      try { der = b64ToBytes(m[2].replace(/^[A-Za-z-]+:.*$/gm, '')); } catch (e) { throw new Error('The PEM block is not valid base64.'); }
      if (label === 'PUBLIC KEY') return { format: 'spki', data: der, note: '' };
      if (label === 'RSA PUBLIC KEY') return { format: 'spki', data: pkcs1ToSpki(der), note: '' };
      if (label === 'CERTIFICATE') {
        try { return { format: 'spki', data: certToSpki(der), note: 'Used the public key from the certificate. ' }; }
        catch (e) { throw new Error('Could not read the certificate: ' + e.message + '.'); }
      }
      throw new Error('Unsupported PEM type "' + label + '".');
    }
    // Bare base64 DER (e.g. an x5c entry or a PEM body without its lines)
    try {
      var raw = b64ToBytes(t);
      if (raw.length > 32) {
        try { return { format: 'spki', data: certToSpki(raw), note: 'Read as a base64 certificate. ' }; }
        catch (e) { return { format: 'spki', data: raw, note: 'Read as a base64 public key. ' }; }
      }
    } catch (e) { /* fall through */ }
    throw new Error('Paste a PEM public key, a certificate, a JWK or a JWKS.');
  }

  function verify() {
    if (!current || current.jwe) return;
    var tok = current, alg = tok.header.alg, spec = algSpec(alg);
    if (!spec) return;
    var mine = ++vseq;
    var keyText = keyEl.value;
    keyEl.classList.remove('is-bad');

    if (!keyText.trim()) { verifyOut.innerHTML = ''; return; }
    if (!window.crypto || !window.crypto.subtle) {
      verifyOut.innerHTML = result('warn', 'Web Crypto unavailable', 'This browser (or a non-HTTPS page) has no crypto.subtle, so signatures cannot be checked here.');
      return;
    }
    if (!tok.sig) { verifyOut.innerHTML = result('bad', 'Invalid signature encoding', 'The third part is not valid base64url.'); return; }

    var data = enc(tok.parts[0] + '.' + tok.parts[1]);
    var notes = '';
    var keyP;

    if (spec.kind === 'hmac') {
      var secret;
      var looksPem = /-----BEGIN [A-Z ]*PUBLIC KEY-----|-----BEGIN CERTIFICATE-----/.test(keyText);
      var trimmed = keyText.trim();
      if (/^\{/.test(trimmed)) {
        try {
          var oj = JSON.parse(trimmed);
          if (oj.kty === 'oct' && oj.k) { secret = b64urlToBytes(oj.k); notes += 'Used the "k" value of the oct JWK. '; }
        } catch (e) { /* treat as text */ }
      }
      if (!secret) {
        if (b64Box.checked) {
          try { secret = b64ToBytes(trimmed); }
          catch (e) { keyEl.classList.add('is-bad'); verifyOut.innerHTML = result('warn', 'Secret is not valid base64', 'Turn off “Secret is base64url-encoded” to use it as plain text.'); return; }
        } else {
          secret = enc(keyText);
        }
      }
      if (looksPem) notes += '<strong>This is an HMAC token but you pasted a public key.</strong> The key text was used as the HMAC secret — that is exactly the algorithm-confusion attack. If it verifies, the issuing server is vulnerable. ';
      else if (secret.length < spec.hlen) notes += 'The secret is ' + secret.length + ' bytes; RFC 7518 requires at least ' + spec.hlen + ' for ' + alg + '. Short secrets can be brute-forced from one token. ';
      if (!secret.length) { verifyOut.innerHTML = ''; return; }
      keyP = crypto.subtle.importKey('raw', secret, spec.imp, false, ['verify']);
    } else {
      var k;
      try { k = readPublicKey(keyText, spec, tok.header.kid); }
      catch (e) { keyEl.classList.add('is-bad'); verifyOut.innerHTML = result('warn', 'Could not read the key', esc(e.message)); return; }
      notes += esc(k.note);
      keyP = crypto.subtle.importKey(k.format, k.data, spec.imp, false, ['verify']);
    }

    keyP.then(function (key) {
      return crypto.subtle.verify(spec.ver, key, tok.sig, data);
    }).then(function (ok) {
      if (mine !== vseq) return;
      verifyOut.innerHTML = ok
        ? result('ok', 'Signature verified', 'The signature matches this key, so the token was signed with it and has not been changed. Your application still has to check exp, aud and iss. ' + notes)
        : result('bad', 'Invalid signature', 'The signature does not match this key. Either it is the wrong key or secret, or the token was altered after signing. ' + notes);
    }).catch(function (e) {
      if (mine !== vseq) return;
      var msg = e && e.name === 'NotSupportedError' ? 'This browser does not support ' + esc(spec.imp.name) + ' in Web Crypto.'
              : 'The browser rejected the key for ' + esc(alg) + (e && e.message ? ': ' + esc(e.message) : '') + '. Check that it is the right key type (for example a P-256 key for ES256).';
      keyEl.classList.add('is-bad');
      verifyOut.innerHTML = result('warn', 'Key could not be used', msg + ' ' + notes);
    });
  }

  /* ---------- Sample token ---------- */

  function makeSample() {
    var now = Math.floor(Date.now() / 1000);
    var header = { alg: 'HS256', typ: 'JWT' };
    var rnd = new Uint8Array(9); crypto.getRandomValues(rnd);
    var payload = {
      iss: 'https://auth.example.com/',
      sub: 'user_8c1f2a',
      aud: 'https://api.example.com',
      name: 'Sample User',
      email: 'user@example.com',
      scope: 'openid profile read:notes',
      roles: ['editor'],
      iat: now,
      nbf: now,
      exp: now + 7200,
      jti: bytesToB64url(rnd)
    };
    var si = bytesToB64url(enc(JSON.stringify(header))) + '.' + bytesToB64url(enc(JSON.stringify(payload)));
    return crypto.subtle.importKey('raw', enc(SAMPLE_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      .then(function (k) { return crypto.subtle.sign('HMAC', k, enc(si)); })
      .then(function (sig) { return si + '.' + bytesToB64url(new Uint8Array(sig)); });
  }

  /* ---------- Wiring ---------- */

  function decode() {
    clearError();
    var tok;
    try { tok = parse(input.value); }
    catch (e) {
      out.hidden = true; encEl.hidden = true; current = null;
      showError(e.message);
      return;
    }
    if (!tok) { out.hidden = true; encEl.hidden = true; current = null; return; }
    render(tok);
  }

  input.addEventListener('input', decode);

  var keyTimer;
  keyEl.addEventListener('input', function () {
    window.clearTimeout(keyTimer);
    keyTimer = window.setTimeout(verify, 300);
  });
  b64Box.addEventListener('change', verify);
  verifyBtn.addEventListener('click', verify);

  sampleBtn.addEventListener('click', function () {
    if (!window.crypto || !window.crypto.subtle) { showError('This browser cannot sign the sample (Web Crypto is unavailable).'); return; }
    makeSample().then(function (t) {
      input.value = t;
      b64Box.checked = false;
      keyEl.value = SAMPLE_SECRET;
      decode();
      showToast('Sample loaded');
    });
  });

  clearBtn.addEventListener('click', function () {
    wipe();
    input.focus();
  });

  out.addEventListener('click', function (e) {
    var b = e.target.closest('[data-copy]');
    if (!b || !current) return;
    var which = b.getAttribute('data-copy');
    var text = which === 'header' ? JSON.stringify(current.header, null, 2)
             : current.payload !== null ? JSON.stringify(current.payload, null, 2) : (current.payloadText || '');
    writeClipboard(text).then(function () {
      b.classList.add('copied');
      window.setTimeout(function () { b.classList.remove('copied'); }, 1400);
      showToast(which === 'header' ? 'Header copied' : 'Payload copied');
    }).catch(function () { showToast('Copy failed — select and copy manually'); });
  });

  function wipe() {
    vseq++;
    input.value = '';
    keyEl.value = '';
    b64Box.checked = false;
    keyEl.classList.remove('is-bad');
    current = null;
    out.hidden = true;
    encEl.hidden = true;
    verifyOut.innerHTML = '';
    clearError();
  }

  // Tokens and keys are not kept: clear them when the page is left or
  // restored from the back/forward cache.
  window.addEventListener('pagehide', wipe);
  window.addEventListener('pageshow', function (e) { if (e.persisted) wipe(); });

  if (input.value) decode();
})();
