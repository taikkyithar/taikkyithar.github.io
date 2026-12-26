/* =============================================================
   WHOIS Lookup — domain, IP and ASN registration data over RDAP

   Browsers cannot speak classic WHOIS (TCP port 43), so this uses
   RDAP, its JSON-over-HTTPS replacement. Every request goes from
   the visitor's browser straight to public servers that answer
   cross-origin requests:

     1. IANA's bootstrap files (data.iana.org/rdap/*.json) say which
        registry serves a TLD, IP block or AS number. They are cached
        in localStorage for a week.
     2. The registry's RDAP server answers the query.
     3. For domains, the registry often links (rel="related") to the
        registrar's own RDAP server, which usually adds registrar
        contacts. That is fetched too when it allows CORS; if it
        does not, the registry data is shown on its own.
     4. When IANA lists no server, rdap.org (a public redirector) is
        tried before giving up.

   Nothing is stored except the bootstrap cache, and nothing goes
   through this site.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var form      = $('#whForm');
  var input     = $('#whInput');
  var clearBtn  = $('#whClear');
  var goBtn     = $('#whGo');
  var errorBox  = $('#whError');
  var statusBox = $('#whStatus');
  var statusTxt = $('#whStatusText');
  var result    = $('#whResult');
  var headEl    = $('#whHead');
  var badgesEl  = $('#whBadges');
  var gridEl    = $('#whGrid');
  var rawEl     = $('#whRaw');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!form || !input) return;

  var BOOT_URL = 'https://data.iana.org/rdap/';
  var BOOT_TTL = 7 * 24 * 3600 * 1000;
  var TIMEOUT = 12000;
  var HAS_BIGINT = typeof window.BigInt === 'function';

  /* ---------- Helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }
  function hostOf(u) { try { return new URL(u).host; } catch (e) { return u; } }

  // One quiet retry when the network fails outright (not on timeouts or HTTP errors).
  function fetchJson(url) {
    return fetchOnce(url).then(function (r) {
      return r.status === 0 && r.error !== 'timed out' ? fetchOnce(url) : r;
    });
  }
  function fetchOnce(url) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT);
    return fetch(url, {
      headers: { 'Accept': 'application/rdap+json, application/json' },
      signal: ctrl ? ctrl.signal : undefined,
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    }).then(function (res) {
      clearTimeout(timer);
      return res.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { /* not JSON */ }
        return { ok: res.ok, status: res.status, url: res.url || url, data: data };
      });
    }, function (err) {
      clearTimeout(timer);
      return { ok: false, status: 0, url: url, data: null, error: err && err.name === 'AbortError' ? 'timed out' : 'blocked or unreachable' };
    });
  }

  /* ---------- IANA bootstrap (cached) ---------- */
  var bootMem = {};
  function bootstrap(kind) {
    if (bootMem[kind]) return Promise.resolve(bootMem[kind]);
    var key = 'rdap-boot-' + kind;
    try {
      var c = JSON.parse(localStorage.getItem(key) || 'null');
      if (c && c.t && Date.now() - c.t < BOOT_TTL && c.d && c.d.services) {
        bootMem[kind] = c.d;
        return Promise.resolve(c.d);
      }
    } catch (e) { /* storage blocked */ }
    return fetchJson(BOOT_URL + kind + '.json').then(function (r) {
      if (!r.ok || !r.data || !r.data.services) return null;
      bootMem[kind] = r.data;
      try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d: r.data })); } catch (e) { /* quota */ }
      return r.data;
    });
  }
  function pickBase(urls) {
    var https = urls.filter(function (u) { return /^https:/i.test(u); });
    var u = (https[0] || urls[0] || '');
    return u.replace(/\/?$/, '/');
  }

  /* ---------- Address parsing ---------- */
  function parseV4(s) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
    if (!m) return null;
    var n = 0;
    for (var i = 1; i <= 4; i++) { if (+m[i] > 255) return null; n = n * 256 + +m[i]; }
    return n;
  }
  function parseV6(s) {
    if (!HAS_BIGINT || s.indexOf(':') < 0 || !/^[0-9a-f:.]+$/i.test(s)) return null;
    var B = window.BigInt;
    var m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (m) {
      var v4 = parseV4(m[2]);
      if (v4 === null) return null;
      s = m[1] + Math.floor(v4 / 65536).toString(16) + ':' + (v4 % 65536).toString(16);
    }
    var halves = s.split('::');
    if (halves.length > 2) return null;
    var head = halves[0] ? halves[0].split(':') : [];
    var tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
    var fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
    if (halves.length === 2 && fill < 1) return null;
    var g = head.concat(new Array(fill + 1).join('0').split('').slice(0, fill), tail);
    if (g.length !== 8) return null;
    var n = B(0);
    for (var i = 0; i < 8; i++) {
      if (!/^[0-9a-f]{1,4}$/i.test(g[i])) return null;
      n = n * B(65536) + B(parseInt(g[i], 16));
    }
    return n;
  }

  // Classify what was typed. Returns { type, value, ... } or { error }.
  function classify(raw) {
    var s = raw.trim();
    if (!s) return { error: 'Enter a domain name, IP address or AS number.' };
    var compact = s.replace(/\s+/g, '');
    if (/^AS\d{1,10}$/i.test(compact) || /^\d{1,10}$/.test(compact)) {
      var n = +compact.replace(/\D/g, '');
      if (n > 4294967295) return { error: 'AS numbers go up to 4294967295.' };
      return { type: 'autnum', value: String(n) };
    }

    var ipPart = s.replace(/^\[|\]$/g, '').replace(/%.*$/, '').replace(/\/\d{1,3}$/, '');
    if (parseV4(ipPart) !== null) return { type: 'ip', value: ipPart, v: 4 };
    if (ipPart.indexOf(':') >= 0 && parseV6(ipPart) !== null) return { type: 'ip', value: ipPart.toLowerCase(), v: 6 };

    // Domain: accept URLs and email addresses.
    var d = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^[^@\/]*@/, '').replace(/[\/?#:].*$/, '').replace(/\.$/, '');
    if (!d || d.indexOf('.') < 0) return { error: '“' + s + '” does not look like a domain (it needs a dot), an IP address or an AS number.' };
    var ascii;
    try { ascii = new URL('http://' + d + '/').hostname; } catch (e) { ascii = ''; }
    if (!ascii || !/^[a-z0-9.-]+$/.test(ascii) || /\.\.|^-|-\.|\.-/.test(ascii)) {
      return { error: '“' + d + '” is not a valid domain name.' };
    }
    if (ascii.length > 253) return { error: 'That domain name is too long.' };
    ascii = ascii.replace(/^www\./, '');
    return { type: 'domain', value: ascii, display: d.toLowerCase().replace(/^www\./, '') };
  }

  /* ---------- Finding the right server ---------- */
  function domainBase(domain) {
    return bootstrap('dns').then(function (boot) {
      if (!boot) return null;
      var labels = domain.split('.');
      var best = null, bestLen = 0;
      boot.services.forEach(function (svc) {
        svc[0].forEach(function (tld) {
          tld = tld.toLowerCase();
          var n = tld.split('.').length;
          if (n > bestLen && labels.slice(-n).join('.') === tld) { best = svc[1]; bestLen = n; }
        });
      });
      return best ? pickBase(best) : '';
    });
  }
  function ipBase(q) {
    var kind = q.v === 4 ? 'ipv4' : 'ipv6';
    return bootstrap(kind).then(function (boot) {
      if (!boot) return null;
      var best = null, bestLen = -1;
      boot.services.forEach(function (svc) {
        svc[0].forEach(function (cidr) {
          var parts = cidr.split('/'), len = +parts[1];
          if (len <= bestLen) return;
          var hit = false;
          if (q.v === 4) {
            var a = parseV4(q.value), b = parseV4(parts[0]);
            var size = Math.pow(2, 32 - len);
            hit = a !== null && b !== null && Math.floor(a / size) === Math.floor(b / size);
          } else {
            var B = window.BigInt, x = parseV6(q.value), y = parseV6(parts[0]);
            var shift = B(128 - len);
            hit = x !== null && y !== null && (x >> shift) === (y >> shift);
          }
          if (hit) { best = svc[1]; bestLen = len; }
        });
      });
      return best ? pickBase(best) : '';
    });
  }
  function asnBase(n) {
    return bootstrap('asn').then(function (boot) {
      if (!boot) return null;
      var best = '';
      boot.services.forEach(function (svc) {
        svc[0].forEach(function (range) {
          var p = range.split('-'), lo = +p[0], hi = +(p[1] || p[0]);
          if (n >= lo && n <= hi) best = pickBase(svc[1]);
        });
      });
      return best;
    });
  }

  /* ---------- RDAP data helpers ---------- */
  function vcard(ent) {
    var out = { fn: '', org: '', email: [], tel: [], url: '', country: '', adr: '', kind: '' };
    var arr = ent && ent.vcardArray && ent.vcardArray[1];
    if (!Array.isArray(arr)) return out;
    arr.forEach(function (p) {
      var name = p[0], params = p[1] || {}, val = p[3];
      if (name === 'fn') out.fn = String(val || '').trim();
      else if (name === 'org') out.org = Array.isArray(val) ? val.join(' ') : String(val || '');
      else if (name === 'email' && val) out.email.push(String(val));
      else if (name === 'tel' && val) out.tel.push(String(val).replace(/^tel:/i, ''));
      else if (name === 'url' && val) out.url = String(val);
      else if (name === 'kind') out.kind = String(val || '');
      else if (name === 'adr') {
        if (Array.isArray(val)) {
          out.country = String(val[6] || '').trim() || out.country;
          out.adr = val.filter(function (x) { return x && typeof x === 'string'; }).join(', ');
        }
        if (params.label) out.adr = String(params.label).replace(/\s*\n\s*/g, ', ');
        if (params.cc) out.country = params.cc;
      }
    });
    return out;
  }
  // All entities with a role, searching nested entities too.
  function findRole(obj, role, acc) {
    acc = acc || [];
    (obj && obj.entities || []).forEach(function (e) {
      if ((e.roles || []).indexOf(role) >= 0) acc.push(e);
      findRole(e, role, acc);
    });
    return acc;
  }
  function eventsOf(obj) {
    var ev = {};
    (obj && obj.events || []).forEach(function (e) {
      if (e.eventAction && e.eventDate && !ev[e.eventAction]) ev[e.eventAction] = e.eventDate;
    });
    return ev;
  }
  function relatedLink(obj) {
    var self = '';
    (obj.links || []).forEach(function (l) { if (l.rel === 'self') self = l.href; });
    var out = '';
    (obj.links || []).forEach(function (l) {
      if (!out && l.rel === 'related' && l.href && /^https:/i.test(l.href) && l.href !== self &&
          (!l.type || /rdap\+json|json/i.test(l.type))) out = l.href;
    });
    return out;
  }
  function isRedacted(s) { return /redacted|privacy|withheld|not disclosed|data protected|gdpr|proxy|private/i.test(s || ''); }

  /* ---------- Formatting ---------- */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return String(iso);
    return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }
  function daysFrom(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return null;
    return Math.round((d.getTime() - Date.now()) / 86400000);
  }
  function span(days) {
    var a = Math.abs(days);
    if (a < 1) return 'today';
    if (a < 60) return a + (a === 1 ? ' day' : ' days');
    if (a < 730) return Math.round(a / 30.44) + ' months';
    return (Math.round(a / 36.525) / 10) + ' years';
  }
  function relText(iso) {
    var d = daysFrom(iso);
    if (d === null) return '';
    if (Math.abs(d) < 1) return 'today';
    return d > 0 ? 'in ' + span(d) : span(d) + ' ago';
  }

  /* ---------- Status codes in plain words ---------- */
  var STATUS = {
    'active': 'Normal: no locks or pending operations.',
    'ok': 'Normal: no locks or pending operations.',
    'client transfer prohibited': 'The registrar has locked transfers to another registrar. A normal security setting; the owner can unlock it before a transfer.',
    'server transfer prohibited': 'The registry has blocked transfers — common for 60 days after registration or a transfer, or during a dispute.',
    'client update prohibited': 'Registrar lock: nameservers and contacts cannot be changed until the owner removes the lock.',
    'server update prohibited': 'Registry lock: changes need a manual, verified request to the registry. Common on high-value domains.',
    'client delete prohibited': 'The registrar has locked the domain against deletion.',
    'server delete prohibited': 'The registry has locked the domain against deletion.',
    'client renew prohibited': 'The registrar has blocked renewal, often during a dispute.',
    'server renew prohibited': 'The registry has blocked renewal.',
    'client hold': 'The registrar has taken the domain out of DNS, so it does not resolve — usually unpaid, unverified contact details or abuse.',
    'server hold': 'The registry has taken the domain out of DNS, so it does not resolve.',
    'pending create': 'A registration request is being processed.',
    'pending delete': 'About to be deleted and released for anyone to register, usually within five days.',
    'pending renew': 'A renewal request is being processed.',
    'pending restore': 'A restore from the redemption period is being processed.',
    'pending transfer': 'A transfer to another registrar is in progress.',
    'pending update': 'A change is being processed.',
    'redemption period': 'Expired and deleted by the registrar. The previous owner can still restore it, usually for a fee, for about 30 days.',
    'auto renew period': 'The registry renewed it automatically in the last 45 days; the registrar can still cancel that renewal.',
    'add period': 'Registered in the last few days (the add grace period).',
    'renew period': 'Renewed in the last few days.',
    'transfer period': 'Moved to a new registrar in the last few days.',
    'inactive': 'No nameservers are set, so the domain does not resolve.',
    'locked': 'Locked against changes.',
    'associated': 'Linked to other objects in the registry, such as nameservers.',
    'removed': 'Some data has been removed from this response.',
    'obscured': 'Some data has been altered or hidden in this response.',
    'private': 'Some data is private and not shown.',
    'proxy': 'The contact is a proxy or privacy service, not the real owner.',
    'administrative': 'Registered for administrative purposes.',
    'reserved': 'Reserved by the registry and not available for registration.',
    'validated': 'The registrant\'s details have been validated.',
    'transfer prohibited': 'Transfers to another registrar are blocked.',
    'update prohibited': 'Changes are blocked.',
    'delete prohibited': 'Deletion is blocked.',
    'renew prohibited': 'Renewal is blocked.'
  };
  function normStatus(s) {
    return String(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();
  }
  function camel(s) {
    var w = normStatus(s).split(' ');
    return w[0] + w.slice(1).map(function (x) { return x.charAt(0).toUpperCase() + x.slice(1); }).join('');
  }

  /* ---------- Rendering helpers ---------- */
  var COPY_ICO = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
  // html: already-escaped HTML. copy: plain text to copy (optional).
  function row(key, html, copy, mono) {
    return '<div class="net-row"><span class="net-key">' + esc(key) + '</span><span class="net-val' + (mono ? ' mono' : '') + '">' + html + '</span>' +
      (copy ? '<button type="button" class="net-copy" data-copy="' + esc(copy) + '" aria-label="Copy ' + esc(key) + '" title="Copy">' + COPY_ICO + '</button>' : '') +
      '</div>';
  }
  function block(title, rows) {
    rows = rows.filter(Boolean);
    if (!rows.length) return '';
    return '<div class="net-rows"><h2 class="net-h">' + esc(title) + '</h2>' + rows.join('') + '</div>';
  }
  function badge(text, tone) { return '<span class="net-badge' + (tone ? ' ' + tone : '') + '">' + esc(text) + '</span>'; }
  function dateRow(key, iso) {
    if (!iso) return '';
    return row(key, esc(fmtDate(iso)) + '<small>' + esc(relText(iso)) + ' · ' + esc(String(iso).replace('T', ' ').replace(/(\.\d+)?Z$/, ' UTC')) + '</small>', fmtDate(iso));
  }
  function mailLinks(list) {
    return list.map(function (e) {
      return /^[^\s@]+@[^\s@]+$/.test(e) ? '<a href="mailto:' + esc(e) + '">' + esc(e) + '</a>' : esc(e);
    }).join('<br>');
  }
  function contactHtml(v, fallbackName) {
    var name = v.org || v.fn || fallbackName || '';
    var parts = [];
    if (name) parts.push(esc(name));
    var sub = [];
    if (v.fn && v.org && v.fn !== v.org) sub.push(esc(v.fn));
    if (v.country) sub.push(esc(v.country));
    if (v.email.length) sub.push(mailLinks(v.email));
    if (v.tel.length) sub.push(esc(v.tel.join(', ')));
    return parts.join('') + (sub.length ? '<small>' + sub.join(' · ') + '</small>' : '');
  }

  function showError(html) { errorBox.innerHTML = html; errorBox.classList.add('show'); }
  function clearError() { errorBox.innerHTML = ''; errorBox.classList.remove('show'); }
  function setStatus(t) { if (t) { statusTxt.textContent = t; statusBox.hidden = false; } else statusBox.hidden = true; }

  function rawBlock(label, url, data) {
    var json = JSON.stringify(data, null, 2);
    return '<details class="net-raw"><summary>' + esc(label) + ' — ' + esc(hostOf(url)) + '</summary>' +
      '<pre>' + esc(json) + '</pre>' +
      '<div class="net-raw-actions">' +
        '<button type="button" class="copy-btn" data-copy-raw>' + COPY_ICO + '<span>Copy JSON</span></button>' +
        '<a class="copy-btn" href="' + esc(safeUrl(url)) + '" target="_blank" rel="noopener nofollow">Open source</a>' +
      '</div></details>';
  }

  /* ---------- Domain result ---------- */
  function renderDomain(q, reg, rr) {
    var d = reg.data, r = rr && rr.ok && rr.data ? rr.data : null;
    var name = (d.unicodeName || d.ldhName || q.value).toLowerCase();
    var ev = eventsOf(d), rev = r ? eventsOf(r) : {};
    var expires = ev.expiration || rev.expiration;
    var registered = ev.registration || rev.registration;
    var changed = ev['last changed'] || rev['last changed'];
    var statuses = (d.status && d.status.length ? d.status : (r && r.status) || []);

    // Registrar: prefer the registry's entity, enrich from the registrar's server.
    var regEnt = findRole(d, 'registrar')[0] || (r && findRole(r, 'registrar')[0]) || null;
    var regV = vcard(regEnt);
    if (r && !regV.url) { var rv = vcard(findRole(r, 'registrar')[0]); regV.url = rv.url; }
    var ianaId = '';
    (regEnt && regEnt.publicIds || []).forEach(function (p) { if (/iana/i.test(p.type)) ianaId = p.identifier; });
    var abuse = findRole(d, 'abuse').concat(r ? findRole(r, 'abuse') : []).map(vcard)
      .filter(function (v) { return v.email.length || v.tel.length; })[0];
    var registrant = (r ? findRole(r, 'registrant') : []).concat(findRole(d, 'registrant')).map(vcard)[0];

    // Summary badges
    var badges = '';
    var hold = statuses.some(function (s) { return /hold/i.test(normStatus(s)); });
    var pend = statuses.some(function (s) { return /pending delete|redemption/i.test(normStatus(s)); });
    if (pend) badges += badge('Being deleted', 'err');
    else if (hold) badges += badge('On hold — not in DNS', 'err');
    else badges += badge('Registered', 'ok');
    if (expires) {
      var left = daysFrom(expires);
      badges += left < 0 ? badge('Expired ' + span(left) + ' ago', 'err')
        : badge('Expires in ' + span(left), left <= 30 ? 'warn' : left <= 90 ? 'warn' : 'mute');
    }
    if (d.secureDNS && d.secureDNS.delegationSigned === true) badges += badge('DNSSEC', 'ok');
    if (statuses.some(function (s) { return /transfer prohibited/.test(normStatus(s)); })) badges += badge('Transfer locked', 'mute');
    headEl.textContent = name;
    badgesEl.innerHTML = badges;

    var statusHtml = statuses.length ? '<div class="wh-status-list">' + statuses.map(function (s) {
      var n = normStatus(s);
      return '<div class="wh-status"><code>' + esc(camel(s)) + '</code>' + (STATUS[n] ? '<span>' + esc(STATUS[n]) + '</span>' : '') + '</div>';
    }).join('') + '</div>' : '<span class="net-muted" style="margin:0">None reported</span>';

    var ns = (d.nameservers || []).map(function (n) { return String(n.ldhName || n.unicodeName || '').toLowerCase().replace(/\.$/, ''); }).filter(Boolean);
    var dnssec;
    if (d.secureDNS && d.secureDNS.delegationSigned === true) {
      var ds = (d.secureDNS.dsData || []).map(function (x) { return 'key tag ' + x.keyTag + ', algorithm ' + x.algorithm; });
      dnssec = 'Signed' + (ds.length ? '<small>' + esc(ds.join(' · ')) + '</small>' : '');
    } else if (d.secureDNS && d.secureDNS.delegationSigned === false) {
      dnssec = 'Not signed<small>No DS record at the registry, so DNS answers for this domain are not validated.</small>';
    } else dnssec = '<span style="color:var(--muted)">Not reported</span>';

    var regHtml = regV.fn || regV.org ? esc(regV.org || regV.fn) : '<span style="color:var(--muted)">Not reported</span>';
    var regSub = [];
    if (ianaId) regSub.push('IANA ID ' + esc(ianaId));
    if (safeUrl(regV.url)) regSub.push('<a href="' + esc(regV.url) + '" target="_blank" rel="noopener nofollow">' + esc(hostOf(regV.url)) + '</a>');
    if (regSub.length) regHtml += '<small>' + regSub.join(' · ') + '</small>';

    var regtHtml = '';
    if (registrant) {
      var label = registrant.org || registrant.fn;
      if (!label || isRedacted(label)) {
        regtHtml = '<span style="color:var(--muted)">Redacted for privacy</span>' + (registrant.country ? '<small>Country: ' + esc(registrant.country) + '</small>' : '');
      } else regtHtml = contactHtml(registrant);
    } else regtHtml = '<span style="color:var(--muted)">Not published</span><small>Normal since the GDPR — see below.</small>';

    var sources = '<a href="' + esc(safeUrl(reg.url)) + '" target="_blank" rel="noopener nofollow">' + esc(hostOf(reg.url)) + '</a> (registry)';
    if (rr) {
      sources += rr.ok ? '<br><a href="' + esc(safeUrl(rr.url)) + '" target="_blank" rel="noopener nofollow">' + esc(hostOf(rr.url)) + '</a> (registrar)'
        : '<small>The registrar\'s RDAP server (' + esc(hostOf(rr.url)) + ') ' + (rr.status ? 'answered HTTP ' + rr.status : 'does not allow browser requests') + ', so only registry data is shown.</small>';
    }

    gridEl.innerHTML =
      block('Registration', [
        row('Registrar', regHtml, regV.org || regV.fn),
        dateRow('Registered', registered),
        dateRow('Expires', expires),
        dateRow('Last changed', changed),
        row('Status', statusHtml)
      ]) +
      block('Technical & contacts', [
        row('Nameservers', ns.length ? '<span class="wh-ns">' + ns.map(esc).join('<br>') + '</span>' : '<span style="color:var(--muted)">None</span>', ns.join('\n')),
        row('DNSSEC', dnssec),
        row('Abuse contact', abuse ? contactHtml(abuse) : '<span style="color:var(--muted)">Not listed</span>', abuse ? abuse.email[0] || abuse.tel[0] : ''),
        row('Registrant', regtHtml),
        row('Source', sources)
      ]);

    rawEl.innerHTML = rawBlock('Registry', reg.url, d) + (r ? rawBlock('Registrar', rr.url, r) : '');
  }

  /* ---------- IP / ASN result ---------- */
  function renderNumber(q, reg) {
    var d = reg.data;
    var ev = eventsOf(d);
    var org = findRole(d, 'registrant').map(vcard)[0] || findRole(d, 'administrative').map(vcard)[0];
    var abuse = findRole(d, 'abuse').map(vcard).filter(function (v) { return v.email.length || v.tel.length; })[0];
    var rir = (d.port43 || hostOf(reg.url)).replace(/^whois\./, '').replace(/^rdap\.(db\.)?/, '');
    var rows = [];

    if (q.type === 'ip') {
      var cidrs = (d.cidr0_cidrs || []).map(function (c) { return (c.v4prefix || c.v6prefix) + '/' + c.length; });
      headEl.textContent = cidrs[0] || (d.startAddress + ' – ' + d.endAddress);
      rows = [
        row('Looked up', esc(q.value), q.value, true),
        d.startAddress ? row('Range', esc(d.startAddress) + ' – ' + esc(d.endAddress), d.startAddress + ' - ' + d.endAddress, true) : '',
        cidrs.length ? row('CIDR', esc(cidrs.join(', ')), cidrs.join(', '), true) : '',
        d.name ? row('Network name', esc(d.name), d.name, true) : '',
        d.handle ? row('Handle', esc(d.handle), d.handle, true) : '',
        d.type ? row('Type', esc(d.type)) : '',
        d.parentHandle ? row('Parent', esc(d.parentHandle), d.parentHandle, true) : ''
      ];
    } else {
      var range = d.startAutnum && d.endAutnum && d.startAutnum !== d.endAutnum ? 'AS' + d.startAutnum + ' – AS' + d.endAutnum : 'AS' + q.value;
      headEl.textContent = 'AS' + q.value + (d.name ? ' · ' + d.name : '');
      rows = [
        row('AS number', esc(range), 'AS' + q.value, true),
        d.name ? row('Name', esc(d.name), d.name, true) : '',
        d.handle ? row('Handle', esc(d.handle), d.handle, true) : '',
        d.type ? row('Type', esc(d.type)) : ''
      ];
    }
    var country = d.country || (org && org.country) || '';
    badgesEl.innerHTML = badge(rir.toUpperCase().replace(/\..*$/, ''), 'mute') + (country ? badge(country, 'mute') : '') +
      (d.status && d.status.length ? d.status.map(function (s) { return badge(s, /active|allocated|assigned/i.test(s) ? 'ok' : 'mute'); }).join('') : '');

    var remarks = (d.remarks || []).map(function (r) { return (r.description || []).filter(function (x) { return !/^[\s=*#-]*$/.test(x); }).join(' '); }).filter(Boolean).slice(0, 2);

    gridEl.innerHTML =
      block(q.type === 'ip' ? 'Network' : 'Autonomous system', rows.concat([
        country ? row('Country', esc(country), country) : ''
      ])) +
      block('Organisation & dates', [
        row('Organisation', org ? contactHtml(org) : '<span style="color:var(--muted)">Not listed</span>', org ? org.org || org.fn : ''),
        row('Abuse contact', abuse ? contactHtml(abuse) : '<span style="color:var(--muted)">Not listed</span>', abuse ? abuse.email[0] || abuse.tel[0] : ''),
        dateRow('Registered', ev.registration),
        dateRow('Last changed', ev['last changed']),
        remarks.length ? row('Remarks', esc(remarks.join(' — ').slice(0, 400))) : '',
        row('Source', '<a href="' + esc(safeUrl(reg.url)) + '" target="_blank" rel="noopener nofollow">' + esc(hostOf(reg.url)) + '</a>')
      ]);
    rawEl.innerHTML = rawBlock('Registry', reg.url, d);
  }

  /* ---------- Lookup flow ---------- */
  var runId = 0;

  function noRdap(tld) {
    showError('<strong>No RDAP server for .' + esc(tld) + '.</strong> The registry that runs this ending has not published one, ' +
      'so its records can only be read with classic WHOIS or on the registry\'s own website. ' +
      '<a href="https://www.iana.org/domains/root/db/' + encodeURIComponent(tld) + '.html" target="_blank" rel="noopener" style="color:var(--brand)">See the .' + esc(tld) +
      ' registry at IANA</a> for its WHOIS server and website.');
  }

  function lookupDomain(q, id) {
    var tld = q.value.split('.').pop();
    setStatus('Finding the registry for .' + tld + '…');
    return domainBase(q.value).then(function (base) {
      if (id !== runId) return;
      // Candidates: the name as typed, then with leading labels removed.
      var labels = q.value.split('.');
      var cands = [];
      for (var i = 0; i <= labels.length - 2 && cands.length < 4; i++) cands.push(labels.slice(i).join('.'));
      var useFallback = !base;   // null (bootstrap failed) or '' (TLD not listed)

      function tryNext(k) {
        if (k >= cands.length) return null;
        var url = useFallback ? 'https://rdap.org/domain/' + cands[k] : base + 'domain/' + cands[k];
        setStatus('Asking ' + hostOf(url) + ' about ' + cands[k] + '…');
        return fetchJson(url).then(function (res) {
          if (id !== runId) return null;
          if (res.ok && res.data && res.data.objectClassName === 'domain') return res;
          if (res.status === 404 && k + 1 < cands.length) return tryNext(k + 1);
          res.cand = cands[k];
          return res;
        });
      }

      return Promise.resolve(tryNext(0)).then(function (res) {
        if (id !== runId || !res) return;
        if (!(res.ok && res.data && res.data.objectClassName === 'domain')) {
          setStatus('');
          if (useFallback && (res.status === 404 || res.status === 0) && base === '') return noRdap(tld);
          if (res.status === 404) {
            return showError('<strong>' + esc(res.cand || q.value) + ' is not registered</strong> — the .' + esc(tld) +
              ' registry has no record of it. It may be available to register.');
          }
          return showError('The registry server (' + esc(hostOf(res.url)) + ') ' +
            (res.status ? 'answered HTTP ' + res.status : res.error === 'timed out' ? 'did not answer in time' : 'could not be reached from your browser') +
            '. Try again in a moment.');
        }
        var related = relatedLink(res.data);
        if (!related || hostOf(related) === hostOf(res.url)) return finishDomain(q, res, null, id);
        setStatus('Asking the registrar (' + hostOf(related) + ')…');
        return fetchJson(related).then(function (rr) {
          if (id !== runId) return;
          finishDomain(q, res, rr, id);
        });
      });
    });
  }

  function finishDomain(q, res, rr, id) {
    if (id !== runId) return;
    setStatus('');
    renderDomain(q, res, rr && rr.data && rr.data.objectClassName === 'domain' ? rr : (rr ? { ok: false, status: rr.status, url: rr.url } : null));
    result.hidden = false;
  }

  function lookupNumber(q, id) {
    setStatus('Finding the regional registry…');
    var baseP = q.type === 'ip' ? ipBase(q) : asnBase(+q.value);
    return baseP.then(function (base) {
      if (id !== runId) return;
      var path = (q.type === 'ip' ? 'ip/' : 'autnum/') + q.value;
      var url = base ? base + path : 'https://rdap.org/' + path;
      setStatus('Asking ' + hostOf(url) + '…');
      return fetchJson(url).then(function (res) {
        if (id !== runId) return;
        setStatus('');
        if (!res.ok || !res.data || !res.data.objectClassName) {
          if (res.status === 404) {
            return showError(q.type === 'ip'
              ? '<strong>No registration found for ' + esc(q.value) + '.</strong> Private, reserved and documentation ranges (such as 10.0.0.0/8 or 192.168.0.0/16) are not registered to anyone.'
              : '<strong>AS' + esc(q.value) + ' is not assigned</strong> by any regional internet registry.');
          }
          return showError('The registry server (' + esc(hostOf(res.url)) + ') ' +
            (res.status ? 'answered HTTP ' + res.status : 'could not be reached from your browser') + '. Try again in a moment.');
        }
        renderNumber(q, res);
        result.hidden = false;
      });
    });
  }

  function run(raw) {
    var q = classify(raw);
    var id = ++runId;
    clearError();
    result.hidden = true;
    if (q.error) { setStatus(''); showError(esc(q.error)); return; }
    goBtn.disabled = true;
    try {
      var u = new URL(location.href);
      u.searchParams.set('q', raw.trim());
      history.replaceState(null, '', u);
    } catch (e) { /* ignore */ }
    var p = q.type === 'domain' ? lookupDomain(q, id) : lookupNumber(q, id);
    Promise.resolve(p).catch(function (err) {
      if (id !== runId) return;
      setStatus('');
      showError('Something went wrong reading the response: ' + esc(err && err.message || err));
    }).then(function () { if (id === runId) goBtn.disabled = false; });
  }

  /* ---------- Copy ---------- */
  function showToast(msg) {
    if (!toast) return;
    toastText.textContent = msg;
    toast.classList.add('show');
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(function () { toast.classList.remove('show'); }, 1600);
  }
  function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '-1000px';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy')); }
      catch (e) { reject(e); } finally { document.body.removeChild(ta); }
    });
  }
  result.addEventListener('click', function (e) {
    var b = e.target.closest('.net-copy, [data-copy-raw]');
    if (!b) return;
    var text = b.hasAttribute('data-copy-raw') ? b.closest('.net-raw').querySelector('pre').textContent : b.getAttribute('data-copy');
    writeClipboard(text).then(function () {
      showToast(b.hasAttribute('data-copy-raw') ? 'Copied JSON' : 'Copied ' + (b.getAttribute('aria-label') || '').replace(/^Copy /, '').toLowerCase());
      b.classList.add('copied');
      window.setTimeout(function () { b.classList.remove('copied'); }, 1200);
    }).catch(function () { showToast('Copy failed'); });
  });

  /* ---------- Wiring ---------- */
  form.addEventListener('submit', function (e) { e.preventDefault(); run(input.value); });
  input.addEventListener('input', function () { clearBtn.hidden = !input.value; });
  clearBtn.addEventListener('click', function () { input.value = ''; clearBtn.hidden = true; input.focus(); });
  document.querySelectorAll('.net-chip[data-ex]').forEach(function (c) {
    c.addEventListener('click', function () {
      input.value = c.getAttribute('data-ex');
      clearBtn.hidden = false;
      run(input.value);
    });
  });

  try {
    var initial = new URL(location.href).searchParams.get('q');
    if (initial) { input.value = initial; clearBtn.hidden = false; run(initial); }
  } catch (e) { /* ignore */ }
})();
