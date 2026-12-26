/* =============================================================
   Subnet Calculator — IPv4 and IPv6 CIDR maths

   Everything is computed here in the browser; nothing is sent
   anywhere. IPv4 uses unsigned 32-bit integers (>>> 0). IPv6
   uses BigInt, created with BigInt(...) calls rather than `0n`
   literals so that an old browser without BigInt still parses
   this file and keeps the IPv4 calculator working.

   /31 and /32 follow RFC 3021: a /31 has two usable hosts and
   no broadcast address, a /32 is a single host.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var form      = $('#snForm');
  var input     = $('#snInput');
  var clearBtn  = $('#snClear');
  var prefixSel = $('#snPrefix');
  var errorBox  = $('#snError');
  var out       = $('#snOut');
  var headEl    = $('#snHead');
  var badgesEl  = $('#snBadges');
  var gridEl    = $('#snGrid');
  var binWrap   = $('#snBinWrap');
  var binTitle  = $('#snBinTitle');
  var bitsEl    = $('#snBits');
  var splitSel  = $('#snSplit');
  var splitWrap = $('#snSplitWrap');
  var tableEl   = $('#snTable');
  var splitNote = $('#snSplitNote');
  var copySplit = $('#snCopySplit');
  var csvSplit  = $('#snCsvSplit');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!form || !input) return;

  var HAS_BIGINT = typeof window.BigInt === 'function';
  var B = HAS_BIGINT ? window.BigInt : null;

  var MAX_ROWS = 512;      // subnets drawn in the table
  var MAX_EXPORT = 65536;  // subnets put in "Copy list" / CSV

  /* ---------- Helpers ---------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtInt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function plural(n, one, many) { return n === 1 ? one : many; }

  var COPY_ICO = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';

  /* ---------- IPv4 ---------- */
  function parseV4(s) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
    if (!m) return null;
    var n = 0;
    for (var i = 1; i <= 4; i++) {
      var o = +m[i];
      if (o > 255) return null;
      n = n * 256 + o;
    }
    return n >>> 0;
  }
  function v4str(n) {
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  }
  function maskOf(p) { return p === 0 ? 0 : (0xFFFFFFFF << (32 - p)) >>> 0; }
  // Prefix length of a contiguous mask, or -1.
  function prefixOfMask(m) {
    for (var p = 0; p <= 32; p++) if (maskOf(p) === m) return p;
    return -1;
  }
  function v4bin(n) {
    var s = (n >>> 0).toString(2);
    return '00000000000000000000000000000000'.slice(s.length) + s;
  }

  // Special-purpose ranges, most specific first (RFC 6890 and friends).
  var V4_RANGES = [
    ['255.255.255.255', 32, 'Limited broadcast', 'warn', 'RFC 919'],
    ['0.0.0.0', 8, '“This network”', 'warn', 'RFC 1122 — not a usable source or destination'],
    ['10.0.0.0', 8, 'Private', 'ok', 'RFC 1918 private range'],
    ['100.64.0.0', 10, 'Carrier-grade NAT', 'ok', 'RFC 6598 shared address space used by ISPs for CGNAT'],
    ['127.0.0.0', 8, 'Loopback', 'warn', 'RFC 1122 — always this computer'],
    ['169.254.0.0', 16, 'Link-local', 'warn', 'RFC 3927 — self-assigned when DHCP fails'],
    ['172.16.0.0', 12, 'Private', 'ok', 'RFC 1918 private range'],
    ['192.0.0.0', 24, 'IETF protocol assignments', 'warn', 'RFC 6890'],
    ['192.0.2.0', 24, 'Documentation', 'warn', 'TEST-NET-1 (RFC 5737) — for examples only'],
    ['192.31.196.0', 24, 'AS112 service', 'warn', 'RFC 7535'],
    ['192.52.193.0', 24, 'AMT relay', 'warn', 'RFC 7450'],
    ['192.88.99.0', 24, 'Deprecated 6to4 relay', 'warn', 'RFC 7526'],
    ['192.168.0.0', 16, 'Private', 'ok', 'RFC 1918 private range'],
    ['192.175.48.0', 24, 'AS112 service', 'warn', 'RFC 7534'],
    ['198.18.0.0', 15, 'Benchmarking', 'warn', 'RFC 2544 — network device testing'],
    ['198.51.100.0', 24, 'Documentation', 'warn', 'TEST-NET-2 (RFC 5737) — for examples only'],
    ['203.0.113.0', 24, 'Documentation', 'warn', 'TEST-NET-3 (RFC 5737) — for examples only'],
    ['224.0.0.0', 4, 'Multicast', 'warn', 'RFC 5771'],
    ['240.0.0.0', 4, 'Reserved', 'warn', 'RFC 1112 — reserved for future use']
  ].map(function (r) { return { net: parseV4(r[0]), p: r[1], label: r[2], tone: r[3], note: r[4], cidr: r[0] + '/' + r[1] }; });

  function classifyV4(ip) {
    for (var i = 0; i < V4_RANGES.length; i++) {
      var r = V4_RANGES[i];
      if (((ip & maskOf(r.p)) >>> 0) === r.net) return r;
    }
    return { label: 'Public', tone: '', note: 'Globally routable on the internet', cidr: '' };
  }
  function classOfV4(ip) {
    var a = ip >>> 24;
    if (a < 128) return 'A';
    if (a < 192) return 'B';
    if (a < 224) return 'C';
    if (a < 240) return 'D (multicast)';
    return 'E (reserved)';
  }
  function reverseZoneV4(net, p) {
    var oct = [(net >>> 24) & 255, (net >>> 16) & 255, (net >>> 8) & 255, net & 255];
    var whole = Math.floor(p / 8);
    var zone = oct.slice(0, whole).reverse().join('.');
    zone = (zone ? zone + '.' : '') + 'in-addr.arpa';
    return { zone: zone, exact: p % 8 === 0 };
  }

  /* ---------- IPv6 ---------- */
  function parseV6(s) {
    if (!HAS_BIGINT) return null;
    s = s.replace(/%.*$/, '');                 // drop a zone id like %eth0
    if (!/^[0-9a-fA-F:.]+$/.test(s) || s.indexOf(':') < 0) return null;
    var tail4 = null;
    var m = /^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s);
    if (m) {                                   // embedded IPv4 in the last 32 bits
      tail4 = parseV4(m[2]);
      if (tail4 === null) return null;
      s = m[1] + ((tail4 >>> 16) & 0xffff).toString(16) + ':' + (tail4 & 0xffff).toString(16);
    }
    var halves = s.split('::');
    if (halves.length > 2) return null;
    var head = halves[0] ? halves[0].split(':') : [];
    var tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
    var groups;
    if (halves.length === 2) {
      var missing = 8 - head.length - tail.length;
      if (missing < 1) return null;
      groups = head.concat(new Array(missing + 1).join('0').split(''), tail);
    } else {
      groups = head;
    }
    if (groups.length !== 8) return null;
    var n = B(0);
    for (var i = 0; i < 8; i++) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(groups[i])) return null;
      n = (n << B(16)) | B(parseInt(groups[i], 16));
    }
    return n;
  }
  function v6groups(n) {
    var g = [];
    for (var i = 7; i >= 0; i--) g.push(Number((n >> B(i * 16)) & B(0xffff)));
    return g;
  }
  function v6expanded(n) {
    return v6groups(n).map(function (x) { return ('000' + x.toString(16)).slice(-4); }).join(':');
  }
  // RFC 5952: lowercase, no leading zeros, longest run (≥2) of zero groups → "::".
  function v6compressed(n) {
    var g = v6groups(n);
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
      return '::ffff:' + [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.');
    }
    var bestS = -1, bestL = 0, s = -1, l = 0;
    for (var i = 0; i < 8; i++) {
      if (g[i] === 0) {
        if (s < 0) { s = i; l = 1; } else l++;
        if (l > bestL) { bestS = s; bestL = l; }
      } else { s = -1; l = 0; }
    }
    var hex = g.map(function (x) { return x.toString(16); });
    if (bestL < 2) return hex.join(':');
    return hex.slice(0, bestS).join(':') + '::' + hex.slice(bestS + bestL).join(':');
  }
  function maskOf6(p) {
    var all = (B(1) << B(128)) - B(1);
    return p === 0 ? B(0) : (all >> B(128 - p)) << B(128 - p);
  }

  var V6_RANGES = [
    ['::', 128, 'Unspecified', 'warn', 'The “no address” placeholder'],
    ['::1', 128, 'Loopback', 'warn', 'Always this computer'],
    ['::ffff:0:0', 96, 'IPv4-mapped', 'warn', 'An IPv4 address written as IPv6 (RFC 4291)'],
    ['64:ff9b::', 96, 'NAT64', 'mute', 'Well-known NAT64 prefix (RFC 6052)'],
    ['64:ff9b:1::', 48, 'Local NAT64', 'mute', 'Local-use NAT64 (RFC 8215)'],
    ['100::', 64, 'Discard-only', 'warn', 'RFC 6666 — traffic is dropped'],
    ['2001:db8::', 32, 'Documentation', 'warn', 'RFC 3849 — for examples only'],
    ['2001::', 32, 'Teredo', 'mute', 'Teredo tunnelling (RFC 4380)'],
    ['2001:10::', 28, 'ORCHID (deprecated)', 'warn', 'RFC 4843'],
    ['2001:20::', 28, 'ORCHIDv2', 'warn', 'RFC 7343'],
    ['2002::', 16, '6to4', 'mute', '6to4 tunnelling (RFC 3056)'],
    ['3fff::', 20, 'Documentation', 'warn', 'RFC 9637 — for examples only'],
    ['5f00::', 16, 'SRv6 SIDs', 'mute', 'Segment routing (RFC 9602)'],
    ['fc00::', 7, 'Unique local (ULA)', 'ok', 'RFC 4193 — private, not routed on the internet'],
    ['fe80::', 10, 'Link-local', 'warn', 'Valid only on one network link'],
    ['ff00::', 8, 'Multicast', 'warn', 'RFC 4291'],
    ['2000::', 3, 'Global unicast', '', 'Public internet address space']
  ];
  var V6_PARSED = null;
  function classifyV6(n) {
    if (!V6_PARSED) {
      V6_PARSED = V6_RANGES.map(function (r) {
        return { net: parseV6(r[0]), p: r[1], label: r[2], tone: r[3], note: r[4], cidr: r[0] + '/' + r[1] };
      });
    }
    for (var i = 0; i < V6_PARSED.length; i++) {
      var r = V6_PARSED[i];
      if ((n & maskOf6(r.p)) === r.net) return r;
    }
    return { label: 'Reserved by IETF', tone: 'warn', note: 'Outside the ranges in use today', cidr: '' };
  }
  function reverseZoneV6(net, p) {
    var nibbles = v6expanded(net).replace(/:/g, '').split('');
    var whole = Math.floor(p / 4);
    var zone = nibbles.slice(0, whole).reverse().join('.');
    return { zone: (zone ? zone + '.' : '') + 'ip6.arpa', exact: p % 4 === 0 };
  }

  /* ---------- Input parsing ---------- */
  // Returns { v:4|6, ip, prefix, note } or { error }.
  function parseInput(raw, fallbackPrefix) {
    var s = raw.trim().replace(/\s+/g, ' ');
    if (!s) return { empty: true };
    var addr = s, maskPart = null, note = '';
    var slash = s.indexOf('/');
    if (slash >= 0) {
      addr = s.slice(0, slash).trim();
      maskPart = s.slice(slash + 1).trim();
    } else if (s.indexOf(' ') > 0) {
      addr = s.slice(0, s.indexOf(' '));
      maskPart = s.slice(s.indexOf(' ') + 1).trim();
    }

    var v4 = parseV4(addr);
    if (v4 !== null) {
      var p;
      if (maskPart === null || maskPart === '') p = fallbackPrefix.v4;
      else if (/^\d{1,2}$/.test(maskPart)) {
        p = +maskPart;
        if (p > 32) return { error: 'An IPv4 prefix runs from /0 to /32.' };
      } else {
        var m = parseV4(maskPart);
        if (m === null) return { error: '“' + maskPart + '” is not a prefix length or a netmask.' };
        p = prefixOfMask(m);
        if (p < 0) {
          p = prefixOfMask((~m) >>> 0);
          if (p < 0) return { error: v4str(m) + ' is not a valid netmask — its 1 bits must be contiguous.' };
          note = v4str(m) + ' was read as a wildcard mask (/' + p + ').';
        }
      }
      return { v: 4, ip: v4, prefix: p, note: note, explicit: maskPart !== null && maskPart !== '' };
    }

    if (addr.indexOf(':') >= 0) {
      if (!HAS_BIGINT) return { error: 'This browser is too old for IPv6 maths (no BigInt). Try a current browser.' };
      var v6 = parseV6(addr);
      if (v6 === null) return { error: '“' + addr + '” is not a valid IPv6 address.' };
      var p6;
      if (maskPart === null || maskPart === '') p6 = fallbackPrefix.v6;
      else if (/^\d{1,3}$/.test(maskPart) && +maskPart <= 128) p6 = +maskPart;
      else return { error: 'An IPv6 prefix is a number from /0 to /128.' };
      return { v: 6, ip: v6, prefix: p6, note: '', explicit: maskPart !== null && maskPart !== '' };
    }

    if (/^[\d.]+$/.test(addr)) return { error: '“' + addr + '” is not a valid IPv4 address — four numbers from 0 to 255.' };
    return { error: 'Enter an IPv4 address such as 192.168.1.10/24, or an IPv6 address such as 2001:db8::/48.' };
  }

  /* ---------- Prefix dropdown ---------- */
  var selFamily = 0;
  var lastPrefix = { v4: 24, v6: 64 };

  function fillPrefixSelect(v) {
    if (selFamily === v) return;
    selFamily = v;
    var html = '';
    if (v === 4) {
      for (var p = 32; p >= 0; p--) {
        var count = Math.pow(2, 32 - p);
        html += '<option value="' + p + '">/' + p + ' — ' + v4str(maskOf(p)) + ' (' + fmtInt(count) + ')</option>';
      }
    } else {
      for (var q = 128; q >= 0; q--) {
        var lbl = q === 128 ? '1 address' : q === 64 ? 'one LAN' : q < 64 ? fmtInt(Math.pow(2, 64 - q)) + ' × /64' : '2^' + (128 - q);
        html += '<option value="' + q + '">/' + q + ' — ' + lbl + '</option>';
      }
    }
    prefixSel.innerHTML = html;
  }

  /* ---------- Rendering ---------- */
  function row(key, val, opts) {
    opts = opts || {};
    var copy = opts.copy === undefined ? val : opts.copy;
    var html = '<div class="net-row"><span class="net-key">' + esc(key) + '</span>' +
      '<span class="net-val' + (opts.mono === false ? '' : ' mono') + '">' + (opts.html || esc(val)) +
      (opts.sub ? '<small>' + esc(opts.sub) + '</small>' : '') + '</span>';
    if (copy !== null && copy !== '') {
      html += '<button type="button" class="net-copy" data-copy="' + esc(copy) + '" aria-label="Copy ' + esc(key) + '" title="Copy">' + COPY_ICO + '</button>';
    }
    return html + '</div>';
  }
  function block(title, rows) {
    return '<div class="net-rows"><h2 class="net-h">' + esc(title) + '</h2>' + rows.join('') + '</div>';
  }
  function badge(text, tone) {
    return '<span class="net-badge' + (tone ? ' ' + tone : '') + '">' + esc(text) + '</span>';
  }

  var current = null;   // last good calculation, for the split table

  function renderV4(r) {
    var ip = r.ip, p = r.prefix;
    var mask = maskOf(p);
    var net = (ip & mask) >>> 0;
    var bc = (net | (~mask >>> 0)) >>> 0;
    var total = Math.pow(2, 32 - p);
    var first, last, usable, bcText, netText, sub;
    if (p === 32) {
      first = last = net; usable = 1;
      netText = v4str(net); bcText = 'None — single host';
      sub = 'A /32 is one address (host route or loopback).';
    } else if (p === 31) {
      first = net; last = bc; usable = 2;
      netText = v4str(net); bcText = 'None — point-to-point (RFC 3021)';
      sub = 'Both addresses are usable on a point-to-point link.';
    } else {
      first = net + 1; last = bc - 1; usable = total - 2;
      netText = v4str(net); bcText = v4str(bc);
    }
    var kind = classifyV4(ip);
    var rz = reverseZoneV4(net, p);
    var cidr = v4str(net) + '/' + p;

    headEl.textContent = cidr;
    badgesEl.innerHTML = badge(kind.label, kind.tone) + badge('Class ' + classOfV4(ip).split(' ')[0], 'mute') +
      badge(fmtInt(usable) + ' usable ' + plural(usable, 'host', 'hosts'), 'mute');

    gridEl.innerHTML =
      block('Range', [
        row('Address', v4str(ip), { sub: ip === net && p < 31 ? 'This is the network address itself.' : ip === bc && p < 31 ? 'This is the broadcast address.' : '' }),
        row('Network', netText),
        row('Broadcast', p >= 31 ? bcText : v4str(bc), { copy: p >= 31 ? null : v4str(bc), mono: p < 31 }),
        row('First usable', v4str(first)),
        row('Last usable', v4str(last)),
        row('Host range', v4str(first) + ' – ' + v4str(last)),
        row('Usable hosts', fmtInt(usable), { copy: String(usable), sub: sub || '' }),
        row('Total addresses', fmtInt(total), { copy: String(total) })
      ]) +
      block('Mask & type', [
        row('CIDR notation', cidr),
        row('Netmask', v4str(mask)),
        row('Wildcard mask', v4str((~mask) >>> 0)),
        row('Prefix length', '/' + p, { copy: String(p) }),
        row('IP class', classOfV4(ip), { mono: false, sub: 'Historic classful addressing; routing has used CIDR since 1993.' }),
        row('Address type', kind.label, { mono: false, copy: null, sub: kind.note + (kind.cidr ? ' · ' + kind.cidr : '') }),
        row('Reverse DNS zone', rz.zone, { sub: rz.exact ? '' : p > 24
          ? 'Smaller than a /24, so reverse DNS needs RFC 2317 classless delegation from the owner of this zone.'
          : 'Not on an octet boundary: the network spans ' + Math.pow(2, 8 - p % 8) + ' reverse zones of /' + (Math.ceil(p / 8) * 8) + ' inside this one.' }),
        row('Integer / hex', String(ip) + '  ·  0x' + ('0000000' + ip.toString(16)).slice(-8).toUpperCase(), { copy: String(ip) })
      ]);

    // Binary view
    binTitle.textContent = 'Binary view';
    function bits(n) {
      var b = v4bin(n), html = '';
      for (var i = 0; i < 32; i++) {
        if (i && i % 8 === 0) html += '<span class="dot">.</span>';
        html += '<span class="' + (i < p ? 'n' : 'h') + '">' + b[i] + '</span>';
      }
      return html;
    }
    var lines = [['Address', ip], ['Netmask', mask], ['Wildcard', (~mask) >>> 0], ['Network', net]];
    if (p < 31) lines.push(['Broadcast', bc]);
    bitsEl.innerHTML = lines.map(function (l) {
      return '<span class="lbl">' + l[0] + '</span><span class="val">' + bits(l[1]) + '</span>';
    }).join('');
    binWrap.hidden = false;

    current = { v: 4, net: net, p: p };
  }

  function renderV6(r) {
    var ip = r.ip, p = r.prefix;
    var mask = maskOf6(p);
    var all = (B(1) << B(128)) - B(1);
    var net = ip & mask;
    var last = net | (all ^ mask);
    var totalBits = 128 - p;
    var total = B(1) << B(totalBits);
    var kind = classifyV6(ip);
    var rz = reverseZoneV6(net, p);
    var cidr = v6compressed(net) + '/' + p;

    headEl.textContent = cidr;
    var sizeBadge = p === 128 ? 'Single address' : p === 64 ? 'One /64 network' : p < 64 ? fmtInt((B(1) << B(64 - p)).toString()) + ' × /64' : '2^' + totalBits + ' addresses';
    badgesEl.innerHTML = badge(kind.label, kind.tone) + badge(sizeBadge, 'mute');

    var rows2 = [
      row('CIDR notation', cidr),
      row('Prefix length', '/' + p, { copy: String(p) }),
      row('Address type', kind.label, { mono: false, copy: null, sub: kind.note + (kind.cidr ? ' · ' + kind.cidr : '') }),
      row('Reverse DNS zone', rz.zone, { sub: rz.exact ? '' : 'Not on a nibble (4-bit) boundary: the prefix spans ' + Math.pow(2, 4 - p % 4) + ' reverse zones of /' + (Math.ceil(p / 4) * 4) + ' inside this one.' })
    ];
    if (p <= 64) rows2.splice(2, 0, row('/64 networks', fmtInt((B(1) << B(64 - p)).toString()), { copy: (B(1) << B(64 - p)).toString() }));
    gridEl.innerHTML =
      block('Address', [
        row('Compressed', v6compressed(ip)),
        row('Expanded', v6expanded(ip)),
        row('Network', v6compressed(net)),
        row('Network (expanded)', v6expanded(net)),
        row('First address', v6compressed(net)),
        row('Last address', v6compressed(last)),
        row('Total addresses', fmtInt(total.toString()), { copy: total.toString(), sub: '2^' + totalBits + '. IPv6 has no broadcast, so every address is usable.' })
      ]) +
      block('Prefix & type', rows2);

    // Nibble view: the expanded address with prefix bits highlighted per hex digit.
    binTitle.textContent = 'Hex view (each digit is 4 bits)';
    var hex = v6expanded(ip).replace(/:/g, '');
    var html = '', i;
    for (i = 0; i < 32; i++) {
      if (i && i % 4 === 0) html += '<span class="dot">:</span>';
      var bitStart = i * 4;
      html += '<span class="' + (bitStart < p ? 'n' : 'h') + '">' + hex[i] + '</span>';
    }
    var hexMask = v6expanded(mask).replace(/:/g, ''), mhtml = '';
    for (i = 0; i < 32; i++) {
      if (i && i % 4 === 0) mhtml += '<span class="dot">:</span>';
      mhtml += '<span class="' + (i * 4 < p ? 'n' : 'h') + '">' + hexMask[i] + '</span>';
    }
    bitsEl.innerHTML = '<span class="lbl">Address</span><span class="val">' + html + '</span>' +
      '<span class="lbl">Mask</span><span class="val">' + mhtml + '</span>';
    binWrap.hidden = false;

    current = { v: 6, net: net, p: p };
  }

  /* ---------- Split table ---------- */
  var splitFor = '';   // keep the chosen split size while the network size is unchanged

  function fillSplitSelect() {
    var c = current, max = c.v === 4 ? 32 : 128;
    var keep = splitFor === c.v + '/' + c.p ? +splitSel.value : 0;
    splitFor = c.v + '/' + c.p;
    var limit = Math.min(max, c.p + (c.v === 4 ? 16 : 24));
    var html = '';
    if (c.p >= max) {
      splitSel.innerHTML = '<option value="">Cannot split a single address</option>';
      splitSel.disabled = true;
      splitWrap.hidden = true;
      return null;
    }
    splitSel.disabled = false;
    splitWrap.hidden = false;
    for (var q = c.p + 1; q <= limit; q++) {
      var cnt = q - c.p <= 52 ? fmtInt(Math.pow(2, q - c.p)) : '2^' + (q - c.p);
      var size = c.v === 4 ? fmtInt(Math.pow(2, 32 - q)) + ' addr' : '';
      html += '<option value="' + q + '">' + cnt + ' × /' + q + (size ? ' (' + size + ' each)' : '') + '</option>';
    }
    splitSel.innerHTML = html;
    var want = keep > c.p && keep <= limit ? keep : Math.min(limit, c.p + (c.v === 4 ? 2 : 8));
    splitSel.value = String(want);
    return want;
  }

  function subnetList(maxCount) {
    var c = current, q = +splitSel.value, list = [];
    if (!q) return { list: list, total: 0 };
    if (c.v === 4) {
      var size = Math.pow(2, 32 - q), count = Math.pow(2, q - c.p);
      for (var i = 0; i < Math.min(count, maxCount); i++) {
        var n = c.net + i * size, b = n + size - 1;
        var first = q >= 31 ? n : n + 1, last = q >= 31 ? b : b - 1;
        list.push({ net: v4str(n) + '/' + q, first: v4str(first), last: v4str(last),
          bc: q >= 31 ? '' : v4str(b), hosts: q === 32 ? 1 : q === 31 ? 2 : size - 2 });
      }
      return { list: list, total: count };
    }
    var sz = B(1) << B(128 - q), cnt = B(1) << B(q - c.p);
    var lim = cnt < B(maxCount) ? Number(cnt) : maxCount;
    for (var j = 0; j < lim; j++) {
      var nn = c.net + B(j) * sz;
      list.push({ net: v6compressed(nn) + '/' + q, first: v6compressed(nn), last: v6compressed(nn + sz - B(1)) });
    }
    return { list: list, total: cnt };
  }

  function renderSplit() {
    if (!current) return;
    var q = +splitSel.value;
    if (!q) { tableEl.innerHTML = ''; splitNote.hidden = true; return; }
    var r = subnetList(MAX_ROWS);
    var head, body;
    if (current.v === 4) {
      head = '<tr><th>#</th><th>Network</th><th>First usable</th><th>Last usable</th><th>Broadcast</th><th>Hosts</th></tr>';
      body = r.list.map(function (s, i) {
        return '<tr><td class="dim">' + (i + 1) + '</td><td class="mono">' + s.net + '</td><td class="mono">' + s.first +
          '</td><td class="mono">' + s.last + '</td><td class="mono' + (s.bc ? '' : ' dim') + '">' + (s.bc || '—') +
          '</td><td>' + fmtInt(s.hosts) + '</td></tr>';
      }).join('');
    } else {
      head = '<tr><th>#</th><th>Network</th><th>First address</th><th>Last address</th></tr>';
      body = r.list.map(function (s, i) {
        return '<tr><td class="dim">' + (i + 1) + '</td><td class="mono">' + s.net + '</td><td class="mono">' + s.first +
          '</td><td class="mono">' + s.last + '</td></tr>';
      }).join('');
    }
    tableEl.innerHTML = '<thead>' + head + '</thead><tbody>' + body + '</tbody>';
    var totalStr = fmtInt(String(r.total));
    var shown = r.list.length;
    var exported = Number(r.total) > MAX_EXPORT ? MAX_EXPORT : Number(r.total);
    if (String(r.total) !== String(shown)) {
      splitNote.textContent = 'Showing the first ' + fmtInt(shown) + ' of ' + totalStr + ' subnets. ' +
        '“Copy list” and CSV include the first ' + fmtInt(exported) + '.';
      splitNote.hidden = false;
    } else {
      splitNote.textContent = totalStr + ' ' + plural(shown, 'subnet', 'subnets') + ' of /' + q + '.';
      splitNote.hidden = false;
    }
  }

  /* ---------- Main update ---------- */
  function showError(msg) { errorBox.textContent = msg; errorBox.classList.add('show'); }
  function clearError() { errorBox.textContent = ''; errorBox.classList.remove('show'); }

  function update() {
    var r = parseInput(input.value, lastPrefix);
    if (r.empty) {
      clearError();
      out.hidden = true;
      return;
    }
    if (r.error) {
      showError(r.error);
      out.style.opacity = '.45';
      return;
    }
    out.hidden = false;
    out.style.opacity = '';
    fillPrefixSelect(r.v);
    prefixSel.value = String(r.prefix);
    if (r.v === 4) lastPrefix.v4 = r.prefix; else lastPrefix.v6 = r.prefix;
    if (r.note) { errorBox.textContent = r.note; errorBox.classList.add('show'); errorBox.style.color = 'var(--muted)'; }
    else { clearError(); errorBox.style.color = ''; }
    if (r.v === 4) renderV4(r); else renderV6(r);
    fillSplitSelect();
    renderSplit();
    try {
      var url = new URL(location.href);
      url.searchParams.set('ip', input.value.trim());
      history.replaceState(null, '', url);
    } catch (e) { /* file:// or old browser */ }
  }

  prefixSel.addEventListener('change', function () {
    var p = prefixSel.value;
    var s = input.value.trim().replace(/\s+/g, ' ');
    var addr = s.split(/[\/ ]/)[0];
    if (selFamily === 4) lastPrefix.v4 = +p; else lastPrefix.v6 = +p;
    input.value = addr + '/' + p;
    update();
  });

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
  function copy(text, what, btn) {
    writeClipboard(text).then(function () {
      showToast('Copied ' + what);
      if (btn) {
        btn.classList.add('copied');
        window.setTimeout(function () { btn.classList.remove('copied'); }, 1200);
      }
    }).catch(function () { showToast('Copy failed'); });
  }

  gridEl.addEventListener('click', function (e) {
    var b = e.target.closest('.net-copy');
    if (!b) return;
    copy(b.getAttribute('data-copy'), (b.getAttribute('aria-label') || 'value').replace(/^Copy /, '').toLowerCase(), b);
  });

  copySplit.addEventListener('click', function () {
    var r = subnetList(MAX_EXPORT);
    if (!r.list.length) return;
    copy(r.list.map(function (s) { return s.net; }).join('\n'), fmtInt(r.list.length) + ' subnets', copySplit);
  });
  csvSplit.addEventListener('click', function () {
    var r = subnetList(MAX_EXPORT);
    if (!r.list.length) return;
    var lines = current.v === 4
      ? ['network,first_usable,last_usable,broadcast,hosts'].concat(r.list.map(function (s) { return [s.net, s.first, s.last, s.bc, s.hosts].join(','); }))
      : ['network,first_address,last_address'].concat(r.list.map(function (s) { return [s.net, s.first, s.last].join(','); }));
    var blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'subnets-' + r.list[0].net.replace(/[\/:]/g, '_') + '-to-' + splitSel.value + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  });
  splitSel.addEventListener('change', renderSplit);

  /* ---------- Wiring ---------- */
  input.addEventListener('input', update);
  form.addEventListener('submit', function (e) { e.preventDefault(); update(); });
  clearBtn.addEventListener('click', function () { input.value = ''; update(); input.focus(); });
  document.querySelectorAll('.net-chip[data-ex]').forEach(function (c) {
    c.addEventListener('click', function () { input.value = c.getAttribute('data-ex'); update(); input.focus(); });
  });

  try {
    var q = new URL(location.href).searchParams.get('ip');
    if (q) input.value = q;
  } catch (e) { /* ignore */ }
  update();
})();
