/* =============================================================
   Email Header Analyzer — pure client-side

   Pipeline
   --------
     1. Split the pasted text into header fields (RFC 5322), unfolding
        continuation lines and stopping at the blank line before the body.
     2. Decode RFC 2047 encoded-words (=?charset?B|Q?…?=), joining the
        bytes of adjacent words so multi-byte characters split across
        words survive.
     3. Parse Received (delivery path), Authentication-Results /
        Received-SPF / DKIM-Signature / ARC-* (authentication) and the
        common spam-filter headers.
     4. Raise red flags.

   Nothing is sent anywhere. Every header value is attacker-controlled
   and is escaped before it goes near innerHTML.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var input     = $('#ehInput');
  var goBtn     = $('#ehGo');
  var sampleBtn = $('#ehSample');
  var clearBtn  = $('#ehClear');
  var errorBox  = $('#ehError');
  var out       = $('#ehOut');
  var flagsEl   = $('#ehFlags');
  var flagCount = $('#ehFlagCount');
  var summaryEl = $('#ehSummary');
  var authEl    = $('#ehAuth');
  var authBy    = $('#ehAuthBy');
  var arcEl     = $('#ehArc');
  var totalEl   = $('#ehTotal');
  var hopsEl    = $('#ehHops');
  var spamBlock = $('#ehSpamBlock');
  var spamEl    = $('#ehSpam');
  var allEl     = $('#ehAll');
  var filterEl  = $('#ehFilter');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!input) return;

  /* ---------- Helpers ---------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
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

  function dur(sec) {
    if (sec == null || isNaN(sec)) return '—';
    var s = Math.round(Math.abs(sec)), neg = sec < 0 ? '−' : '';
    if (s < 60) return neg + s + 's';
    if (s < 3600) return neg + Math.floor(s / 60) + 'm ' + (s % 60) + 's';
    if (s < 86400) return neg + Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
    return neg + Math.floor(s / 86400) + 'd ' + Math.floor((s % 86400) / 3600) + 'h';
  }
  function fmtUtc(d) { return d ? d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, '') : '—'; }

  /* ---------- 1. Header splitting ---------- */

  var CONTINUE_AFTER_BLANK = /^(Received|From|To|Cc|Subject|Date|Message-ID|Return-Path|Reply-To|Delivered-To|Authentication-Results|Received-SPF|DKIM-Signature|ARC-[A-Za-z-]+|X-[A-Za-z0-9-]+):/i;

  function splitHeaders(text) {
    var lines = text.replace(/\r\n?/g, '\n').split('\n');
    var i = 0, list = [], last = null;
    while (i < lines.length && !lines[i].trim()) i++;
    if (i < lines.length && /^From \S/.test(lines[i]) && !/^From:/.test(lines[i])) i++;   // mbox separator

    for (; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) {
        // Blank line = end of headers, unless a copy/paste artefact split them.
        var j = i + 1;
        while (j < lines.length && !lines[j].trim()) j++;
        if (list.length && j < lines.length && CONTINUE_AFTER_BLANK.test(lines[j])) { i = j - 1; continue; }
        if (list.length) break;
        continue;
      }
      if (/^[ \t]/.test(line) && last) {
        last.raw += '\n' + line;
        last.value += ' ' + line.trim();
        continue;
      }
      var m = /^([!-9;-~]+):[ \t]?(.*)$/.exec(line);
      if (m) {
        last = { name: m[1], lname: m[1].toLowerCase(), value: m[2].trim(), raw: line };
        list.push(last);
      } else if (last) {
        // Tolerate lines that lost their leading whitespace in copying.
        last.raw += '\n' + line;
        last.value += ' ' + line.trim();
      }
    }
    list.forEach(function (h, n) { h.idx = n + 1; h.decoded = decode2047(h.value); });
    return list;
  }

  /* ---------- 2. RFC 2047 ---------- */

  var EW_RE = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;

  function wordBytes(enc, text) {
    var out = [], i;
    if (enc === 'B' || enc === 'b') {
      var bin;
      try { bin = atob(text.replace(/[^A-Za-z0-9+\/=]/g, '')); } catch (e) { return null; }
      for (i = 0; i < bin.length; i++) out.push(bin.charCodeAt(i));
    } else {
      for (i = 0; i < text.length; i++) {
        var c = text.charAt(i);
        if (c === '_') out.push(32);
        else if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(text.substr(i + 1, 2))) { out.push(parseInt(text.substr(i + 1, 2), 16)); i += 2; }
        else out.push(text.charCodeAt(i) & 0xff);
      }
    }
    return out;
  }
  function bytesToText(bytes, charset) {
    var u8 = new Uint8Array(bytes);
    try { return new TextDecoder(charset).decode(u8); }
    catch (e) { return new TextDecoder('utf-8').decode(u8); }
  }

  function decode2047(s) {
    if (s.indexOf('=?') === -1) return s;
    var out = '', last = 0, run = null, m;
    function flush() {
      if (run) { out += bytesToText(run.bytes, run.charset); run = null; }
    }
    EW_RE.lastIndex = 0;
    while ((m = EW_RE.exec(s))) {
      var gap = s.slice(last, m.index);
      var charset = m[1].split('*')[0].toLowerCase();
      var bytes = wordBytes(m[2], m[3]);
      if (!bytes) { flush(); out += gap + m[0]; last = EW_RE.lastIndex; continue; }
      if (run && /^\s*$/.test(gap)) {
        // Whitespace between adjacent encoded words is dropped (RFC 2047 §6.2).
        if (run.charset === charset) { run.bytes = run.bytes.concat(bytes); }
        else { flush(); run = { charset: charset, bytes: bytes }; }
      } else {
        flush();
        out += gap;
        run = { charset: charset, bytes: bytes };
      }
      last = EW_RE.lastIndex;
    }
    flush();
    return out + s.slice(last);
  }

  /* ---------- Addresses & domains ---------- */

  function parseAddr(v) {
    if (!v) return null;
    v = v.trim();
    var name = '', email = '', m = /^([\s\S]*?)<\s*([^<>\s]*@[^<>\s]*)\s*>/.exec(v);
    if (m) {
      name = m[1].trim().replace(/^"([\s\S]*)"$/, '$1').replace(/\\(.)/g, '$1').trim();
      email = m[2];
    } else {
      m = /([^\s<>()",;:]+@[^\s<>()",;]+)/.exec(v);
      email = m ? m[1] : '';
      var c = /\(([^)]*)\)/.exec(v);
      name = c ? c[1].trim() : '';
      if (!email && /^<?>?$/.test(v)) email = '';
    }
    email = email.replace(/^mailto:/i, '');
    var domain = email.indexOf('@') > -1 ? email.split('@').pop().toLowerCase().replace(/[>.\]]+$/, '') : '';
    return { name: name, email: email, domain: domain };
  }

  var SLD = /^(co|com|net|org|gov|edu|ac|or|ne|go|ltd|plc|nhs|mil|gob|nic)$/;
  function orgDomain(d) {
    if (!d) return '';
    var p = d.toLowerCase().replace(/\.$/, '').split('.');
    if (p.length <= 2) return p.join('.');
    if (p[p.length - 1].length === 2 && SLD.test(p[p.length - 2])) return p.slice(-3).join('.');
    return p.slice(-2).join('.');
  }

  var FREEMAIL = ('gmail.com googlemail.com yahoo.com yahoo.co.uk ymail.com outlook.com hotmail.com live.com msn.com ' +
    'icloud.com me.com mac.com aol.com proton.me protonmail.com gmx.com gmx.net mail.com yandex.com yandex.ru ' +
    'zoho.com qq.com 163.com 126.com mail.ru tutanota.com hey.com fastmail.com').split(' ');
  var BRANDS = ['paypal', 'microsoft', 'office 365', 'office365', 'outlook', 'apple', 'icloud', 'amazon', 'google', 'gmail',
    'netflix', 'facebook', 'meta', 'instagram', 'whatsapp', 'linkedin', 'dhl', 'fedex', 'ups', 'usps', 'docusign',
    'dropbox', 'adobe', 'wells fargo', 'chase', 'citibank', 'hsbc', 'bank of america', 'american express', 'amex',
    'visa', 'mastercard', 'irs', 'hmrc', 'coinbase', 'binance', 'steam', 'spotify', 'zoom', 'kbz', 'aya bank', 'wave money'];

  /* ---------- Dates ---------- */

  var MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  var ZONES = { UT: 0, UTC: 0, GMT: 0, Z: 0, EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420 };

  function parseDate(s) {
    if (!s) return null;
    s = s.replace(/\([^)]*\)/g, ' ').trim();
    var m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([+-]\d{4}|[A-Za-z]{1,5})?/.exec(s);
    if (!m) { var t = Date.parse(s); return isNaN(t) ? null : new Date(t); }
    var y = +m[3]; if (y < 100) y += y < 50 ? 2000 : 1900;
    var mon = MON[m[2].toLowerCase()];
    if (mon === undefined) return null;
    var ms = Date.UTC(y, mon, +m[1], +m[4], +m[5], +(m[6] || 0));
    var z = m[7] || '+0000', off = 0;
    if (/^[+-]\d{4}$/.test(z)) off = (+z.slice(1, 3) * 60 + +z.slice(3)) * (z.charAt(0) === '-' ? -1 : 1);
    else off = ZONES[z.toUpperCase()] || 0;
    return new Date(ms - off * 60000);
  }

  /* ---------- IPs ---------- */

  function isPrivate(ip) {
    if (!ip) return false;
    if (/^(10\.|127\.|192\.168\.|169\.254\.)/.test(ip)) return true;
    var m = /^172\.(\d+)\./.exec(ip); if (m && +m[1] >= 16 && +m[1] <= 31) return true;
    m = /^100\.(\d+)\./.exec(ip); if (m && +m[1] >= 64 && +m[1] <= 127) return true;
    return /^(::1$|f[cd][0-9a-f]{2}:|fe80:)/i.test(ip);
  }
  function findIp(s) {
    var m = /\[(?:IPv6:)?([0-9a-fA-F:.]+)\]/.exec(s);
    if (m && /[.:]/.test(m[1])) return m[1];
    m = /\b(\d{1,3}(?:\.\d{1,3}){3})\b/.exec(s);
    if (m) return m[1];
    m = /\(([0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{0,4}){2,7})\)/.exec(s);
    return m ? m[1] : '';
  }

  /* ---------- 3a. Received ---------- */

  // Same-length copy of s with everything inside (…) blanked, so keywords
  // inside comments ("using TLS with cipher …") are not mistaken for clauses.
  function maskComments(s) {
    var out = '', depth = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === '(') { depth++; out += ' '; }
      else if (c === ')' && depth) { depth--; out += ' '; }
      else out += depth ? ' ' : c;
    }
    return out;
  }

  function parseReceived(v) {
    var semi = v.lastIndexOf(';');
    var body = semi > -1 ? v.slice(0, semi) : v;
    var date = semi > -1 ? parseDate(v.slice(semi + 1)) : null;
    var masked = maskComments(body);
    var re = /(^|\s)(from|by|via|with|id|for)\s/gi, m, marks = [];
    while ((m = re.exec(masked))) {
      var kw = m[2].toLowerCase();
      if (!marks.some(function (x) { return x.kw === kw; })) marks.push({ kw: kw, at: m.index + m[1].length, start: m.index + m[0].length });
      re.lastIndex = m.index + m[0].length - 1;
    }
    marks.sort(function (a, b) { return a.at - b.at; });
    var c = {};
    marks.forEach(function (mk, n) {
      var end = n + 1 < marks.length ? marks[n + 1].at : body.length;
      c[mk.kw] = body.slice(mk.start, end).trim();
    });

    var tls = '';
    var t = /TLS\s?v?(1[._]\d)/i.exec(v);
    if (t) tls = 'TLS ' + t[1].replace('_', '.');
    else if (/\bwith\s+(E?SMTPS|ESMTPSA|HTTPS|UTF8SMTPS)/i.test(masked) || /\bTLS\b|STARTTLS/i.test(v)) tls = 'TLS';

    var from = c.from || '';
    var fromHost = (from.split(/\s|\(/)[0] || '').replace(/^\[|\]$/g, '');
    var rdns = '';
    var rc = /\(([^)\s\[]+)\s*\[/.exec(from) || /\(([a-z0-9.-]+\.[a-z]{2,})[\s.)]/i.exec(from);
    if (rc && !/^unknown$/i.test(rc[1])) rdns = rc[1].replace(/\.$/, '');
    return {
      raw: v,
      fromHost: fromHost,
      rdns: rdns && rdns.toLowerCase() !== fromHost.toLowerCase() ? rdns : '',
      ip: findIp(from),
      by: (c.by || '').split(/\s|\(/)[0],
      byFull: c.by || '',
      proto: (c['with'] || '').split(/\s|\(|;/)[0],
      id: (c.id || '').split(/\s/)[0],
      for: (c['for'] || '').replace(/[<>]/g, '').split(/\s/)[0],
      tls: tls,
      date: date
    };
  }

  /* ---------- 3b. Authentication-Results ---------- */

  function splitTop(s, sep) {
    var parts = [], cur = '', depth = 0, q = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '"' && s.charAt(i - 1) !== '\\') q = !q;
      if (!q) { if (ch === '(') depth++; else if (ch === ')' && depth) depth--; }
      if (ch === sep && !depth && !q) { parts.push(cur); cur = ''; } else cur += ch;
    }
    parts.push(cur);
    return parts;
  }
  function stripComments(s) {
    var out = '', depth = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === '(') depth++; else if (c === ')' && depth) depth--; else if (!depth) out += c;
    }
    return out;
  }
  function comments(s) {
    var out = [], m, re = /\(([^()]*)\)/g;
    while ((m = re.exec(s))) out.push(m[1]);
    return out.join(' ');
  }

  function parseAR(v) {
    var parts = splitTop(v, ';');
    // The authserv-id comes first, but Microsoft 365 leaves it out and
    // starts straight with "spf=…".
    var head = stripComments(parts[0] || '').trim();
    var res = { authserv: '', results: [] };
    if (!/^[a-z0-9_.-]+\s*=/i.test(head)) { parts.shift(); res.authserv = head.split(/\s+/)[0]; }
    parts.forEach(function (p) {
      var bare = stripComments(p).trim();
      var m = /^([a-z0-9_.-]+)\s*=\s*([a-z0-9_-]+)/i.exec(bare);
      if (!m) return;
      var props = {}, pm, pre = /([a-z0-9_-]+(?:\.[a-z0-9_-]+)?)\s*=\s*("[^"]*"|[^\s;]+)/gi;
      pre.lastIndex = m[0].length;
      while ((pm = pre.exec(bare))) props[pm[1].toLowerCase()] = pm[2].replace(/^"|"$/g, '');
      res.results.push({ method: m[1].toLowerCase(), result: m[2].toLowerCase(), props: props, comment: comments(p) });
    });
    return res;
  }

  function parseTags(v) {
    var tags = {};
    v.split(';').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) tags[kv.slice(0, i).trim().toLowerCase()] = kv.slice(i + 1).replace(/\s+/g, '').trim();
    });
    return tags;
  }

  /* ---------- Explanations ---------- */

  var SPF_TXT = {
    pass: 'The server that delivered the message is allowed to send mail for this domain.',
    fail: 'The delivering server is <strong>not</strong> allowed to send for this domain, and the domain asks receivers to reject such mail.',
    softfail: 'The delivering server is not authorised, but the domain only asks receivers to treat it with suspicion (~all).',
    neutral: 'The domain’s SPF record makes no statement about this server.',
    none: 'The domain publishes no SPF record, so nothing could be checked.',
    temperror: 'A temporary DNS error stopped the SPF check.',
    permerror: 'The domain’s SPF record is broken (syntax error or too many DNS lookups).',
    policy: 'The receiver applied a local policy instead of a normal result.'
  };
  var DKIM_TXT = {
    pass: 'The message carries a valid signature and the signed parts were not changed in transit.',
    fail: 'A signature is present but does not verify — the message was modified on the way, or the signature is forged.',
    none: 'The message is not DKIM-signed.',
    neutral: 'A signature was found but could not be evaluated.',
    policy: 'The signature was valid but rejected by local policy (for example a weak key).',
    temperror: 'A temporary error (usually DNS) stopped verification.',
    permerror: 'The signature or public key record is malformed.'
  };
  var DMARC_TXT = {
    pass: 'SPF or DKIM passed for a domain that matches the visible From address. The From domain is genuine — which still says nothing about whether that domain is trustworthy.',
    fail: 'Neither SPF nor DKIM passed for a domain matching the From address. <strong>The From address may be forged.</strong>',
    none: 'The From domain has no DMARC record, so receivers cannot reliably tell a spoof from the real thing.',
    bestguesspass: 'The From domain has no DMARC record, but the message would have passed if it had one (Gmail’s best guess).',
    temperror: 'A temporary DNS error stopped the DMARC check.',
    permerror: 'The domain’s DMARC record is malformed.'
  };

  function pillFor(result) {
    var r = (result || '').toLowerCase();
    var cls = r === 'pass' || r === 'bestguesspass' ? 'ok' : r === 'fail' || r === 'permerror' ? 'bad'
            : r === 'softfail' || r === 'temperror' || r === 'neutral' || r === 'policy' ? 'warn' : '';
    return '<span class="sec-pill ' + cls + '">' + esc(r || 'none') + '</span>';
  }

  /* ---------- 4. Analysis ---------- */

  function get(headers, name) {
    name = name.toLowerCase();
    for (var i = 0; i < headers.length; i++) if (headers[i].lname === name) return headers[i];
    return null;
  }
  function all(headers, name) {
    name = name.toLowerCase();
    return headers.filter(function (h) { return h.lname === name; });
  }

  function analyze(text) {
    var H = splitHeaders(text);
    if (!H.length) throw new Error('No headers found. Paste the raw source — lines like “Received: …”, “From: …”, “Subject: …”.');

    var known = H.filter(function (h) { return /^(received|from|to|subject|date|message-id|return-path|authentication-results|dkim-signature)$/.test(h.lname); });
    if (!known.length) throw new Error('That does not look like email headers — no Received, From, Subject or Date line was found.');

    var fromHs = all(H, 'from');
    var from = fromHs.length ? parseAddr(fromHs[0].decoded) : null;
    var replyH = get(H, 'reply-to'), reply = replyH ? parseAddr(replyH.decoded) : null;
    var rpH = get(H, 'return-path'), rp = rpH ? parseAddr(rpH.decoded) : null;
    var dateH = get(H, 'date'), date = dateH ? parseDate(dateH.value) : null;

    // Delivery path, oldest first.
    var hops = all(H, 'received').map(function (h) { return parseReceived(h.value); }).reverse();
    for (var i = 0; i < hops.length; i++) {
      var prev = i ? hops[i - 1] : null;
      hops[i].delay = prev && prev.date && hops[i].date ? (hops[i].date - prev.date) / 1000 : null;
    }
    var dated = hops.filter(function (h) { return h.date; });
    var total = dated.length > 1 ? (dated[dated.length - 1].date - dated[0].date) / 1000 : null;
    var origin = null;
    for (i = 0; i < hops.length; i++) if (hops[i].ip && !isPrivate(hops[i].ip)) { origin = hops[i]; break; }

    // Authentication — the topmost header of each kind was written by the
    // final receiving server, which is the one to trust.
    var ars = all(H, 'authentication-results').map(function (h) { return parseAR(h.value); });
    var auth = {};
    ars.forEach(function (ar) {
      var seen = {};
      ar.results.forEach(function (r) {
        if (auth[r.method] && !seen[r.method]) return;   // already have it from a higher header
        seen[r.method] = true;
        (auth[r.method] = auth[r.method] || []).push(r);
      });
    });
    var rspf = get(H, 'received-spf');
    if (!auth.spf && rspf) {
      var rm = /^\s*([a-z]+)/i.exec(rspf.value);
      auth.spf = [{ method: 'spf', result: rm ? rm[1].toLowerCase() : 'none', props: {}, comment: comments(rspf.value), fromReceivedSpf: true }];
    }
    var dkimSigs = all(H, 'dkim-signature').map(function (h) { return parseTags(h.value); });

    // ARC
    var seals = all(H, 'arc-seal').map(function (h) { return parseTags(h.value); });
    var arcAr = all(H, 'arc-authentication-results').map(function (h) {
      var m = /^\s*i\s*=\s*(\d+)\s*;\s*([\s\S]*)$/.exec(h.value);
      return m ? { i: +m[1], ar: parseAR(m[2]) } : null;
    }).filter(Boolean);

    // Spam headers
    var spam = H.filter(function (h) { return /spam|scl|virus|forefront|phish|bulk|^x-microsoft-antispam/i.test(h.lname) && h.lname !== 'x-microsoft-antispam-message-info'; });

    return {
      H: H, from: from, fromCount: fromHs.length, reply: reply, rp: rp, date: date, dateH: dateH,
      hops: hops, total: total, origin: origin, ars: ars, auth: auth, dkimSigs: dkimSigs,
      seals: seals, arcAr: arcAr, spam: spam
    };
  }

  /* ---------- Red flags ---------- */

  function brandIn(name) {
    var n = ' ' + name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ') + ' ';
    for (var i = 0; i < BRANDS.length; i++) if (n.indexOf(' ' + BRANDS[i] + ' ') > -1) return BRANDS[i];
    return '';
  }

  function redFlags(a) {
    var f = [];
    var fromOrg = a.from ? orgDomain(a.from.domain) : '';
    var dmarc = a.auth.dmarc && a.auth.dmarc[0], spf = a.auth.spf && a.auth.spf[0];
    var dkims = a.auth.dkim || [];

    if (!a.from) f.push(['warn', 'No From header', 'Every message must have one. This is either a partial copy or a malformed message.']);
    if (a.fromCount > 1) f.push(['bad', 'More than one From header', 'Different mail apps show different ones — a known trick to slip past filters.']);

    if (dmarc && dmarc.result === 'fail') {
      var pol = /\bp=([a-z]+)/i.exec(dmarc.comment) || [null, dmarc.props.policy || dmarc.props['policy.published-domain-policy'] || ''];
      f.push(['bad', 'DMARC failed', 'Neither SPF nor DKIM passed for <code>' + esc(dmarc.props['header.from'] || fromOrg) + '</code>. The From address is likely forged' + (pol[1] ? ' (domain policy: p=' + esc(pol[1].toLowerCase()) + ')' : '') + '.']);
    } else if (!dmarc) {
      f.push(['info', 'No DMARC result recorded', 'The receiving server did not record a DMARC check, so the From address was not verified against SPF or DKIM.']);
    } else if (dmarc.result === 'none') {
      f.push(['info', 'From domain has no DMARC policy', 'Anyone could send mail claiming to be <code>' + esc(fromOrg) + '</code> and receivers would have no policy to apply.']);
    }

    var sd = spf ? spfDomain(spf, a) : '';
    var sdTxt = sd ? '<code>' + esc(sd) + '</code>' : 'the envelope sender’s domain';
    if (spf && spf.result === 'fail') f.push(['warn', 'SPF failed', 'The delivering server is not authorised to send for ' + sdTxt + '.']);
    else if (spf && spf.result === 'softfail') f.push(['warn', 'SPF soft-fail', 'The delivering server is not listed as a sender for ' + sdTxt + '.']);

    if (dkims.length && dkims.every(function (d) { return d.result === 'fail'; })) f.push(['warn', 'DKIM signature failed', 'The message was changed after signing, or the signature is forged.']);
    else if (!a.dkimSigs.length && !dkims.some(function (d) { return d.result === 'pass'; })) f.push(['warn', 'Not DKIM-signed', 'Almost all legitimate bulk and business mail is signed. Unsigned mail is easier to forge.']);

    if (a.from && a.reply && a.reply.domain && orgDomain(a.reply.domain) !== fromOrg) {
      f.push(['warn', 'Reply-To goes to a different domain', 'You read mail from <code>' + esc(a.from.domain) + '</code>, but pressing Reply sends to <code>' + esc(a.reply.email) + '</code>.']);
    }
    if (a.from && a.rp && a.rp.domain && orgDomain(a.rp.domain) !== fromOrg) {
      f.push(['info', 'Return-Path domain differs from From', 'Bounces go to <code>' + esc(a.rp.domain) + '</code>. Normal for newsletters and services that send through a mailing provider; suspicious for a personal email.']);
    }

    if (a.from && a.from.name) {
      var nm = a.from.name;
      var inName = /([a-z0-9._%+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+))/i.exec(nm);
      var domInName = /\b((?:[a-z0-9-]+\.)+(?:com|net|org|gov|edu|io|co|info|biz|me|us|uk|mm|app))\b/i.exec(nm);
      var brand = brandIn(nm);
      var free = FREEMAIL.indexOf(a.from.domain) > -1;
      if (inName && orgDomain(inName[2]) !== fromOrg) {
        f.push(['bad', 'Display name contains a different address', 'The name shows <code>' + esc(inName[1]) + '</code> but the real sender is <code>' + esc(a.from.email) + '</code>. Classic display-name spoofing.']);
      } else if (!inName && domInName && orgDomain(domInName[1]) !== fromOrg) {
        f.push(['warn', 'Display name mentions another domain', 'The name says <code>' + esc(domInName[1]) + '</code> but the address is on <code>' + esc(a.from.domain) + '</code>.']);
      }
      if (brand && a.from.domain.replace(/[^a-z0-9]/g, '').indexOf(brand.replace(/[^a-z0-9]/g, '')) === -1) {
        f.push([free ? 'bad' : 'warn', 'Display name “' + nm + '” does not match the address',
          'The name suggests ' + esc(brand.replace(/\b\w/g, function (c) { return c.toUpperCase(); })) + ', but the mail came from <code>' + esc(a.from.domain) + '</code>' +
          (free ? ', a free email provider.' : '. Check that the domain really belongs to them.')]);
      } else if (free && !brand) {
        f.push(['info', 'Sent from a free email provider', '<code>' + esc(a.from.domain) + '</code> — fine for a person, unusual for a company or bank.']);
      }
    }

    var slow = a.hops.filter(function (h) { return h.delay > 3600; });
    if (slow.length) f.push(['warn', 'Long delay between servers', slow.length + ' hop' + (slow.length > 1 ? 's' : '') + ' took over an hour (longest ' + dur(Math.max.apply(null, slow.map(function (h) { return h.delay; }))) + '). Usually queueing, greylisting or slow scanning — or a message resent later.']);
    if (a.total > 6 * 3600) f.push(['warn', 'Slow delivery overall', 'It took ' + dur(a.total) + ' from the first to the last server.']);
    if (a.hops.some(function (h) { return h.delay < -60; })) f.push(['info', 'Clock skew between servers', 'At least one server’s clock disagrees with the previous one, so a delay came out negative.']);
    if (a.hops.length && a.hops[0].ip && isPrivate(a.hops[0].ip)) f.push(['info', 'First hop is a private address', '<code>' + esc(a.hops[0].ip) + '</code> is an internal network address — normal: it is the sender’s mail client or internal relay.']);
    if (!a.hops.length) f.push(['info', 'No Received headers', 'This looks like a draft, a sent copy, or only part of the headers.']);

    if (a.date && a.hops.length && a.hops[0].date && Math.abs(a.hops[0].date - a.date) > 86400000) {
      f.push(['info', 'Date header far from first hop', 'The Date header and the first server disagree by ' + dur((a.hops[0].date - a.date) / 1000) + '. The sender’s clock is wrong or the message was backdated or resent.']);
    }
    if (!a.dateH) f.push(['info', 'No Date header', 'Required by RFC 5322; often missing from spam.']);
    if (!get(a.H, 'message-id')) f.push(['info', 'No Message-ID', 'Legitimate mail servers almost always add one.']);

    a.spam.forEach(function (h) {
      var s = spamInfo(h);
      if (s.flag) f.push([s.flag, 'Spam filter: ' + h.name, esc(s.text)]);
    });

    var order = { bad: 0, warn: 1, info: 2, ok: 3 };
    f.sort(function (x, y) { return order[x[0]] - order[y[0]]; });
    if (!f.some(function (x) { return x[0] === 'bad' || x[0] === 'warn'; })) {
      f.unshift(['ok', 'No red flags found', 'Nothing in the headers looks wrong. That does not prove the email is safe — check the sender’s domain and any links yourself.']);
    }
    return f;
  }

  function spfDomain(spf, a) {
    var d = spf.props['smtp.mailfrom'] || spf.props['smtp.helo'] || (a.rp && a.rp.email) || '';
    return d.indexOf('@') > -1 ? d.split('@').pop() : d;
  }

  /* ---------- Spam header explanations ---------- */

  var SFV = { NSPM: 'not spam', SPM: 'spam', SKS: 'marked spam by a mail-flow rule', SKB: 'blocked sender or domain', SKA: 'allowed sender', SKN: 'marked safe before filtering', SKI: 'internal message, filtering skipped', SKQ: 'released from quarantine', BLK: 'blocked by the user’s list', SFE: 'user’s safe sender' };
  var CAT = { NONE: 'no threat', SPM: 'spam', HSPM: 'high-confidence spam', PHSH: 'phishing', HPHSH: 'high-confidence phishing', MALW: 'malware', BULK: 'bulk mail', SPOOF: 'spoofing', DIMP: 'domain impersonation', UIMP: 'user impersonation', GIMP: 'mailbox intelligence impersonation', AMP: 'anti-malware policy', OSPM: 'outbound spam' };

  function spamInfo(h) {
    var v = h.decoded, n = h.lname, m;
    if (n === 'x-spam-status' && (m = /^(yes|no)\b[\s\S]*?score=(-?[\d.]+)[\s\S]*?required=(-?[\d.]+)/i.exec(v))) {
      var yes = m[1].toLowerCase() === 'yes';
      return { text: 'SpamAssassin: ' + (yes ? 'spam' : 'not spam') + ' — score ' + m[2] + ' of ' + m[3] + ' needed.', flag: yes ? 'warn' : '' };
    }
    if (n === 'x-spam-flag') return { text: /yes/i.test(v) ? 'Flagged as spam.' : 'Not flagged as spam.', flag: /yes/i.test(v) ? 'warn' : '' };
    if (n === 'x-spam-level') return { text: 'Score shown as stars: ' + (v.match(/\*/g) || []).length + '.', flag: '' };
    if (n === 'x-spam-score') return { text: 'Spam score ' + v + '. Higher is spammier; 5 is a common threshold.', flag: '' };
    if (n === 'x-ms-exchange-organization-scl') {
      var scl = parseInt(v, 10);
      return { text: 'Microsoft spam confidence level ' + scl + ': ' + (scl < 0 ? 'filtering skipped (trusted sender).' : scl <= 1 ? 'not spam.' : scl <= 4 ? 'probably not spam.' : scl <= 6 ? 'spam.' : 'high-confidence spam.'), flag: scl >= 5 ? 'warn' : '' };
    }
    if (n === 'x-forefront-antispam-report') {
      var t = {};
      v.split(';').forEach(function (kv) { var i = kv.indexOf(':'); if (i > 0) t[kv.slice(0, i).trim().toUpperCase()] = kv.slice(i + 1).trim(); });
      var bits = [];
      if (t.SFV) bits.push('verdict ' + t.SFV + (SFV[t.SFV] ? ' (' + SFV[t.SFV] + ')' : ''));
      if (t.CAT) bits.push('category ' + t.CAT + (CAT[t.CAT] ? ' (' + CAT[t.CAT] + ')' : ''));
      if (t.SCL) bits.push('SCL ' + t.SCL);
      if (t.CIP) bits.push('connecting IP ' + t.CIP);
      if (t.CTRY) bits.push('country ' + t.CTRY);
      if (t.PTR) bits.push('reverse DNS ' + t.PTR);
      var bad = /^(SPM|SKS|SKB|BLK)$/.test(t.SFV || '') || /PHSH|MALW|SPOOF|IMP|HSPM|SPM/.test(t.CAT || '');
      return { text: 'Microsoft 365: ' + (bits.join(', ') || 'filter data') + '.', flag: bad ? 'warn' : '' };
    }
    if (n === 'x-microsoft-antispam' && (m = /BCL:(\d)/.exec(v))) {
      var bcl = +m[1];
      return { text: 'Bulk complaint level ' + bcl + ' of 9 — ' + (bcl <= 3 ? 'few complaints.' : bcl <= 7 ? 'bulk sender with some complaints.' : 'bulk sender with many complaints.'), flag: '' };
    }
    if (/virus/.test(n)) return { text: 'Virus scanner result.', flag: /infected|found|yes/i.test(v) && !/clean|no virus/i.test(v) ? 'warn' : '' };
    return { text: 'Spam-filter data added by the receiving system.', flag: '' };
  }

  /* ---------- Render ---------- */

  function flagHtml(x) {
    var word = { bad: 'Risk', warn: 'Warn', info: 'Note', ok: 'OK' }[x[0]];
    return '<li class="sec-flag ' + x[0] + '"><span class="sec-pill ' + x[0] + '">' + word + '</span><div><strong>' + esc(x[1]) + '</strong><br><span>' + x[2] + '</span></div></li>';
  }

  function addrHtml(p, fallback) {
    if (!p) return '<span class="t-muted">' + esc(fallback || '—') + '</span>';
    return (p.name ? esc(p.name) + ' ' : '') + '<span class="mono">' + esc(p.email ? '<' + p.email + '>' : '') + '</span>';
  }

  function render(a) {
    var flags = redFlags(a);
    var nBad = flags.filter(function (x) { return x[0] === 'bad'; }).length;
    var nWarn = flags.filter(function (x) { return x[0] === 'warn'; }).length;
    flagCount.innerHTML = (nBad ? '<span class="sec-pill bad">' + nBad + ' risk' + (nBad > 1 ? 's' : '') + '</span> ' : '') +
                          (nWarn ? '<span class="sec-pill warn">' + nWarn + ' warning' + (nWarn > 1 ? 's' : '') + '</span>' : '');
    flagsEl.innerHTML = flags.map(flagHtml).join('');

    // Summary
    var H = a.H, rows = [];
    function row(k, v) { rows.push('<dt>' + esc(k) + '</dt><dd>' + v + '</dd>'); }
    row('From', addrHtml(a.from));
    var rt = get(H, 'reply-to'); if (rt) row('Reply-To', addrHtml(a.reply, rt.decoded));
    var rpH = get(H, 'return-path'); if (rpH) row('Return-Path', '<span class="mono">' + esc(rpH.decoded) + '</span>');
    var to = get(H, 'to'); row('To', to ? esc(to.decoded) : '<span class="t-muted">—</span>');
    var cc = get(H, 'cc'); if (cc) row('Cc', esc(cc.decoded));
    var dt = get(H, 'delivered-to'); if (dt) row('Delivered-To', '<span class="mono">' + esc(dt.decoded) + '</span>');
    var subj = get(H, 'subject'); row('Subject', subj ? esc(subj.decoded) : '<span class="t-muted">—</span>');
    row('Date', a.dateH ? esc(a.dateH.value) + (a.date ? ' <small>(' + esc(fmtUtc(a.date)) + ' UTC)</small>' : '') : '<span class="t-muted">—</span>');
    var mid = get(H, 'message-id'); row('Message-ID', mid ? '<span class="mono">' + esc(mid.value) + '</span>' : '<span class="t-muted">—</span>');
    if (a.origin) row('First public server', '<span class="mono">' + esc(a.origin.fromHost || '?') + (a.origin.rdns ? ' (' + esc(a.origin.rdns) + ')' : '') + ' <span class="eh-ip">' + esc(a.origin.ip) + '</span></span>');
    var xoip = get(H, 'x-originating-ip') || get(H, 'x-sender-ip'); if (xoip) row(xoip.name, '<span class="mono eh-ip">' + esc(xoip.value) + '</span>');
    var mailer = get(H, 'x-mailer') || get(H, 'user-agent'); if (mailer) row(mailer.name, esc(mailer.decoded));
    summaryEl.innerHTML = rows.join('');

    renderAuth(a);
    renderHops(a);

    // Spam
    spamBlock.hidden = !a.spam.length;
    spamEl.innerHTML = a.spam.map(function (h) {
      var v = h.decoded.length > 400 ? h.decoded.slice(0, 400) + '…' : h.decoded;
      return '<tr><td class="mono nowrap">' + esc(h.name) + '</td><td class="mono" data-l="Value">' + esc(v) + '</td><td data-l="Meaning">' + esc(spamInfo(h).text) + '</td></tr>';
    }).join('');

    // All headers
    allEl.innerHTML = H.map(function (h) {
      var dec = h.decoded !== h.value;
      return '<tr class="eh-hidden-row" data-q="' + esc((h.name + ' ' + h.decoded).toLowerCase()) + '"><td class="mono t-muted">' + h.idx + '</td><td class="mono nowrap">' + esc(h.name) + '</td><td class="mono">' +
        esc(h.decoded) + (dec ? '<small>raw: ' + esc(h.value) + '</small>' : '') + '</td></tr>';
    }).join('');
    filterEl.value = '';

    out.hidden = false;
  }

  function aligned(d, fromOrg) {
    if (!d || !fromOrg) return '';
    d = d.indexOf('@') > -1 ? d.split('@').pop() : d;
    return orgDomain(d) === fromOrg
      ? ' <span class="sec-pill ok">aligned</span>'
      : ' <span class="sec-pill warn">not aligned</span>';
  }

  function renderAuth(a) {
    var fromOrg = a.from ? orgDomain(a.from.domain) : '';
    var cards = [];
    authBy.textContent = a.ars.length && a.ars[0].authserv ? 'recorded by ' + a.ars[0].authserv : (!a.ars.length && a.auth.spf ? 'from Received-SPF' : '');

    // SPF
    var spf = a.auth.spf && a.auth.spf[0];
    var spfD = spf ? spfDomain(spf, a) : '';
    cards.push(card('SPF', spf ? spf.result : 'none',
      (spf ? (SPF_TXT[spf.result] || 'Result: ' + esc(spf.result) + '.') : 'No SPF result was recorded.') +
      (spfD ? '</p><p>Domain: <code>' + esc(spfD) + '</code>' + aligned(spfD, fromOrg) : '') +
      (spf && spf.comment ? '</p><p><code>' + esc(spf.comment) + '</code>' : '')));

    // DKIM
    var dk = a.auth.dkim || [];
    if (dk.length) {
      dk.forEach(function (d) {
        var dom = d.props['header.d'] || d.props['header.i'] || '';
        if (/^none$/i.test(dom) || d.result === 'none') dom = '';
        cards.push(card('DKIM', d.result, (DKIM_TXT[d.result] || 'Result: ' + esc(d.result) + '.') +
          (dom ? '</p><p>Signed by <code>' + esc(dom.replace(/^@/, '')) + '</code>' + (d.props['header.s'] ? ' · selector <code>' + esc(d.props['header.s']) + '</code>' : '') + aligned(dom, fromOrg) : '')));
      });
    } else if (a.dkimSigs.length) {
      cards.push(card('DKIM', 'unknown', 'The message is signed, but no verification result was recorded.</p><p>' +
        a.dkimSigs.map(function (s) { return 'd=<code>' + esc(s.d || '?') + '</code> s=<code>' + esc(s.s || '?') + '</code>' + aligned(s.d, fromOrg); }).join('<br>')));
    } else {
      cards.push(card('DKIM', 'none', DKIM_TXT.none));
    }

    // DMARC
    var dm = a.auth.dmarc && a.auth.dmarc[0];
    var pol = dm ? (/\bp=([a-z]+)/i.exec(dm.comment) || [])[1] : '';
    cards.push(card('DMARC', dm ? dm.result : 'none',
      (dm ? (DMARC_TXT[dm.result] || 'Result: ' + esc(dm.result) + '.') : 'No DMARC result was recorded by the receiving server.') +
      (dm && dm.props['header.from'] ? '</p><p>From domain: <code>' + esc(dm.props['header.from']) + '</code>' : '') +
      (pol ? ' · policy <code>p=' + esc(pol.toLowerCase()) + '</code>' : '') +
      (dm && dm.props.action ? ' · action <code>' + esc(dm.props.action) + '</code>' : '')));

    // Microsoft composite authentication
    var ca = a.auth.compauth && a.auth.compauth[0];
    if (ca) cards.push(card('compauth', ca.result, 'Microsoft 365’s combined verdict from SPF, DKIM, DMARC and its own sender intelligence' +
      (ca.props.reason ? ' (reason code ' + esc(ca.props.reason) + ')' : '') + '.'));

    authEl.innerHTML = cards.join('');

    // ARC
    if (a.seals.length) {
      var top = a.seals.reduce(function (m, s) { return (+s.i || 0) > (+m.i || 0) ? s : m; }, a.seals[0]);
      var cv = (top.cv || 'none').toLowerCase();
      var first = a.arcAr.filter(function (x) { return x.i === 1; })[0];
      var orig = first ? first.ar.results.filter(function (r) { return /^(spf|dkim|dmarc)$/.test(r.method); })
        .map(function (r) { return r.method + '=' + r.result; }).join(', ') : '';
      arcEl.innerHTML = '<div class="sec-card" style="margin-top:.8rem;"><div class="sec-card-head"><strong>ARC chain · ' + a.seals.length + ' set' + (a.seals.length > 1 ? 's' : '') + '</strong>' + pillFor(cv === 'none' && a.seals.length === 1 ? 'pass' : cv) + '</div>' +
        '<p>ARC lets forwarders and mailing lists vouch for the results they saw before changing a message. ' +
        (cv === 'fail' ? '<strong>The chain is broken</strong>, so earlier results cannot be trusted.' : cv === 'pass' || a.seals.length === 1 ? 'The chain is intact.' : 'Chain status: ' + esc(cv) + '.') + '</p>' +
        (orig ? '<p>Results at the first hop (' + esc(first.ar.authserv) + '): <code>' + esc(orig) + '</code></p>' : '') + '</div>';
    } else {
      arcEl.innerHTML = '';
    }
  }

  function card(title, result, html) {
    return '<div class="sec-card"><div class="sec-card-head"><strong>' + esc(title) + '</strong>' + pillFor(result) + '</div><p>' + html + '</p></div>';
  }

  function renderHops(a) {
    var hops = a.hops;
    if (!hops.length) {
      totalEl.innerHTML = 'No Received headers found.';
      hopsEl.innerHTML = '';
      return;
    }
    var max = Math.max.apply(null, hops.map(function (h) { return h.delay > 0 ? h.delay : 0; }).concat([1]));
    var bits = [];
    if (a.total != null) bits.push('Total delivery time <strong>' + esc(dur(a.total)) + '</strong>');
    bits.push('<span>' + hops.length + ' hop' + (hops.length > 1 ? 's' : '') + '</span>');
    if (a.date && hops[hops.length - 1].date) bits.push('<span>Date header → final server: ' + esc(dur((hops[hops.length - 1].date - a.date) / 1000)) + '</span>');
    totalEl.innerHTML = bits.join('');

    hopsEl.innerHTML = hops.map(function (h, i) {
      var host = h.fromHost && h.fromHost !== h.ip ? h.fromHost : '';
      var from = host || h.ip ? '<div class="eh-hop-path">' + (host ? '<span class="eh-hop-host">' + esc(host) + '</span>' : '') +
        (h.rdns ? '<small>' + esc(h.rdns) + '</small>' : '') +
        (h.ip ? '<small class="eh-ip mono">' + esc(h.ip) + (isPrivate(h.ip) ? ' · private' : '') + '</small>' : '') + '</div>' : '<span class="t-muted">—</span>';
      var proto = (h.proto ? '<span class="mono">' + esc(h.proto) + '</span> ' : '') + (h.tls ? '<span class="sec-pill ok">' + esc(h.tls) + '</span>' : '');
      var delay;
      if (h.delay == null) delay = '<span class="t-muted">' + (i ? '—' : 'start') + '</span>';
      else if (h.delay < 0) delay = '<span class="t-warn">' + esc(dur(h.delay)) + '</span><small>clock skew</small>';
      else {
        var cls = h.delay > 3600 ? 'bad' : h.delay > 300 ? 'warn' : '';
        delay = '<span class="mono' + (cls ? ' t-' + cls : '') + '">' + esc(dur(h.delay)) + '</span>' +
          '<span class="sec-bar ' + cls + '"><i style="width:' + Math.max(3, Math.round(h.delay / max * 100)) + '%"></i></span>';
      }
      return '<tr><td class="mono t-muted">Hop ' + (i + 1) + '</td><td data-l="From">' + from + '</td><td data-l="By"><span class="eh-hop-host">' + esc(h.by || '—') + '</span>' +
        (h['for'] ? '<small>for ' + esc(h['for']) + '</small>' : '') + '</td><td data-l="Protocol">' + (proto || '<span class="t-muted">—</span>') + '</td>' +
        '<td class="mono nowrap" data-l="Time (UTC)">' + esc(h.date ? fmtUtc(h.date) : '—') + '</td><td data-l="Delay" style="min-width:7rem;">' + delay + '</td></tr>';
    }).join('');
  }

  /* ---------- Sample ---------- */

  // Made-up phishing-style message on reserved example domains and
  // documentation IP ranges. It passes SPF, DKIM and DMARC on purpose:
  // authentication proves the sending domain, not that it is honest.
  var SAMPLE = [
    'Return-Path: <bounce+8f3a2c@mailer.example.net>',
    'Delivered-To: jane.doe@example.com',
    'Received: from filter.example.com (localhost [127.0.0.1])',
    '\tby mail.example.com (Dovecot) with LMTP id kQ2bLxQ8a2X3TwAA',
    '\tfor <jane.doe@example.com>; Thu, 24 Dec 2026 10:26:52 +0000',
    'X-Spam-Status: No, score=2.9 required=5.0 tests=DKIM_SIGNED,DKIM_VALID,',
    '\tHTML_MESSAGE,SPF_PASS,URIBL_BLOCKED autolearn=no autolearn_force=no',
    'X-Spam-Score: 2.9',
    'X-Spam-Flag: NO',
    'Received: from mx1.example.com (mx1.example.com [203.0.113.10])',
    '\tby filter.example.com (amavis) with ESMTP id 3B9D11A0C2',
    '\tfor <jane.doe@example.com>; Thu, 24 Dec 2026 10:26:51 +0000 (UTC)',
    'Authentication-Results: mx1.example.com;',
    '\tspf=pass (mx1.example.com: domain of bounce+8f3a2c@mailer.example.net designates 198.51.100.23 as permitted sender) smtp.mailfrom=bounce+8f3a2c@mailer.example.net;',
    '\tdkim=pass (2048-bit key) header.d=account-review.example.net header.s=s1 header.b=Kp3x9QaZ;',
    '\tdmarc=pass (p=NONE sp=NONE dis=NONE) header.from=account-review.example.net',
    'Received: from mailer.example.net (mailer.example.net [198.51.100.23])',
    '\t(using TLSv1.3 with cipher TLS_AES_256_GCM_SHA384 (256/256 bits)',
    '\t key-exchange X25519 server-signature RSA-PSS (2048 bits))',
    '\tby mx1.example.com (Postfix) with ESMTPS id 8A1F2C0042',
    '\tfor <jane.doe@example.com>; Thu, 24 Dec 2026 09:14:06 +0000 (UTC)',
    'DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=account-review.example.net;',
    '\ts=s1; t=1798103641; h=from:reply-to:to:subject:date:message-id;',
    '\tbh=2jUSOH9NhtVGCQWNr9BrIAPreKQjO6Sn7XIkfJVOzv8=;',
    '\tb=Kp3x9QaZr0mExampleSignatureOnlyNotRealData0v3rWb1Y5uQ==',
    'Received: from [192.168.10.24] (unknown [192.168.10.24])',
    '\tby mailer.example.net (Postfix) with ESMTPSA id 4Q7cKd1mZqz9',
    '\tfor <jane.doe@example.com>; Thu, 24 Dec 2026 09:14:03 +0000 (UTC)',
    'From: =?UTF-8?Q?PayPal_Service?= <service@account-review.example.net>',
    'Reply-To: "PayPal Claims" <claims.desk@example.org>',
    'To: Jane Doe <jane.doe@example.com>',
    'Subject: =?UTF-8?B?4pqgIFlvdXIgYWNjb3VudCBoYXMgYmVlbiBsaW1pdGVkIOKA?=',
    ' =?UTF-8?B?kyBhY3Rpb24gcmVxdWlyZWQ=?=',
    'Date: Thu, 24 Dec 2026 09:14:01 +0000',
    'Message-ID: <20261224091401.4Q7cKd1mZqz9@mailer.example.net>',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="b1_9f2e7c"',
    'X-Mailer: PHPMailer 6.9.1 (https://github.com/PHPMailer/PHPMailer)',
    '',
    'This is a multi-part message in MIME format.'
  ].join('\n');

  /* ---------- Wiring ---------- */

  function run() {
    clearError();
    var text = input.value;
    if (!text.trim()) { out.hidden = true; showError('Paste the raw headers of an email first.'); input.focus(); return; }
    var a;
    try { a = analyze(text); }
    catch (e) { out.hidden = true; showError(e.message); return; }
    render(a);
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  goBtn.addEventListener('click', run);
  input.addEventListener('paste', function () { window.setTimeout(run, 0); });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); }
  });
  sampleBtn.addEventListener('click', function () {
    input.value = SAMPLE;
    run();
    showToast('Sample loaded');
  });
  clearBtn.addEventListener('click', function () {
    input.value = '';
    out.hidden = true;
    clearError();
    input.focus();
  });
  filterEl.addEventListener('input', function () {
    var q = filterEl.value.trim().toLowerCase();
    Array.prototype.forEach.call(allEl.querySelectorAll('tr'), function (tr) {
      tr.hidden = !!q && tr.getAttribute('data-q').indexOf(q) === -1;
    });
  });
})();
