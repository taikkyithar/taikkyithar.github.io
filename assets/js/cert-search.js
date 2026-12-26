/* =============================================================
   SSL Certificate Checker — Certificate Transparency search

   A browser cannot open a TLS socket, so this reads the public CT
   logs through two free services, both CORS `*`:

     • crt.sh        https://crt.sh/?q=<domain>&output=json
                     Full history including expired certificates.
                     Often slow, 502s or times out → timeout + 1 retry.
     • Cert Spotter  https://api.certspotter.com/v1/issuances?…
                     Fast, but only unexpired certificates and about
                     10 lookups per hour per IP without a key (429).

   "Auto" tries crt.sh and falls back to Cert Spotter. Everything the
   logs return (names, issuer strings) is escaped before rendering.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var form       = $('#crtForm');
  var input      = $('#crtInput');
  var goBtn      = $('#crtGo');
  var sourceSel  = $('#crtSource');
  var subsBox    = $('#crtSubs');
  var errorBox   = $('#crtError');
  var statusEl   = $('#crtStatus');
  var statusText = $('#crtStatusText');
  var out        = $('#crtOut');
  var srcEl      = $('#crtSrc');
  var latestTtl  = $('#crtLatestTitle');
  var latestEl   = $('#crtLatest');
  var labsLink   = $('#crtLabs');
  var issuersBlk = $('#crtIssuersBlock');
  var issuersEl  = $('#crtIssuers');
  var histEl     = $('#crtHist');
  var histCount  = $('#crtHistCount');
  var histMore   = $('#crtHistMore');
  var pageMore   = $('#crtPageMore');
  var subsBlock  = $('#crtSubsBlock');
  var subList    = $('#crtSubList');
  var subCount   = $('#crtSubCount');
  var subMore    = $('#crtSubMore');
  var subCopy    = $('#crtSubCopy');
  var subDl      = $('#crtSubDl');
  var toast      = $('#toast');
  var toastText  = $('#toastText');

  if (!form || !input) return;

  var HIST_STEP = 25, SUB_STEP = 200;
  var CRTSH_TIMEOUT = 25000, CS_TIMEOUT = 20000;
  var seq = 0;
  var state = null;   // { domain, source, certs, subs, histShown, subShown, csAfter, csSubs }

  /* ---------- Helpers ---------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function showError(msg) { errorBox.innerHTML = msg; errorBox.classList.add('show'); }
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
  function fmtDate(d) { return d ? d.toISOString().slice(0, 10) : '—'; }
  function fmtFull(d) { return d ? d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : '—'; }
  function daysBetween(a, b) { return Math.floor((b - a) / 86400000); }
  function sleep(ms) { return new Promise(function (r) { window.setTimeout(r, ms); }); }

  /* ---------- Input ---------- */

  function cleanDomain(raw) {
    var s = String(raw || '').trim().toLowerCase();
    if (!s) return '';
    s = s.replace(/^\*\./, '');
    if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = 'http://' + s;
    var host;
    try { host = new URL(s).hostname; } catch (e) { return null; }
    host = host.replace(/\.$/, '').replace(/^\*\./, '').replace(/^%2a\./, '');
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.indexOf(':') > -1 || host.charAt(0) === '[') return 'ip';
    if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(host)) return null;
    return host;
  }

  /* ---------- Fetching ---------- */

  function fetchJson(url, timeout) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = window.setTimeout(function () { if (ctrl) ctrl.abort(); }, timeout);
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(function (r) {
        window.clearTimeout(timer);
        if (r.status === 429) { var e = new Error('rate limited'); e.code = 429; throw e; }
        if (!r.ok) { var e2 = new Error('HTTP ' + r.status); e2.code = r.status; throw e2; }
        return r.text();
      }, function (err) {
        window.clearTimeout(timer);
        var e = new Error(err && err.name === 'AbortError' ? 'timed out' : 'no response');
        e.code = err && err.name === 'AbortError' ? 'timeout' : 'network';
        throw e;
      })
      .then(function (text) {
        try { return JSON.parse(text); }
        catch (e) { var e3 = new Error('unexpected response'); e3.code = 'parse'; throw e3; }
      });
  }

  function parseIssuer(dn) {
    var o = (/(?:^|,\s*)O="?([^",]+(?:\\,[^",]+)*)"?/.exec(dn || '') || [])[1] || '';
    var cn = (/(?:^|,\s*)CN="?([^",]+)"?/.exec(dn || '') || [])[1] || '';
    return { o: o.replace(/\\/g, ''), cn: cn, dn: dn || '' };
  }

  function crtsh(domain, subs, mine) {
    var q = subs ? '%.' + domain : domain;
    var url = 'https://crt.sh/?q=' + encodeURIComponent(q) + '&output=json';
    function attempt(n) {
      if (mine !== seq) return Promise.reject(new Error('stale'));
      setStatus(n ? 'crt.sh did not answer — retrying…' : 'Searching crt.sh… (it can take up to 30 seconds)');
      return fetchJson(url, CRTSH_TIMEOUT).catch(function (e) {
        if (n === 0 && e.code !== 404 && e.code !== 'parse' && mine === seq) return sleep(1500).then(function () { return attempt(1); });
        throw e;
      });
    }
    return attempt(0).then(function (rows) {
      if (!Array.isArray(rows)) throw new Error('unexpected response');
      var seen = {}, certs = [];
      rows.forEach(function (r) {
        var key = (r.serial_number || r.id) + '/' + r.issuer_ca_id;
        if (seen[key]) return;
        seen[key] = true;
        var names = String(r.name_value || '').split(/\s+/);
        if (r.common_name) names.push(r.common_name);
        var iss = parseIssuer(r.issuer_name);
        certs.push({
          id: r.id,
          names: uniq(names),
          issuer: iss.o || iss.cn || 'Unknown issuer',
          issuerCn: iss.cn,
          issuerDn: iss.dn,
          notBefore: parseUtc(r.not_before),
          notAfter: parseUtc(r.not_after),
          serial: r.serial_number || '',
          revoked: null,
          link: 'https://crt.sh/?id=' + encodeURIComponent(r.id)
        });
      });
      return { source: 'crt.sh', certs: certs, complete: true };
    });
  }

  function certspotter(domain, subs, after, mine) {
    var url = 'https://api.certspotter.com/v1/issuances?domain=' + encodeURIComponent(domain) +
      '&include_subdomains=' + (subs ? 'true' : 'false') + '&expand=dns_names&expand=issuer' +
      (after ? '&after=' + encodeURIComponent(after) : '');
    if (mine !== seq) return Promise.reject(new Error('stale'));
    setStatus('Searching Cert Spotter…');
    return fetchJson(url, CS_TIMEOUT).then(function (rows) {
      if (!Array.isArray(rows)) throw new Error('unexpected response');
      var seen = {}, certs = [], last = '';
      rows.forEach(function (r) {
        last = r.id;
        var key = r.tbs_sha256 || r.cert_sha256 || r.id;
        if (seen[key]) return;
        seen[key] = true;
        var iss = r.issuer || {};
        var dn = parseIssuer(iss.name || '');
        certs.push({
          id: r.id,
          names: uniq(r.dns_names || []),
          issuer: iss.friendly_name || dn.o || dn.cn || 'Unknown issuer',
          issuerCn: dn.cn,
          issuerDn: iss.name || '',
          notBefore: parseUtc(r.not_before),
          notAfter: parseUtc(r.not_after),
          serial: '',
          revoked: typeof r.revoked === 'boolean' ? r.revoked : null,
          link: r.cert_sha256 ? 'https://crt.sh/?sha256=' + encodeURIComponent(r.cert_sha256) : ''
        });
      });
      return { source: 'Cert Spotter', certs: certs, complete: false, after: rows.length ? last : '' };
    });
  }

  function parseUtc(s) {
    if (!s) return null;
    var d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');
    return isNaN(d) ? null : d;
  }
  function uniq(list) {
    var seen = {}, out = [];
    list.forEach(function (n) {
      n = String(n || '').trim().toLowerCase();
      if (n && !seen[n]) { seen[n] = true; out.push(n); }
    });
    return out;
  }

  function why(e, name) {
    if (!e) return name + ' failed';
    if (e.code === 429) return name + ' is rate-limiting this IP (about 10 lookups an hour without an API key)';
    if (e.code === 'timeout') return name + ' timed out';
    if (e.code === 'network') return name + ' did not respond (overloaded or blocked)';
    if (typeof e.code === 'number') return name + ' answered HTTP ' + e.code;
    return name + ': ' + e.message;
  }

  /* ---------- Lookup ---------- */

  function setStatus(t) { statusText.textContent = t; statusEl.hidden = false; }
  function setBusy(on) { goBtn.classList.toggle('is-busy', on); if (!on) statusEl.hidden = true; }

  function lookup(domain) {
    var mine = ++seq;
    var subs = subsBox.checked;
    var mode = sourceSel.value;
    clearError();
    out.hidden = true;
    setBusy(true);

    var p;
    var errs = [];
    if (mode === 'certspotter') {
      p = certspotter(domain, subs, '', mine);
    } else if (mode === 'crtsh') {
      p = crtsh(domain, subs, mine);
    } else {
      p = crtsh(domain, subs, mine).catch(function (e) {
        if (e.message === 'stale') throw e;
        errs.push(why(e, 'crt.sh'));
        return certspotter(domain, subs, '', mine);
      });
    }

    p.then(function (res) {
      if (mine !== seq) return;
      setBusy(false);
      state = {
        domain: domain, subs: subs, source: res.source, complete: res.complete,
        certs: res.certs, csAfter: res.after || '', histShown: HIST_STEP, subShown: SUB_STEP,
        note: errs.length ? errs[0] + ', so Cert Spotter was used instead.' : ''
      };
      if (!res.certs.length) {
        showError('No certificates found for <strong>' + esc(domain) + '</strong> in ' + esc(res.source) + '.' +
          (res.complete ? ' The domain may never have had a publicly trusted certificate, or it may use a different name.'
                        : ' Cert Spotter only lists unexpired certificates — try crt.sh for the full history.'));
        return;
      }
      render();
      try {
        var u = new URL(window.location.href);
        u.searchParams.set('domain', domain);
        window.history.replaceState(null, '', u.pathname + u.search + u.hash);
      } catch (e) { /* ignore */ }
    }).catch(function (e) {
      if (mine !== seq || e.message === 'stale') return;
      setBusy(false);
      errs.push(why(e, mode === 'crtsh' ? 'crt.sh' : 'Cert Spotter'));
      showError('Could not get results: ' + esc(errs.join('; ')) + '. These free services are sometimes overloaded — wait a minute and try again' +
        (mode !== 'auto' ? ', or switch the source to Auto.' : '.'));
    });
  }

  /* ---------- Render ---------- */

  function covers(c, domain) {
    var parent = domain.split('.').slice(1).join('.');
    return c.names.some(function (n) { return n === domain || (n === '*.' + parent && parent.indexOf('.') > -1); });
  }

  function statusOf(c, now) {
    if (c.revoked) return { cls: 'bad', text: 'Revoked' };
    if (!c.notAfter) return { cls: '', text: '?' };
    var d = (c.notAfter - now) / 86400000;
    if (d < 0) return { cls: 'bad', text: 'Expired' };
    if (c.notBefore && c.notBefore > now) return { cls: 'warn', text: 'Not yet valid' };
    if (d <= 7) return { cls: 'bad', text: 'Expiring' };
    if (d <= 30) return { cls: 'warn', text: 'Renew soon' };
    return { cls: 'ok', text: 'Valid' };
  }

  function namesHtml(names, domain, max) {
    var shown = names.slice(0, max);
    return '<span class="sec-chips">' + shown.map(function (n) {
      var wild = n.indexOf('*.') === 0;
      return '<span class="sec-chip' + (wild ? ' is-wild' : '') + '">' + esc(n) + '</span>';
    }).join('') + (names.length > max ? '<span class="sec-chip">+' + (names.length - max) + ' more</span>' : '') + '</span>';
  }

  function render() {
    var s = state, now = new Date();
    var certs = s.certs.slice().sort(function (a, b) { return (b.notBefore || 0) - (a.notBefore || 0); });
    s.sorted = certs;

    srcEl.textContent = 'source: ' + s.source + (s.complete ? ' · full history' : ' · unexpired only');
    labsLink.href = 'https://www.ssllabs.com/ssltest/analyze.html?d=' + encodeURIComponent(s.domain) + '&hideResults=on';

    // Latest certificate covering the exact name (fallback: newest overall)
    var cov = certs.filter(function (c) { return covers(c, s.domain); });
    var latest = cov[0] || certs[0];
    var validCov = cov.filter(function (c) { return c.notAfter > now && (!c.notBefore || c.notBefore <= now) && !c.revoked; });
    latestTtl.textContent = cov.length ? 'Latest certificate for ' + s.domain : 'Newest certificate found';

    var st = statusOf(latest, now);
    var days = latest.notAfter ? daysBetween(now, latest.notAfter) : null;
    var life = latest.notBefore && latest.notAfter ? daysBetween(latest.notBefore, latest.notAfter) : null;
    var used = life ? Math.min(100, Math.max(0, (now - latest.notBefore) / (latest.notAfter - latest.notBefore) * 100)) : 0;
    var renewHint = '';
    if (latest.notAfter > now && days <= 14 && cov[0] === latest) renewHint = 'This is the newest certificate in the logs and it expires within two weeks. If it renews automatically, a newer one should have appeared by now — renewal may be failing.';
    else if (st.cls === 'warn' && days > 14) renewHint = 'Auto-renewed certificates (Let’s Encrypt and others) are usually replaced about 30 days before expiry, so this is normal for them.';
    if (days !== null && days < 0 && cov[0] === latest) renewHint = 'The newest certificate in the logs for this name has expired. Unless the site uses a certificate that is not publicly logged, visitors will see a security warning.';

    var left = '<div class="sec-card">' +
      '<div class="sec-card-head"><strong>Days left</strong><span class="sec-pill ' + st.cls + '">' + esc(st.text) + '</span></div>' +
      '<div class="crt-days t-' + (st.cls || 'muted') + '">' + (days === null ? '—' : esc(days < 0 ? Math.abs(days) : days)) +
        '<small>' + (days === null ? '' : days < 0 ? 'days ago' : 'days') + '</small></div>' +
      '<div class="crt-life"><span class="sec-bar ' + (st.cls === 'ok' ? '' : st.cls) + '"><i style="width:' + used.toFixed(1) + '%"></i></span></div>' +
      '<p style="margin-top:.6rem;">' + esc(fmtFull(latest.notBefore)) + ' →<br>' + esc(fmtFull(latest.notAfter)) + (life ? ' · ' + life + '-day lifetime' : '') + '</p>' +
      '</div>';

    var kv = '<dl class="sec-kv">' +
      '<dt>Issuer</dt><dd>' + esc(latest.issuer) + (latest.issuerCn && latest.issuerCn !== latest.issuer ? ' <small>· ' + esc(latest.issuerCn) + '</small>' : '') + '</dd>' +
      '<dt>Names (SANs)</dt><dd>' + namesHtml(latest.names, s.domain, 12) + '</dd>' +
      (latest.serial ? '<dt>Serial</dt><dd class="mono">' + esc(latest.serial) + '</dd>' : '') +
      '<dt>Valid now</dt><dd>' + validCov.length + ' certificate' + (validCov.length === 1 ? '' : 's') + ' for ' + esc(s.domain) + '</dd>' +
      (latest.link ? '<dt>Details</dt><dd><a href="' + esc(latest.link) + '" rel="noopener" target="_blank">View on crt.sh</a></dd>' : '') +
      '</dl>';

    latestEl.innerHTML = '<div class="sec-grid2">' + left + '<div>' + kv + '</div></div>' +
      (renewHint ? '<p class="sec-note">' + esc(renewHint) + '</p>' : '') +
      (!cov.length ? '<p class="sec-note">No certificate names <strong>' + esc(s.domain) + '</strong> itself (or a matching wildcard), so this is the newest certificate for one of its subdomains.</p>' : '') +
      (s.note ? '<p class="sec-note">' + esc(s.note) + '</p>' : '');

    // Issuers
    var counts = {};
    certs.forEach(function (c) { counts[c.issuer] = (counts[c.issuer] || 0) + 1; });
    var iss = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    issuersBlk.hidden = !iss.length;
    issuersEl.innerHTML = iss.map(function (k) { return '<span class="sec-chip">' + esc(k) + ' <b>×' + counts[k] + '</b></span>'; }).join('');

    renderHistory();
    renderSubs();
    out.hidden = false;
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderHistory() {
    var s = state, now = new Date();
    var rows = s.sorted.slice(0, s.histShown);
    histCount.textContent = s.sorted.length + ' certificate' + (s.sorted.length === 1 ? '' : 's');
    histEl.innerHTML = rows.map(function (c) {
      var st = statusOf(c, now);
      return '<tr><td class="mono nowrap" data-l="Issued">' + (c.link ? '<a href="' + esc(c.link) + '" rel="noopener" target="_blank">' + esc(fmtDate(c.notBefore)) + '</a>' : esc(fmtDate(c.notBefore))) + '</td>' +
        '<td class="mono nowrap" data-l="Expires">' + esc(fmtDate(c.notAfter)) + '</td>' +
        '<td data-l="Issuer">' + esc(c.issuer) + (c.issuerCn && c.issuerCn !== c.issuer ? '<small>' + esc(c.issuerCn) + '</small>' : '') + '</td>' +
        '<td data-l="Names">' + namesHtml(c.names, s.domain, 4) + '</td>' +
        '<td><span class="sec-pill ' + st.cls + '">' + esc(st.text) + '</span></td></tr>';
    }).join('');
    histMore.hidden = s.sorted.length <= s.histShown;
    histMore.textContent = 'Show all ' + s.sorted.length;
    pageMore.hidden = !(s.source === 'Cert Spotter' && s.csAfter && s.certs.length >= 10);
  }

  function subdomains() {
    var s = state, seen = {}, list = [];
    s.certs.forEach(function (c) {
      c.names.forEach(function (n) {
        n = n.replace(/^\*\./, '');
        if ((n === s.domain || n.slice(-(s.domain.length + 1)) === '.' + s.domain) && !seen[n] && !/[\s*@]/.test(n)) { seen[n] = true; list.push(n); }
      });
    });
    // Sort by label order from the right, so siblings group together.
    return list.sort(function (a, b) {
      var x = a.split('.').reverse().join('.'), y = b.split('.').reverse().join('.');
      return x < y ? -1 : x > y ? 1 : 0;
    });
  }

  function renderSubs() {
    var s = state;
    var list = subdomains();
    s.subList = list;
    subCount.textContent = list.length + ' unique name' + (list.length === 1 ? '' : 's');
    subList.innerHTML = list.slice(0, s.subShown).map(function (n) {
      var head = n === s.domain ? n : n.slice(0, n.length - s.domain.length - 1);
      return '<span class="sec-chip">' + (n === s.domain ? '<b>' + esc(n) + '</b>' : esc(head) + '<span class="t-muted">.' + esc(s.domain) + '</span>') + '</span>';
    }).join('');
    subMore.hidden = list.length <= s.subShown;
    subMore.textContent = 'Show all ' + list.length;
    subsBlock.hidden = !list.length;
  }

  /* ---------- Wiring ---------- */

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var d = cleanDomain(input.value);
    if (d === 'ip') { showError('Certificate Transparency logs are indexed by domain name, not IP address. Enter a hostname such as example.com.'); return; }
    if (!d) { showError('Enter a domain name, such as <strong>example.com</strong>.'); input.focus(); return; }
    input.value = d;
    lookup(d);
  });
  input.addEventListener('input', clearError);

  histMore.addEventListener('click', function () { state.histShown = Infinity; renderHistory(); });
  subMore.addEventListener('click', function () { state.subShown = Infinity; renderSubs(); });

  pageMore.addEventListener('click', function () {
    var s = state, mine = seq;
    pageMore.classList.add('is-busy');
    certspotter(s.domain, s.subs, s.csAfter, mine).then(function (res) {
      if (mine !== seq) return;
      statusEl.hidden = true;
      pageMore.classList.remove('is-busy');
      var have = {};
      s.certs.forEach(function (c) { have[c.id] = true; });
      res.certs.forEach(function (c) { if (!have[c.id]) s.certs.push(c); });
      s.csAfter = res.certs.length ? res.after : '';
      s.sorted = s.certs.slice().sort(function (a, b) { return (b.notBefore || 0) - (a.notBefore || 0); });
      renderHistory();
      renderSubs();
      showToast(res.certs.length ? 'Loaded ' + res.certs.length + ' more' : 'No more certificates');
    }).catch(function (e) {
      statusEl.hidden = true;
      pageMore.classList.remove('is-busy');
      showToast(e.code === 429 ? 'Cert Spotter rate limit reached — try later' : 'Could not load more');
    });
  });

  subCopy.addEventListener('click', function () {
    if (!state || !state.subList) return;
    writeClipboard(state.subList.join('\n')).then(function () {
      subCopy.classList.add('copied');
      window.setTimeout(function () { subCopy.classList.remove('copied'); }, 1400);
      showToast(state.subList.length + ' names copied');
    }).catch(function () { showToast('Copy failed'); });
  });
  subDl.addEventListener('click', function () {
    if (!state || !state.subList) return;
    var blob = new Blob([state.subList.join('\n') + '\n'], { type: 'text/plain' });
    var a = document.createElement('a'), href = URL.createObjectURL(blob);
    a.href = href; a.download = 'subdomains-' + state.domain + '.txt';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(href); }, 4000);
  });

  // Deep link: /tools/ssl-certificate-checker/?domain=example.com
  var qd = new URLSearchParams(window.location.search).get('domain');
  if (qd) {
    var d0 = cleanDomain(qd);
    if (d0 && d0 !== 'ip') { input.value = d0; lookup(d0); }
  }
})();
