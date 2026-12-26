/* =============================================================
   MAC Address Lookup — vendor (OUI) lookup and bit decoding

   Online MAC-vendor APIs do not send CORS headers, so the vendor
   list ships with the site as /assets/data/oui.txt and is fetched
   once, on the first lookup. Every lookup then runs locally.

   How the data file was built
   ---------------------------
   From the IEEE Registration Authority's public CSV registries,
   downloaded 26 December 2026:
     MA-L  https://standards-oui.ieee.org/oui/oui.csv      (24-bit)
     MA-M  https://standards-oui.ieee.org/oui28/mam.csv    (28-bit)
     MA-S  https://standards-oui.ieee.org/oui36/oui36.csv  (36-bit)
     IAB   https://standards-oui.ieee.org/iab/iab.csv      (36-bit)
   A small Node script kept the assignment and organisation name
   (whitespace collapsed; addresses dropped) and wrote:

     line 1   "OUI1 <date> <counts>"
     "=24" / "=28" / "=36" start the section for that block size.
     Each entry, sorted by prefix within its section:
       <gap from the previous prefix, base 36> TAB <vendor>
     <vendor> is '"' + a name not seen before (it takes the next
     number, counting from 0 across the whole file), or the base-36
     number of a name already seen.

   ~1.07 MB raw, ~420 KB gzipped. To refresh, re-run the script on
   new CSVs and update the date on the page.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var panel     = $('#macPanel');
  var form      = $('#macForm');
  var input     = $('#macInput');
  var pasteBtn  = $('#macPaste');
  var errorBox  = $('#macError');
  var statusBox = $('#macStatus');
  var statusTxt = $('#macStatusText');
  var one       = $('#macOne');
  var vendorEl  = $('#macVendor');
  var headEl    = $('#macHead');
  var badgesEl  = $('#macBadges');
  var gridEl    = $('#macGrid');
  var many      = $('#macMany');
  var manyTitle = $('#macManyTitle');
  var tableEl   = $('#macTable');
  var manyNote  = $('#macManyNote');
  var copyTable = $('#macCopyTable');
  var csvBtn    = $('#macCsv');
  var footEl    = $('#macFoot');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!panel || !input) return;

  var DB_URL = panel.getAttribute('data-db') || '/assets/data/oui.txt';
  var MAX_LINES = 5000;

  /* ---------- Helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function showError(msg) { errorBox.textContent = msg; errorBox.classList.add('show'); }
  function clearError() { errorBox.textContent = ''; errorBox.classList.remove('show'); }
  function setStatus(t) { if (t) { statusTxt.textContent = t; statusBox.hidden = false; } else statusBox.hidden = true; }

  /* ---------- Vendor database ---------- */
  var db = null, dbPromise = null;

  function parseDb(text) {
    var lines = text.split(/\r?\n/);
    var head = lines[0].split(' ');
    var out = { date: head[1] || '', names: [], maps: { 24: new Map(), 28: new Map(), 36: new Map() } };
    var bits = 24, prev = 0, map = out.maps[24];
    for (var i = 1; i < lines.length; i++) {
      var l = lines[i];
      if (!l) continue;
      if (l.charAt(0) === '=') { bits = +l.slice(1); map = out.maps[bits]; prev = 0; continue; }
      var t = l.indexOf('\t');
      if (t < 0 || !map) continue;
      prev += parseInt(l.slice(0, t), 36);
      var rest = l.slice(t + 1), idx;
      if (rest.charAt(0) === '"') { idx = out.names.length; out.names.push(rest.slice(1)); }
      else idx = parseInt(rest, 36);
      map.set(prev, idx);
    }
    return out;
  }

  function loadDb() {
    if (db) return Promise.resolve(db);
    if (dbPromise) return dbPromise;
    setStatus('Loading the IEEE vendor database (about 420 KB, once)…');
    dbPromise = fetch(DB_URL).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (text) {
      db = parseDb(text);
      setStatus('');
      if (db.date && footEl) {
        var c = db.maps[24].size + db.maps[28].size + db.maps[36].size;
        footEl.innerHTML = 'Vendor data: the IEEE public registry (MA-L, MA-M, MA-S and IAB blocks) as of <strong>' +
          esc(fmtDate(db.date)) + '</strong> — ' + c.toLocaleString('en') + ' blocks, loaded into your browser.';
      }
      return db;
    }).catch(function (err) {
      dbPromise = null;
      setStatus('');
      showError('Could not load the vendor database (' + (err && err.message || 'network error') + '). Check your connection and try again.');
      throw err;
    });
    return dbPromise;
  }

  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    return +m[3] + ' ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m[2] - 1] + ' ' + m[1];
  }

  // Longest-prefix match on a hex string (6–12 digits, uppercase).
  function vendorOf(hex) {
    var sizes = [36, 28, 24];
    for (var i = 0; i < sizes.length; i++) {
      var n = sizes[i] / 4;
      if (hex.length < n) continue;
      var idx = db.maps[sizes[i]].get(parseInt(hex.slice(0, n), 16));
      if (idx !== undefined) return { name: db.names[idx], bits: sizes[i], prefix: hex.slice(0, n) };
    }
    return null;
  }

  /* ---------- Parsing ---------- */
  var RE_SEP = /(^|[^0-9a-f])([0-9a-f]{1,2})([:-])([0-9a-f]{1,2})\3([0-9a-f]{1,2})\3([0-9a-f]{1,2})\3([0-9a-f]{1,2})\3([0-9a-f]{1,2})(?![0-9a-f:-])/i;
  var RE_DOT = /(^|[^0-9a-f.])([0-9a-f]{4})\.([0-9a-f]{4})\.([0-9a-f]{4})(?![0-9a-f.])/i;
  var RE_BARE = /(^|[^0-9a-f])([0-9a-f]{12})(?![0-9a-f])/i;

  function pad2(x) { return x.length === 1 ? '0' + x : x; }

  // Find a MAC address in a line. Returns uppercase hex (12 digits, or
  // 6–11 for a partial OUI when the whole line is just hex), or null.
  function extract(line) {
    var m = RE_SEP.exec(line);
    if (m) return [m[2], m[4], m[5], m[6], m[7], m[8]].map(pad2).join('').toUpperCase();
    m = RE_DOT.exec(line);
    if (m) return (m[2] + m[3] + m[4]).toUpperCase();
    m = RE_BARE.exec(line);
    if (m) return m[2].toUpperCase();
    if (/^\s*\d{1,3}(\.\d{1,3}){3}\s*$/.test(line)) return null;   // an IPv4 address, not a MAC
    var bare = line.replace(/[\s:.\-]/g, '');
    if (/^[0-9a-f]{6,12}$/i.test(bare)) return bare.toUpperCase();
    return null;
  }

  /* ---------- Decoding ---------- */
  function groups(hex) { return hex.match(/.{1,2}/g); }
  function formats(hex) {
    var g = groups(hex);
    var full = hex.length === 12;
    return {
      colon: g.join(':'),
      dash: g.join('-'),
      cisco: full ? hex.toLowerCase().match(/.{4}/g).join('.') : '',
      bare: hex,
      lower: g.join(':').toLowerCase()
    };
  }

  // Well-known special addresses / ranges.
  function special(hex) {
    if (hex === 'FFFFFFFFFFFF') return 'Broadcast — every device on the local segment';
    if (hex === '000000000000') return 'All zeros — not a real interface address';
    if (/^01005E/.test(hex) && hex.length === 12) {
      var b4 = parseInt(hex.slice(6, 8), 16);
      if (b4 < 128) {
        var ip = [parseInt(hex.slice(6, 8), 16), parseInt(hex.slice(8, 10), 16), parseInt(hex.slice(10, 12), 16)].join('.');
        return 'IPv4 multicast — carries groups 224–239.' + ip + ' (the low 23 bits of the group address)';
      }
    }
    if (/^3333/.test(hex)) return 'IPv6 multicast — the last 32 bits are the end of the IPv6 group address';
    if (hex === '0180C2000000') return 'Spanning Tree Protocol (STP) bridge group';
    if (hex === '0180C200000E') return 'LLDP — link layer neighbour discovery';
    if (hex === '0180C2000002') return 'Slow protocols (LACP link aggregation)';
    if (hex === '0180C2000001') return 'Ethernet flow control (PAUSE frames)';
    if (hex === '01000CCCCCCC') return 'Cisco CDP / VTP / DTP';
    if (hex === '01000CCCCCCD') return 'Cisco shared spanning tree (PVST+)';
    if (/^00005E0001/.test(hex)) return 'VRRP virtual router ' + parseInt(hex.slice(10, 12) || '0', 16) + ' (IPv4)';
    if (/^00005E0002/.test(hex)) return 'VRRP virtual router ' + parseInt(hex.slice(10, 12) || '0', 16) + ' (IPv6)';
    if (/^0007B4000/.test(hex)) return 'Cisco HSRP virtual router';
    return '';
  }

  function decode(hex) {
    var b0 = parseInt(hex.slice(0, 2), 16);
    var multicast = (b0 & 1) === 1;
    var local = (b0 & 2) === 2;
    var r = { hex: hex, full: hex.length === 12, b0: b0, multicast: multicast, local: local, special: special(hex) };
    if (hex === 'FFFFFFFFFFFF') { r.vendor = null; return r; }
    if (local) { r.vendor = null; return r; }
    // A multicast address lives in the block of the OUI with the I/G bit cleared.
    var lookHex = multicast ? ('0' + (b0 & 0xFE).toString(16)).slice(-2).toUpperCase() + hex.slice(2) : hex;
    r.vendor = vendorOf(lookHex);
    return r;
  }

  // Modified EUI-64 interface ID and the IPv6 link-local address SLAAC would form.
  function eui64(hex) {
    var b0 = (parseInt(hex.slice(0, 2), 16) ^ 2).toString(16);
    var h = ('0' + b0).slice(-2) + hex.slice(2, 6) + 'fffe' + hex.slice(6);
    h = h.toLowerCase();
    var g = h.match(/.{4}/g).map(function (x) { return x.replace(/^0+(?=.)/, ''); });
    return { id: g.join(':'), ll: 'fe80::' + g.join(':') };
  }

  var BLOCK = { 24: 'MA-L (large, 24-bit)', 28: 'MA-M (medium, 28-bit)', 36: 'MA-S / IAB (small, 36-bit)' };

  function typeText(d) {
    return (d.hex === 'FFFFFFFFFFFF' ? 'Broadcast' : d.multicast ? 'Multicast' : 'Unicast') + ' · ' + (d.local ? 'Local' : 'Global');
  }
  function vendorText(d) {
    if (d.hex === 'FFFFFFFFFFFF') return 'Broadcast address';
    if (d.local) return 'Locally administered (no vendor)';
    if (d.vendor) return d.vendor.name;
    return 'Not in the IEEE registry';
  }

  /* ---------- Rendering: one address ---------- */
  var COPY_ICO = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
  function row(key, html, copy, mono) {
    return '<div class="net-row"><span class="net-key">' + esc(key) + '</span><span class="net-val' + (mono ? ' mono' : '') + '">' + html + '</span>' +
      (copy ? '<button type="button" class="net-copy" data-copy="' + esc(copy) + '" aria-label="Copy ' + esc(key) + '" title="Copy">' + COPY_ICO + '</button>' : '') + '</div>';
  }
  function block(title, rows) {
    rows = rows.filter(Boolean);
    return '<div class="net-rows"><h2 class="net-h">' + esc(title) + '</h2>' + rows.join('') + '</div>';
  }
  function badge(text, tone) { return '<span class="net-badge' + (tone ? ' ' + tone : '') + '">' + esc(text) + '</span>'; }

  function octetHtml(b0) {
    var bits = ('0000000' + b0.toString(2)).slice(-8).split('');
    var cells = bits.map(function (b, i) {
      var cls = i === 7 ? ' class="ig"' : i === 6 ? ' class="ul"' : '';
      return '<b' + cls + '>' + b + '</b>';
    }).join('');
    return '<span class="mac-octet">' + cells + '</span>' +
      '<span class="mac-bitcap"><span>7</span><span>6</span><span>5</span><span>4</span><span>3</span><span>2</span><span>U/L</span><span>I/G</span></span>';
  }

  function renderOne(d) {
    var f = formats(d.hex);
    vendorEl.textContent = vendorText(d);
    vendorEl.className = 'mac-vendor' + (d.vendor ? '' : ' none');
    headEl.textContent = f.colon + (d.full ? '' : '  (first ' + d.hex.length + ' of 12 digits)');

    var b = '';
    b += d.hex === 'FFFFFFFFFFFF' ? badge('Broadcast', 'warn') : d.multicast ? badge('Multicast', 'warn') : badge('Unicast', 'ok');
    if (d.hex !== 'FFFFFFFFFFFF') b += d.local ? badge('Locally administered', 'warn') : badge('Globally unique', 'ok');
    if (d.vendor) b += badge(d.vendor.bits === 24 ? 'MA-L' : d.vendor.bits === 28 ? 'MA-M' : 'MA-S', 'mute');
    badgesEl.innerHTML = b;

    var vendorRows = [];
    if (d.vendor) {
      var pg = d.vendor.prefix;
      var pfx = d.vendor.bits === 24 ? groups(pg).join(':') : groups(pg).join(':') + ' /' + d.vendor.bits;
      vendorRows.push(row('Vendor', esc(d.vendor.name), d.vendor.name));
      vendorRows.push(row('Block', esc(pfx) + '<small>' + esc(BLOCK[d.vendor.bits]) + (d.multicast ? ' · multicast address in this vendor\'s block' : '') + '</small>', pfx.replace(/ .*/, ''), true));
    } else if (d.hex === 'FFFFFFFFFFFF') {
      vendorRows.push(row('Vendor', 'None<small>The broadcast address is reserved by the Ethernet standard and belongs to no manufacturer.</small>'));
    } else if (d.local) {
      vendorRows.push(row('Vendor', 'None — set by software' +
        '<small>The locally administered bit is on, so this address was not assigned by a manufacturer. Phones and laptops pick random addresses like this for each Wi-Fi network for privacy; virtual machines, containers and VPN adapters use them too. <a href="#random">More about random MACs</a>.</small>'));
    } else {
      vendorRows.push(row('Vendor', 'Not found' +
        '<small>No public IEEE block matches. The block may be newer than this copy of the registry, or the address may be made up or mistyped.</small>'));
    }
    if (d.special) vendorRows.push(row('Special address', esc(d.special)));
    if (d.full && !d.multicast) {
      var e = eui64(d.hex);
      vendorRows.push(row('IPv6 link-local (EUI-64)', esc(e.ll) + '<small>The address SLAAC would form from this MAC, if the device uses EUI-64 rather than random interface IDs.</small>', e.ll, true));
    }

    gridEl.innerHTML =
      block('Vendor', vendorRows) +
      block('Formats & bits', [
        row('Colons', esc(f.colon), f.colon, true),
        row('Hyphens', esc(f.dash), f.dash, true),
        f.cisco ? row('Cisco', esc(f.cisco), f.cisco, true) : '',
        row('Bare', esc(f.bare), f.bare, true),
        row('First byte', octetHtml(d.b0)),
        row('I/G bit', d.multicast ? 'Multicast<small>Bit 0 is 1: the address names a group of listeners, never a single card.</small>' : 'Unicast<small>Bit 0 is 0: the address belongs to one network interface.</small>'),
        row('U/L bit', d.local ? 'Locally administered<small>Bit 1 is 1: set by software or an administrator.</small>' : 'Globally unique<small>Bit 1 is 0: burned in by the manufacturer from an IEEE block.</small>')
      ]);

    one.hidden = false;
    many.hidden = true;
  }

  /* ---------- Rendering: many addresses ---------- */
  var lastRows = [];

  function renderMany(rows, skipped, truncated) {
    lastRows = rows;
    var found = rows.filter(function (r) { return r.d.vendor; }).length;
    manyTitle.textContent = rows.length + ' addresses · ' + found + ' with a vendor';
    tableEl.innerHTML = '<thead><tr><th>#</th><th>MAC address</th><th>Vendor</th><th>Type</th></tr></thead><tbody>' +
      rows.map(function (r, i) {
        var f = formats(r.d.hex);
        return '<tr><td class="dim">' + (i + 1) + '</td><td class="mono">' + esc(f.colon) + '</td><td class="wrap' + (r.d.vendor ? '' : ' dim') + '">' +
          esc(vendorText(r.d)) + '</td><td class="dim">' + esc(typeText(r.d)) + '</td></tr>';
      }).join('') + '</tbody>';
    var notes = [];
    if (skipped) notes.push(skipped + (skipped === 1 ? ' line had' : ' lines had') + ' no MAC address and ' + (skipped === 1 ? 'was' : 'were') + ' skipped.');
    if (truncated) notes.push('Only the first ' + MAX_LINES.toLocaleString('en') + ' lines were read.');
    manyNote.textContent = notes.join(' ');
    manyNote.hidden = !notes.length;
    many.hidden = false;
    one.hidden = true;
  }

  /* ---------- Main ---------- */
  var runId = 0;

  function update() {
    var text = input.value;
    autosize();
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); });
    var truncated = lines.length > MAX_LINES;
    if (truncated) lines = lines.slice(0, MAX_LINES);
    if (!lines.length) { clearError(); one.hidden = true; many.hidden = true; return; }

    var parsed = [], skipped = 0;
    lines.forEach(function (l) {
      var hex = extract(l);
      if (hex) parsed.push({ line: l, hex: hex }); else skipped++;
    });

    if (!parsed.length) {
      one.hidden = true; many.hidden = true;
      showError(lines.length === 1
        ? '“' + lines[0].trim().slice(0, 60) + '” is not a MAC address. Use 12 hex digits such as 00:1A:2B:3C:4D:5E, or at least the first 6.'
        : 'No MAC addresses found in those lines.');
      return;
    }
    clearError();
    var id = ++runId;
    loadDb().then(function () {
      if (id !== runId) return;
      var rows = parsed.map(function (p) { return { line: p.line, d: decode(p.hex) }; });
      if (lines.length === 1) renderOne(rows[0].d);
      else renderMany(rows, skipped, truncated);
      if (lines.length === 1) {
        try {
          var u = new URL(location.href);
          u.searchParams.set('mac', lines[0].trim());
          history.replaceState(null, '', u);
        } catch (e) { /* ignore */ }
      }
    }, function () { /* error already shown */ });
  }

  var timer = 0;
  function scheduleUpdate() { clearTimeout(timer); timer = setTimeout(update, 120); }

  function autosize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight + 2, 352) + 'px';
  }

  /* ---------- Copy / CSV ---------- */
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
  function flash(btn, msg) {
    showToast(msg);
    btn.classList.add('copied');
    window.setTimeout(function () { btn.classList.remove('copied'); }, 1200);
  }

  gridEl.addEventListener('click', function (e) {
    var b = e.target.closest('.net-copy');
    if (!b) return;
    writeClipboard(b.getAttribute('data-copy')).then(function () {
      flash(b, 'Copied ' + (b.getAttribute('aria-label') || '').replace(/^Copy /, '').toLowerCase());
    }).catch(function () { showToast('Copy failed'); });
  });

  function tableRows() {
    return lastRows.map(function (r) {
      var b = r.d.vendor ? r.d.vendor.bits : '';
      return [formats(r.d.hex).colon, vendorText(r.d), typeText(r.d), b ? 'MA-' + (b === 24 ? 'L' : b === 28 ? 'M' : 'S') : ''];
    });
  }
  copyTable.addEventListener('click', function () {
    var rows = [['mac', 'vendor', 'type', 'block']].concat(tableRows());
    writeClipboard(rows.map(function (r) { return r.join('\t'); }).join('\n'))
      .then(function () { flash(copyTable, 'Copied ' + lastRows.length + ' rows'); })
      .catch(function () { showToast('Copy failed'); });
  });
  csvBtn.addEventListener('click', function () {
    function cell(v) { v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    var rows = [['mac', 'vendor', 'type', 'block']].concat(tableRows());
    var blob = new Blob([rows.map(function (r) { return r.map(cell).join(','); }).join('\n') + '\n'], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'mac-vendors.csv';
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  });

  /* ---------- Wiring ---------- */
  input.addEventListener('input', scheduleUpdate);
  input.addEventListener('keydown', function (e) {
    // Enter on a single line submits; Shift+Enter (or a multi-line box) adds a line.
    if (e.key === 'Enter' && !e.shiftKey && input.value.indexOf('\n') < 0 && input.value.trim()) {
      e.preventDefault();
      update();
    }
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); update(); });
  pasteBtn.addEventListener('click', function () {
    if (!navigator.clipboard || !navigator.clipboard.readText) { input.focus(); showToast('Press Ctrl+V to paste'); return; }
    navigator.clipboard.readText().then(function (t) { input.value = t.trim(); update(); })
      .catch(function () { input.focus(); showToast('Press Ctrl+V to paste'); });
  });
  document.querySelectorAll('.net-chip[data-ex]').forEach(function (c) {
    c.addEventListener('click', function () { input.value = c.getAttribute('data-ex'); update(); });
  });

  try {
    var q = new URL(location.href).searchParams.get('mac');
    if (q) { input.value = q; update(); }
  } catch (e) { /* ignore */ }
})();
