/* =============================================================
   MikroTik Config Generator
   Builds RouterOS terminal scripts from a form. Classic
   space-separated syntax throughout, so the output pastes into
   both v6 and v7; the v6 switch only changes the commands that
   really differ (NTP client, Wi-Fi). Nothing leaves the browser.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  var form      = $('#mtForm');
  var codeEl    = $('#mtCode');
  var noteEl    = $('#mtNote');
  var statsEl   = $('#mtStats');
  var copyBtn   = $('#mtCopy');
  var dlBtn     = $('#mtDownload');
  var assumeEl  = $('#mtAssume');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!form || !codeEl) return;

  var scenario = 'basic';
  var ver = 7;
  var script = '';

  var NTP_V7 = '0.pool.ntp.org,1.pool.ntp.org';
  // time.google.com anycast addresses; v6's SNTP client takes IPs only.
  var NTP_V6 = '216.239.35.0,216.239.35.4';

  var SCENARIOS = {
    basic:    { title: 'Home / office router', file: 'mikrotik-home.rsc',
                assume: 'The home / office script assumes a router reset with <strong>no default configuration</strong> (<code>/system reset-configuration no-defaults=yes</code>).' },
    pppoe:    { title: 'PPPoE client', file: 'mikrotik-pppoe.rsc',
                assume: 'This script <strong>adds to an existing configuration</strong>, such as MikroTik\'s default config or the home / office setup.' },
    portfwd:  { title: 'Port forwarding', file: 'mikrotik-port-forwarding.rsc',
                assume: 'Expects the <strong>WAN and LAN interface lists</strong> from MikroTik\'s default configuration or the home / office setup.' },
    hotspot:  { title: 'Hotspot', file: 'mikrotik-hotspot.rsc',
                assume: 'Expects an <strong>unused port</strong> (not in the LAN bridge) and, for the LAN-list option, MikroTik\'s default config or the home / office setup.' },
    queue:    { title: 'Bandwidth limits', file: 'mikrotik-bandwidth.rsc',
                assume: 'This script <strong>adds to an existing configuration</strong>. Queues cost CPU: on a small router, very high limits may be out of reach.' },
    failover: { title: 'Dual-WAN failover', file: 'mikrotik-failover.rsc',
                assume: 'Both WAN interfaces must <strong>already be connected</strong> with working IP addresses.' },
    harden:   { title: 'Hardening', file: 'mikrotik-hardening.rsc',
                assume: 'Expects the <strong>LAN interface list</strong>. Restricting access from the wrong place locks you out &mdash; keep Safe Mode on until you have reconnected.' }
  };

  /* ---------- Small helpers ---------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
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

  function el(id) { return document.getElementById(id); }
  function val(id) { return el(id).value.trim(); }
  function on(id) { return el(id).checked; }

  // RouterOS string: double quotes, with \ " $ ? escaped. $ would start a
  // variable and ? opens help when pasted into the terminal.
  function q(s) { return '"' + String(s).replace(/[\\"$?]/g, '\\$&') + '"'; }

  /* ---------- Validation ---------- */
  var errors = [];

  function bad(input, msg) {
    errors.push(msg);
    if (!input) return;
    input.classList.add('is-bad');
    input.setAttribute('aria-invalid', 'true');
    var host = input.closest('.qr-field') || input.parentNode;
    var e = host.querySelector('.mt-err');
    if (!e) {
      e = document.createElement('small');
      e.className = 'mt-err';
      host.appendChild(e);
    }
    if (!e.textContent) e.textContent = msg;
  }

  function clearErrors() {
    errors = [];
    $$('.is-bad', form).forEach(function (i) { i.classList.remove('is-bad'); i.removeAttribute('aria-invalid'); });
    $$('.mt-err', form).forEach(function (e) { e.textContent = ''; });
  }

  function ipToInt(s) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
    if (!m) return null;
    var n = 0;
    for (var i = 1; i <= 4; i++) {
      var o = +m[i];
      if (o > 255 || (m[i].length > 1 && m[i][0] === '0')) return null;
      n = n * 256 + o;
    }
    return n;
  }
  function intToIp(n) {
    return [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255].join('.');
  }
  function isIp(s) { return ipToInt(s) !== null; }

  // "a.b.c.d/nn" -> { ip, prefix, net, bcast } or null
  function cidr(s) {
    var m = /^([\d.]+)\/(\d{1,2})$/.exec(s);
    if (!m) return null;
    var ip = ipToInt(m[1]), p = +m[2];
    if (ip === null || p > 32) return null;
    var size = Math.pow(2, 32 - p);
    var net = Math.floor(ip / size) * size;
    return { ip: ip, prefix: p, net: net, bcast: net + size - 1, text: s };
  }
  function netText(c) { return intToIp(c.net) + '/' + c.prefix; }
  function inNet(n, c) { return n >= c.net && n <= c.bcast; }

  var IFNAME = /^[A-Za-z0-9][A-Za-z0-9._\-]{0,62}$/;
  function needIf(id, label) {
    var v = val(id);
    if (!v) bad(el(id), label + ' is required');
    else if (!IFNAME.test(v)) bad(el(id), 'Use letters, digits, - _ or . only');
    return v;
  }

  function needIp(id, label) {
    var v = val(id);
    if (!v) bad(el(id), label + ' is required');
    else if (!isIp(v)) bad(el(id), 'Not a valid IPv4 address');
    return v;
  }

  // Router/host address with prefix, e.g. 192.168.88.1/24
  function needHostCidr(input, label, maxPrefix) {
    var v = input.value.trim();
    var c = cidr(v);
    if (!v) { bad(input, label + ' is required'); return null; }
    if (!c) { bad(input, 'Use address/prefix, e.g. 192.168.88.1/24'); return null; }
    if (c.prefix < 8 || c.prefix > (maxPrefix || 30)) { bad(input, 'Prefix must be /8 to /' + (maxPrefix || 30)); return null; }
    if (c.prefix <= 30 && (c.ip === c.net || c.ip === c.bcast)) { bad(input, 'That is the network or broadcast address — use a host address'); return null; }
    return c;
  }

  // Network with prefix, e.g. 192.168.88.0/24; also accepts a single IP (as /32)
  function needNet(input, label, allowHost) {
    var v = input.value.trim();
    if (!v) { bad(input, label + ' is required'); return null; }
    if (allowHost && isIp(v)) return cidr(v + '/32');
    var c = cidr(v);
    if (!c) { bad(input, allowHost ? 'Use an IP or a subnet like 192.168.88.0/24' : 'Use a subnet like 192.168.88.0/24'); return null; }
    if (c.ip !== c.net) { bad(input, 'Host bits are set — did you mean ' + netText(c) + '?'); return null; }
    return c;
  }

  // "a-b" inside subnet c, not touching the router address
  function needRange(input, c, routerIp) {
    var v = input.value.trim().replace(/\s+/g, '');
    var m = /^([\d.]+)-([\d.]+)$/.exec(v);
    if (!m) { bad(input, 'Use first-last, e.g. 192.168.88.10-192.168.88.254'); return null; }
    var a = ipToInt(m[1]), b = ipToInt(m[2]);
    if (a === null || b === null) { bad(input, 'Not valid IPv4 addresses'); return null; }
    if (a > b) { bad(input, 'The first address is higher than the last'); return null; }
    if (c) {
      if (!inNet(a, c) || !inNet(b, c)) { bad(input, 'The range must be inside ' + netText(c)); return null; }
      if (a === c.net || b === c.bcast) { bad(input, 'Leave out the network and broadcast addresses'); return null; }
      if (routerIp >= a && routerIp <= b) { bad(input, 'The range includes the router\'s own address ' + intToIp(routerIp)); return null; }
    }
    return m[1] + '-' + m[2];
  }

  function rate(input, label, optional) {
    var v = input.value.trim();
    if (!v) { if (!optional) bad(input, label + ' is required'); return ''; }
    var m = /^(\d+(?:\.\d+)?)([kKmMgG]?)$/.exec(v);
    if (!m || +m[1] <= 0) { bad(input, 'Use a rate like 512k, 10M or 1G'); return ''; }
    // Write whole numbers only (1.5M becomes 1500k): plain integers with a
    // k/M/G suffix are the documented RouterOS rate format.
    var bps = Math.round(+m[1] * { '': 1, k: 1e3, m: 1e6, g: 1e9 }[m[2].toLowerCase()] * 1000) / 1000;
    if (bps % 1 !== 0) { bad(input, 'Too precise — use whole bits per second'); return ''; }
    if (bps % 1e9 === 0) return (bps / 1e9) + 'G';
    if (bps % 1e6 === 0) return (bps / 1e6) + 'M';
    if (bps % 1e3 === 0) return (bps / 1e3) + 'k';
    return String(bps);
  }

  function port(s) {
    var m = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(s);
    if (!m) return null;
    var a = +m[1], b = m[2] ? +m[2] : a;
    if (a < 1 || b > 65535 || a > b) return null;
    return { a: a, b: b, text: a === b ? String(a) : a + '-' + b };
  }

  function textOk(input, label, required, max) {
    var v = input.value;
    if (!v.trim()) { if (required) bad(input, label + ' is required'); return ''; }
    if (/[\x00-\x1f\x7f]/.test(v)) { bad(input, 'Remove line breaks and control characters'); return ''; }
    if (max && v.length > max) { bad(input, 'At most ' + max + ' characters'); return ''; }
    return v;
  }

  function ifList(input) {
    var parts = input.value.split(/[\s,]+/).filter(Boolean);
    if (!parts.length) { bad(input, 'List at least one port'); return []; }
    var seen = {};
    for (var i = 0; i < parts.length; i++) {
      if (!IFNAME.test(parts[i])) { bad(input, '"' + parts[i] + '" is not a valid interface name'); return []; }
      if (seen[parts[i]]) { bad(input, parts[i] + ' is listed twice'); return []; }
      seen[parts[i]] = 1;
    }
    return parts;
  }

  function ipList(input, label, required, allowNames) {
    var parts = input.value.split(/[\s,]+/).filter(Boolean);
    if (!parts.length) { if (required) bad(input, label + ' is required'); return []; }
    for (var i = 0; i < parts.length; i++) {
      var okName = allowNames && /^(?=.{1,253}$)([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/.test(parts[i]);
      if (!isIp(parts[i]) && !okName) { bad(input, '"' + parts[i] + '" is not ' + (allowNames ? 'an IP address or host name' : 'an IPv4 address')); return []; }
    }
    return parts;
  }

  /* ---------- Script building ---------- */
  var out;
  function line(s) { out.push(s); }
  function blank() { if (out.length && out[out.length - 1] !== '') out.push(''); }
  function section(title) { blank(); out.push('# --- ' + title); }
  function note(s) { out.push('# ' + s); }

  function header(sc) {
    var d = new Date();
    var date = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    var where = (location.host || 'taikkyithar.github.io') + location.pathname;
    out.push('# ==================================================================');
    out.push('# MikroTik RouterOS v' + ver + ' — ' + SCENARIOS[sc].title);
    out.push('# Generated ' + date + ' by ' + where);
    out.push('# Review every line before running it. Paste into a terminal with');
    out.push('# Safe Mode on (Ctrl+X), or upload this file and run:');
    out.push('#   /import file-name=' + SCENARIOS[sc].file);
    out.push('# ==================================================================');
  }

  /* ---- Home / office ---- */
  function genBasic() {
    var wanIf  = needIf('bWanIf', 'WAN port');
    var type   = val('bWanType');
    var ports  = ifList(el('bLanPorts'));
    var bridge = needIf('bBridge', 'Bridge name');
    var lan    = needHostCidr(el('bLanAddr'), 'Router LAN address');
    var pool   = lan ? needRange(el('bPool'), lan, lan.ip) : '';
    var lease  = val('bLease');
    if (!/^(\d+[wdhms])+$/.test(lease) && !/^\d{1,2}:\d{2}:\d{2}$/.test(lease)) bad(el('bLease'), 'Use a time like 1d, 12h, 30m or 00:30:00');
    var dns    = ipList(el('bDns'), 'DNS servers', type === 'static' || !on('bDnsRemote'));

    if (wanIf && ports.indexOf(wanIf) !== -1) bad(el('bLanPorts'), wanIf + ' is the WAN port — remove it from the LAN ports');
    if (bridge && (bridge === wanIf || ports.indexOf(bridge) !== -1)) bad(el('bBridge'), 'The bridge needs a name of its own');

    var wanAddr, wanGw, user, pass, vlan;
    if (type === 'static') {
      wanAddr = needHostCidr(el('bWanAddr'), 'WAN address', 32);
      wanGw = needIp('bWanGw', 'Gateway');
      if (wanAddr && isIp(wanGw)) {
        var g = ipToInt(wanGw);
        if (wanAddr.prefix <= 30 && !inNet(g, wanAddr)) bad(el('bWanGw'), 'The gateway is outside ' + netText(wanAddr));
        else if (g === wanAddr.ip) bad(el('bWanGw'), 'The gateway cannot be the router\'s own address');
      }
      if (wanAddr && lan && (inNet(wanAddr.ip, lan) || inNet(lan.ip, wanAddr))) bad(el('bLanAddr'), 'LAN and WAN subnets overlap');
    } else if (type === 'pppoe') {
      user = textOk(el('bPppUser'), 'Username', true, 128);
      pass = textOk(el('bPppPass'), 'Password', true, 128);
      vlan = val('bPppVlan');
      if (vlan && (!/^\d+$/.test(vlan) || +vlan < 1 || +vlan > 4094)) bad(el('bPppVlan'), 'VLAN ID is 1–4094');
    }

    var wifi = val('bWifi'), ssid, wpass, wlanIf;
    if (wifi !== 'none') {
      ssid = textOk(el('bSsid'), 'SSID', true, 32);
      wpass = el('bWifiPass').value;
      if (!wpass) bad(el('bWifiPass'), 'Password is required');
      else if (wpass.length < 8 || wpass.length > 63 || /[^\x20-\x7e]/.test(wpass)) bad(el('bWifiPass'), 'Use 8–63 plain (ASCII) characters');
      if (wifi === 'wifi' && ver === 6) bad(el('bWifi'), 'The wifi package needs RouterOS 7.13 or newer — use wlan1 on v6');
      wlanIf = needIf(wifi === 'wifi' ? 'bWifiIf' : 'bWlanIf', 'Wi-Fi interface');
      if (wlanIf && (ports.indexOf(wlanIf) !== -1 || wlanIf === wanIf)) bad(el(wifi === 'wifi' ? 'bWifiIf' : 'bWlanIf'), wlanIf + ' is already used above');
    }
    if (errors.length) return;

    var fw = on('bFirewall'), ft = on('bFasttrack'), dnsRemote = on('bDnsRemote');
    var gw = intToIp(lan.ip), net = netText(lan);
    var pppName = 'pppoe-out1';
    var vlanName = vlan ? 'vlan' + vlan + '-wan' : '';

    header('basic');

    section('Interface lists: the firewall and NAT below match these lists, not port names');
    line('/interface list add name=WAN comment=' + q('Internet'));
    line('/interface list add name=LAN comment=' + q('Local network'));

    section('LAN bridge: ' + ports.join(', ') + ' become one switch');
    line('/interface bridge add name=' + bridge + ' comment=' + q('LAN'));
    ports.forEach(function (p) { line('/interface bridge port add bridge=' + bridge + ' interface=' + p); });

    if (wifi === 'wireless') {
      section('Wi-Fi (wireless package): WPA2 access point on ' + wlanIf + ', bridged into the LAN');
      line('/interface wireless security-profiles add name=wifi-lan mode=dynamic-keys authentication-types=wpa2-psk wpa2-pre-shared-key=' + q(wpass));
      line('/interface wireless set [find default-name=' + wlanIf + '] mode=ap-bridge band=' + val('bBand') + ' frequency=auto ssid=' + q(ssid) + ' security-profile=wifi-lan disabled=no');
      line('/interface bridge port add bridge=' + bridge + ' interface=' + wlanIf);
    } else if (wifi === 'wifi') {
      section('Wi-Fi (wifi package, RouterOS 7.13+): WPA2/WPA3 access point on ' + wlanIf);
      note('Dual-band devices have wifi1 and wifi2: repeat these two lines for the other radio.');
      note('If the radio stays off, also set configuration.country= to the country you are in.');
      line('/interface wifi set [find default-name=' + wlanIf + '] configuration.mode=ap configuration.ssid=' + q(ssid) + ' security.authentication-types=wpa2-psk,wpa3-psk security.passphrase=' + q(wpass) + ' disabled=no');
      line('/interface bridge port add bridge=' + bridge + ' interface=' + wlanIf);
    }

    line('/interface list member add list=LAN interface=' + bridge);

    section('LAN address and DHCP server: devices get ' + pool);
    line('/ip address add address=' + gw + '/' + lan.prefix + ' interface=' + bridge + ' comment=' + q('LAN gateway'));
    line('/ip pool add name=pool-lan ranges=' + pool);
    line('/ip dhcp-server add name=dhcp-lan interface=' + bridge + ' address-pool=pool-lan lease-time=' + lease + ' disabled=no');
    line('/ip dhcp-server network add address=' + net + ' gateway=' + gw + ' dns-server=' + (dnsRemote ? gw : dns.join(',')));

    if (type === 'dhcp') {
      section('Internet: DHCP client on ' + wanIf + ' (address, gateway and DNS come from the ISP)');
      line('/ip dhcp-client add interface=' + wanIf + ' use-peer-dns=yes add-default-route=yes disabled=no comment=' + q('WAN'));
      line('/interface list member add list=WAN interface=' + wanIf);
    } else if (type === 'static') {
      section('Internet: static address on ' + wanIf);
      line('/ip address add address=' + wanAddr.text + ' interface=' + wanIf + ' comment=' + q('WAN'));
      line('/ip route add dst-address=0.0.0.0/0 gateway=' + wanGw + ' comment=' + q('Default route'));
      line('/interface list member add list=WAN interface=' + wanIf);
    } else {
      section('Internet: PPPoE client' + (vlan ? ' on VLAN ' + vlan : '') + ' over ' + wanIf);
      note('Put the ISP\'s fibre box (ONU) in bridge mode. The default PPP profile already');
      note('clamps TCP MSS (change-tcp-mss=yes), so no extra mangle rule is needed.');
      if (vlan) line('/interface vlan add name=' + vlanName + ' interface=' + wanIf + ' vlan-id=' + vlan + ' comment=' + q('ISP VLAN'));
      line('/interface pppoe-client add name=' + pppName + ' interface=' + (vlan ? vlanName : wanIf) + ' user=' + q(user) + ' password=' + q(pass) + ' add-default-route=yes use-peer-dns=yes disabled=no comment=' + q('WAN'));
      line('/interface list member add list=WAN interface=' + wanIf);
      line('/interface list member add list=WAN interface=' + pppName);
    }

    if (dnsRemote || dns.length) {
      section(dnsRemote ? 'DNS: the router answers DNS queries for the LAN and caches them' : 'DNS servers the router itself uses');
      if (dnsRemote) {
        note('allow-remote-requests=yes makes the router answer DNS on every interface.');
        note(fw ? 'The input firewall below drops queries from the internet — keep it.'
                : 'WARNING: without the firewall this is an open resolver on the internet. Turn the firewall on.');
      }
      line('/ip dns set ' + (dnsRemote ? 'allow-remote-requests=yes' : 'allow-remote-requests=no') + (dns.length ? ' servers=' + dns.join(',') : ''));
    }

    if (fw) {
      section('Firewall, input chain (traffic to the router itself) — MikroTik\'s default rules');
      line('/ip firewall filter add chain=input action=accept connection-state=established,related,untracked comment=' + q('Accept established, related, untracked'));
      line('/ip firewall filter add chain=input action=drop connection-state=invalid comment=' + q('Drop invalid'));
      line('/ip firewall filter add chain=input action=accept protocol=icmp comment=' + q('Accept ICMP (ping)'));
      line('/ip firewall filter add chain=input action=drop in-interface-list=!LAN comment=' + q('Drop everything not coming from LAN'));

      section('Firewall, forward chain (traffic through the router)');
      if (ft) line('/ip firewall filter add chain=forward action=fasttrack-connection connection-state=established,related comment=' + q('FastTrack established, related'));
      line('/ip firewall filter add chain=forward action=accept connection-state=established,related,untracked comment=' + q('Accept established, related, untracked'));
      line('/ip firewall filter add chain=forward action=drop connection-state=invalid comment=' + q('Drop invalid'));
      line('/ip firewall filter add chain=forward action=drop connection-state=new connection-nat-state=!dstnat in-interface-list=WAN comment=' + q('Drop new connections from WAN that are not port-forwarded'));
    } else {
      section('Firewall');
      note('WARNING: no firewall rules were generated. The router\'s Winbox, SSH and web');
      note('services are reachable from the internet until you add some.');
    }

    section('NAT: the whole LAN shares the WAN address');
    line('/ip firewall nat add chain=srcnat action=masquerade out-interface-list=WAN ipsec-policy=out,none comment=' + q('Masquerade LAN to internet'));

    section('Next steps (not run by this script)');
    note('Set an admin password:   /password');
    note(type === 'pppoe' ? 'Check the connection:    /interface pppoe-client monitor ' + pppName
                          : type === 'dhcp' ? 'Check the WAN lease:     /ip dhcp-client print'
                          : 'Check the default route: /ip route print where dst-address=0.0.0.0/0');
    note('Test the internet:       /ping 1.1.1.1 count=4');
  }

  /* ---- PPPoE ---- */
  function genPppoe() {
    var ifn  = needIf('pIf', 'Port');
    var name = needIf('pName', 'Connection name');
    var user = textOk(el('pUser'), 'Username', true, 128);
    var pass = textOk(el('pPass'), 'Password', true, 128);
    var vlan = val('pVlan');
    var svc  = textOk(el('pService'), 'Service name', false, 64);
    if (vlan && (!/^\d+$/.test(vlan) || +vlan < 1 || +vlan > 4094)) bad(el('pVlan'), 'VLAN ID is 1–4094');
    if (name && name === ifn) bad(el('pName'), 'Use a different name from the port');
    if (errors.length) return;

    var vlanName = vlan ? 'vlan' + vlan + '-wan' : '';
    header('pppoe');
    note('If ' + ifn + ' still has a DHCP client from the default config, remove it first');
    note('so two default routes do not compete:   /ip dhcp-client remove [find interface=' + ifn + ']');

    if (vlan) {
      section('ISP VLAN ' + vlan + ' on ' + ifn);
      line('/interface vlan add name=' + vlanName + ' interface=' + ifn + ' vlan-id=' + vlan + ' comment=' + q('ISP VLAN'));
    }
    section('PPPoE client');
    note('The default PPP profile clamps TCP MSS (change-tcp-mss=yes) for you.');
    line('/interface pppoe-client add name=' + name + ' interface=' + (vlan ? vlanName : ifn) +
         ' user=' + q(user) + ' password=' + q(pass) +
         (svc ? ' service-name=' + q(svc) : '') +
         ' add-default-route=' + (on('pRoute') ? 'yes' : 'no') +
         ' use-peer-dns=' + (on('pPeerDns') ? 'yes' : 'no') +
         ' disabled=no comment=' + q('ISP'));

    if (on('pWanList')) {
      section('Let the default firewall and masquerade cover the PPPoE link');
      line('/interface list member add list=WAN interface=' + name);
    }
    if (on('pNat')) {
      section('Masquerade traffic leaving through the PPPoE link');
      line('/ip firewall nat add chain=srcnat action=masquerade out-interface=' + name + ' comment=' + q('Masquerade to ' + name));
    }
    section('Check (not run by this script)');
    note('/interface pppoe-client monitor ' + name + '     (status should become "connected")');
    if (!on('pWanList') && !on('pNat')) {
      blank();
      note('WARNING: with neither the WAN list nor a masquerade rule, LAN devices will');
      note('not reach the internet through ' + name + ' unless another NAT rule covers it.');
    }
  }

  /* ---- Port forwarding ---- */
  function genPortfwd() {
    var pubIn = el('fPublic'), pub = pubIn.value.trim();
    if (pub && !isIp(pub)) bad(pubIn, 'Not a valid IPv4 address');
    var hair = on('fHairpin'), lanNet = null, rip = '';
    if (hair) {
      lanNet = needNet(el('fLanNet'), 'LAN subnet');
      rip = needIp('fRouterIp', 'Router LAN address');
      if (lanNet && isIp(rip) && !inNet(ipToInt(rip), lanNet)) bad(el('fRouterIp'), 'The router address is outside the LAN subnet');
    }

    var rules = [], used = {};
    $$('#fRules .mt-rule').forEach(function (row) {
      var nameIn = row.querySelector('.r-name'), protoIn = row.querySelector('.r-proto'),
          extIn = row.querySelector('.r-ext'), ipIn = row.querySelector('.r-ip'), intIn = row.querySelector('.r-int');
      // A row nobody has typed in yet is skipped, not flagged.
      if (!nameIn.value.trim() && !extIn.value.trim() && !ipIn.value.trim() && !intIn.value.trim()) return;
      var name = textOk(nameIn, 'Name', false, 60) || 'Port forward';
      var ext = port(extIn.value.trim());
      if (!extIn.value.trim()) bad(extIn, 'External port is required');
      else if (!ext) bad(extIn, 'Port 1–65535, or a range like 8000-8100');
      var ip = ipIn.value.trim();
      if (!ip) bad(ipIn, 'Internal IP is required');
      else if (!isIp(ip)) bad(ipIn, 'Not a valid IPv4 address');
      else if (lanNet && !inNet(ipToInt(ip), lanNet)) bad(ipIn, 'Outside the LAN subnet ' + netText(lanNet));
      var iv = intIn.value.trim(), ip2 = iv ? port(iv) : null;
      if (iv && !ip2) bad(intIn, 'Port 1–65535');
      if (ext && ip2 && ext.a !== ext.b && ip2.text !== ext.text) bad(intIn, 'With a port range, leave this blank or use the same range');
      if (ext && ip2 && ext.a === ext.b && ip2.a !== ip2.b) bad(intIn, 'Use a single port here');
      var protos = protoIn.value === 'both' ? ['tcp', 'udp'] : [protoIn.value];
      if (ext) protos.forEach(function (p) {
        var key = p + ':' + ext.text;
        if (used[key]) bad(extIn, p.toUpperCase() + ' ' + ext.text + ' is already forwarded by another rule');
        used[key] = 1;
      });
      rules.push({ name: name, protos: protos, ext: ext, ip: ip, int: ip2 });
    });
    if (!rules.length) errors.push('Fill in at least one rule');
    if (errors.length) return;

    header('portfwd');
    note('Needs the WAN and LAN interface lists. The default forward-chain rule that drops');
    note('new connections from WAN still lets these in, because they are dst-nat-ed.');
    note('If the MikroTik sits behind an ISP router, forward the ports there too.');

    section('Port forwarding (dst-nat)' + (pub ? ' on public IP ' + pub : ' on the WAN interface list'));
    rules.forEach(function (r) {
      r.protos.forEach(function (p) {
        var to = ' action=dst-nat to-addresses=' + r.ip + (r.int && r.int.text !== r.ext.text ? ' to-ports=' + r.int.text : '');
        line('/ip firewall nat add chain=dstnat ' + (pub ? 'dst-address=' + pub : 'in-interface-list=WAN') +
             ' protocol=' + p + ' dst-port=' + r.ext.text + to + ' comment=' + q(r.name));
      });
    });

    if (hair) {
      if (!pub) {
        section('Hairpin, part 1: catch LAN devices connecting to the router\'s public address');
        note('Without a fixed public IP, "a local address that is not the LAN gateway" stands');
        note('in for the WAN address. Extra addresses on the router would match too.');
        rules.forEach(function (r) {
          r.protos.forEach(function (p) {
            var to = ' action=dst-nat to-addresses=' + r.ip + (r.int && r.int.text !== r.ext.text ? ' to-ports=' + r.int.text : '');
            line('/ip firewall nat add chain=dstnat in-interface-list=LAN dst-address-type=local dst-address=!' + rip +
                 ' protocol=' + p + ' dst-port=' + r.ext.text + to + ' comment=' + q('Hairpin: ' + r.name));
          });
        });
      }
      section('Hairpin' + (pub ? '' : ', part 2') + ': masquerade so the server replies through the router');
      rules.forEach(function (r) {
        var dport = r.int ? r.int.text : r.ext.text;
        r.protos.forEach(function (p) {
          line('/ip firewall nat add chain=srcnat action=masquerade src-address=' + netText(lanNet) + ' dst-address=' + r.ip +
               ' protocol=' + p + ' dst-port=' + dport + ' out-interface-list=LAN comment=' + q('Hairpin: ' + r.name));
        });
      });
    }
  }

  /* ---- Hotspot ---- */
  function genHotspot() {
    var ifn  = needIf('hIf', 'Hotspot interface');
    var addr = needHostCidr(el('hAddr'), 'Gateway address');
    var pool = addr ? needRange(el('hPool'), addr, addr.ip) : '';
    var dnsName = val('hDnsName');
    if (dnsName && !/^(?=.{1,253}$)([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z][A-Za-z0-9-]{0,62}$/.test(dnsName)) bad(el('hDnsName'), 'Use a name like login.wifi');
    var plan = val('hPlan');
    if (!plan) bad(el('hPlan'), 'Plan name is required');
    else if (!/^[A-Za-z0-9._\-]{1,40}$/.test(plan)) bad(el('hPlan'), 'Letters, digits, - _ . only');
    var shared = val('hShared');
    if (!/^\d+$/.test(shared) || +shared < 1 || +shared > 1000) bad(el('hShared'), 'A number from 1 to 1000');
    var up = rate(el('hUp'), 'Upload limit'), down = rate(el('hDown'), 'Download limit');

    var users = [], seen = {};
    var lines = el('hUsers').value.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (!t) continue;
      var parts = t.split(/\s+/);
      if (parts.length !== 2) { bad(el('hUsers'), 'Line ' + (i + 1) + ': write "username password" (no spaces inside either)'); break; }
      if (!/^[A-Za-z0-9._@\-]{1,64}$/.test(parts[0])) { bad(el('hUsers'), 'Line ' + (i + 1) + ': the username may use letters, digits, . _ @ -'); break; }
      if (/[\x00-\x1f\x7f]/.test(parts[1])) { bad(el('hUsers'), 'Line ' + (i + 1) + ': the password has control characters'); break; }
      if (seen[parts[0]]) { bad(el('hUsers'), 'Line ' + (i + 1) + ': ' + parts[0] + ' is listed twice'); break; }
      seen[parts[0]] = 1;
      users.push(parts);
    }
    if (!users.length && !errors.length) bad(el('hUsers'), 'Add at least one user');
    if (users.length > 200) bad(el('hUsers'), 'Keep it to 200 users here; use User Manager or RADIUS for more');
    if (errors.length) return;

    var gw = intToIp(addr.ip), net = netText(addr);
    header('hotspot');
    note(ifn + ' must not be a port of the LAN bridge. For a Wi-Fi hotspot, wire an access');
    note('point to ' + ifn + ', or create a separate bridge for it and enter that bridge.');

    section('Hotspot network on ' + ifn + ': address, pool and DHCP server');
    line('/ip address add address=' + gw + '/' + addr.prefix + ' interface=' + ifn + ' comment=' + q('Hotspot gateway'));
    line('/ip pool add name=pool-hotspot ranges=' + pool);
    line('/ip dhcp-server add name=dhcp-hotspot interface=' + ifn + ' address-pool=pool-hotspot lease-time=1h disabled=no');
    line('/ip dhcp-server network add address=' + net + ' gateway=' + gw + ' dns-server=' + gw);

    section('DNS: hotspot clients must use the router for DNS so the login page can appear');
    line('/ip dns set allow-remote-requests=yes');

    section('Hotspot server and profile');
    line('/ip hotspot profile add name=hsprof-' + ifn + ' hotspot-address=' + gw + (dnsName ? ' dns-name=' + dnsName : ''));
    line('/ip hotspot add name=hotspot-' + ifn + ' interface=' + ifn + ' address-pool=pool-hotspot profile=hsprof-' + ifn + ' disabled=no');
    note('The default login page comes from the "hotspot" folder in Files. If it is missing,');
    note('run /ip hotspot setup once on a test interface to create it, or upload your own.');

    section('Plan: ' + up + ' upload / ' + down + ' download, ' + shared + ' device' + (+shared === 1 ? '' : 's') + ' per login');
    line('/ip hotspot user profile add name=' + plan + ' rate-limit=' + up + '/' + down + ' shared-users=' + shared);

    section('Users');
    users.forEach(function (u) {
      line('/ip hotspot user add name=' + q(u[0]) + ' password=' + q(u[1]) + ' profile=' + plan);
    });

    if (on('hNat')) {
      section('NAT for the hotspot subnet');
      line('/ip firewall nat add chain=srcnat action=masquerade src-address=' + net + ' comment=' + q('Masquerade hotspot network'));
    }
    if (on('hLanList')) {
      section('Let hotspot clients reach the router (DNS, login page) through the default firewall');
      line('/interface list member add list=LAN interface=' + ifn);
    }
    section('Check (not run by this script)');
    note('Connect a device to ' + ifn + ' and open any http:// site: the login page should appear.');
    note('/ip hotspot active print     (shows who is logged in)');
  }

  /* ---- Bandwidth ---- */
  function genQueue() {
    var rows = [], names = {};
    $$('#qRules .mt-rule').forEach(function (row) {
      var nameIn = row.querySelector('.r-name'), tIn = row.querySelector('.r-target'),
          upIn = row.querySelector('.r-up'), downIn = row.querySelector('.r-down');
      if (!nameIn.value.trim() && !tIn.value.trim() && !upIn.value.trim() && !downIn.value.trim()) return;
      var name = textOk(nameIn, 'Name', true, 60);
      if (name && names[name.toLowerCase()]) bad(nameIn, 'Queue names must be unique');
      if (name) names[name.toLowerCase()] = 1;
      var t = needNet(tIn, 'Target', true);
      var up = rate(upIn, 'Upload'), down = rate(downIn, 'Download');
      rows.push({ name: name, target: t, up: up, down: down });
    });
    var pcq = on('qPcq'), net, totUp, totDown, capUp, capDown;
    if (pcq) {
      net = needNet(el('qNet'), 'LAN subnet');
      totUp = rate(el('qTotUp'), 'Line upload');
      totDown = rate(el('qTotDown'), 'Line download');
      capUp = rate(el('qCapUp'), 'Cap', true);
      capDown = rate(el('qCapDown'), 'Cap', true);
      if (names['lan equal share']) errors.push('A limit is already named "LAN equal share"');
    }
    if (!rows.length && !pcq) errors.push('Add a limit or turn on equal sharing');
    if (errors.length) return;

    header('queue');
    if (on('qNoFt')) {
      section('FastTrack: fast-tracked packets skip simple queues, so switch it off');
      line('/ip firewall filter disable [find action=fasttrack-connection]');
    } else {
      blank();
      note('WARNING: FastTrack is left on. If your firewall has a fasttrack rule, most');
      note('traffic will bypass these queues and the limits will look ignored.');
    }

    if (rows.length) {
      section('Per-device / per-subnet limits (max-limit is upload/download)');
      note('Simple queues are checked top to bottom and the first match wins, so these');
      note('come before the shared queue below.');
      rows.forEach(function (r) {
        var tgt = r.target.prefix === 32 ? intToIp(r.target.net) + '/32' : netText(r.target);
        line('/queue simple add name=' + q(r.name) + ' target=' + tgt + ' max-limit=' + r.up + '/' + r.down + ' comment=' + q('Limit ' + r.up + ' up / ' + r.down + ' down'));
      });
    }

    if (pcq) {
      var qUp = 'pcq-upload-default', qDown = 'pcq-download-default';
      section('Equal sharing: PCQ splits ' + totUp + '/' + totDown + ' evenly between active devices');
      if (capUp || capDown) {
        note('Custom PCQ types add a per-device cap (pcq-rate).');
        if (capUp) {
          qUp = 'pcq-up-' + capUp;
          line('/queue type add name=' + qUp + ' kind=pcq pcq-classifier=src-address pcq-rate=' + capUp);
        }
        if (capDown) {
          qDown = 'pcq-down-' + capDown;
          line('/queue type add name=' + qDown + ' kind=pcq pcq-classifier=dst-address pcq-rate=' + capDown);
        }
      }
      line('/queue simple add name=' + q('LAN equal share') + ' target=' + netText(net) + ' max-limit=' + totUp + '/' + totDown + ' queue=' + qUp + '/' + qDown + ' comment=' + q('PCQ equal sharing'));
    }
    section('Check (not run by this script)');
    note('/queue simple print stats     (rates and drops per queue)');
  }

  /* ---- Failover ---- */
  function genFailover() {
    var if1 = needIf('oIf1', 'Main WAN interface'), if2 = needIf('oIf2', 'Backup WAN interface');
    if (if1 && if1 === if2) bad(el('oIf2'), 'Use a different interface from the main WAN');
    var rec = on('oRecursive');
    function gwOf(id) {
      var v = val(id);
      if (!v) { bad(el(id), 'Gateway is required'); return ''; }
      if (isIp(v)) return v;
      if (rec && IFNAME.test(v)) return v;
      bad(el(id), rec ? 'An IP address, or an interface name like pppoe-out1' : 'Use the gateway\'s IP address (or turn on "Check the internet" for an interface gateway)');
      return '';
    }
    var g1 = gwOf('oGw1'), g2 = gwOf('oGw2');
    if (g1 && g1 === g2 && isIp(g1)) bad(el('oGw2'), 'Both links have the same gateway');
    var h1, h2;
    if (rec) {
      h1 = needIp('oHost1', 'Check host');
      h2 = needIp('oHost2', 'Check host');
      if (h1 && h1 === h2) bad(el('oHost2'), 'Use a different host for each link');
    }
    if (errors.length) return;

    header('failover');
    note('If a WAN is a DHCP client or PPPoE, set add-default-route=no on it first, so its');
    note('own default route does not compete with the routes below.');

    if (rec) {
      section('Check hosts: ' + h1 + ' is always reached via the main link, ' + h2 + ' via the backup');
      note('Do not rely on ' + h1 + ' or ' + h2 + ' as your only DNS servers: each one is tied to one link.');
      line('/ip route add dst-address=' + h1 + '/32 gateway=' + g1 + ' scope=10 comment=' + q('Failover: check host via ' + if1));
      line('/ip route add dst-address=' + h2 + '/32 gateway=' + g2 + ' scope=10 comment=' + q('Failover: check host via ' + if2));
      section('Default routes resolved through the check hosts; ping decides which is alive');
      line('/ip route add dst-address=0.0.0.0/0 gateway=' + h1 + ' distance=1 target-scope=11 check-gateway=ping comment=' + q('Failover: main via ' + if1));
      line('/ip route add dst-address=0.0.0.0/0 gateway=' + h2 + ' distance=2 target-scope=11 check-gateway=ping comment=' + q('Failover: backup via ' + if2));
    } else {
      section('Default routes: distance 1 is used while its gateway answers ping, then distance 2');
      note('This only notices a dead gateway. If the ISP router stays up but its internet');
      note('fails, nothing switches — turn on "Check the internet" for that.');
      line('/ip route add dst-address=0.0.0.0/0 gateway=' + g1 + ' distance=1 check-gateway=ping comment=' + q('Failover: main via ' + if1));
      line('/ip route add dst-address=0.0.0.0/0 gateway=' + g2 + ' distance=2 check-gateway=ping comment=' + q('Failover: backup via ' + if2));
    }

    if (on('oNat')) {
      section('NAT on both links');
      line('/ip firewall nat add chain=srcnat action=masquerade out-interface=' + if1 + ' comment=' + q('Masquerade via ' + if1));
      line('/ip firewall nat add chain=srcnat action=masquerade out-interface=' + if2 + ' comment=' + q('Masquerade via ' + if2));
    }
    section('Check (not run by this script)');
    note('/ip route print where dst-address=0.0.0.0/0     (the active route is flagged A)');
    note('Unplug the main link and watch the backup route become active within ~10–20 s.');
  }

  /* ---- Hardening ---- */
  function genHarden() {
    var ident = textOk(el('sIdentity'), 'Router name', false, 64);
    var tz = val('sTz');
    if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){0,2}$/.test(tz)) bad(el('sTz'), 'Use a time zone name like Asia/Yangon');
    var ntp = ipList(el('sNtp'), 'NTP servers', false, ver === 7);
    if (ver === 6 && ntp.length > 2) bad(el('sNtp'), 'v6 takes at most two NTP servers');
    var mgmt = needNet(el('sMgmt'), 'Management subnet');
    var admin = val('sAdmin');
    if (admin && !/^[A-Za-z0-9._\-]{1,32}$/.test(admin)) bad(el('sAdmin'), 'Letters, digits, - _ . only');
    if (admin === 'admin') bad(el('sAdmin'), 'Pick a name other than admin');
    var backup = val('sBackup');
    if (!/^[A-Za-z0-9._\-]{1,60}$/.test(backup)) bad(el('sBackup'), 'Letters, digits, - _ . only');
    if (errors.length) return;

    header('harden');

    section('Name, time zone and clock');
    if (ident) line('/system identity set name=' + q(ident));
    if (tz === 'Asia/Yangon' && ver === 6) note('Very old v6 builds may only know the older name Asia/Rangoon.');
    line('/system clock set time-zone-autodetect=no time-zone-name=' + tz);
    if (ntp.length) {
      if (ver === 7) {
        line('/system ntp client set enabled=yes servers=' + ntp.join(','));
      } else {
        note('RouterOS v6: the SNTP client takes IP addresses only.');
        line('/system ntp client set enabled=yes primary-ntp=' + ntp[0] + (ntp[1] ? ' secondary-ntp=' + ntp[1] : ''));
      }
    }

    if (on('sServices')) {
      section('Turn off services that are unencrypted or rarely needed (WebFig over http included)');
      note('WebFig over http stops working here: run this script from Winbox or SSH.');
      line('/ip service disable telnet,ftp,www,api,api-ssl');
    }
    if (on('sRestrict')) {
      section('Winbox and SSH only from ' + netText(mgmt));
      note('Add your VPN subnet here too if you manage the router remotely.');
      line('/ip service set winbox address=' + netText(mgmt));
      line('/ip service set ssh address=' + netText(mgmt));
    }
    if (on('sSsh')) {
      section('SSH: refuse weak ciphers and key exchanges');
      line('/ip ssh set strong-crypto=yes');
    }
    if (on('sMac')) {
      section('MAC-Telnet, MAC-Winbox and neighbour discovery only on the LAN list');
      line('/tool mac-server set allowed-interface-list=LAN');
      line('/tool mac-server mac-winbox set allowed-interface-list=LAN');
      line('/tool mac-server ping set enabled=no');
      line('/ip neighbor discovery-settings set discover-interface-list=LAN');
    }
    if (on('sMisc')) {
      section('Services that should stay off unless you use them');
      line('/tool bandwidth-server set enabled=no');
      line('/ip proxy set enabled=no');
      line('/ip socks set enabled=no');
      line('/ip upnp set enabled=no');
    }

    section('Admin account — do this by hand, it is not run by this script');
    if (admin) {
      note('  /user add name=' + admin + ' group=full password="<a long, unique password>"');
      note('Log out, log back in as ' + admin + ', check it works, then:');
      note('  /user disable admin');
    } else {
      note('Give the admin user a long password:   /password');
    }

    section('Save a backup and a readable export of the new configuration');
    line('/system backup save name=' + backup);
    line('/export file=' + backup);
    note('Download both from Files and keep them off the router.');
  }

  var GEN = { basic: genBasic, pppoe: genPppoe, portfwd: genPortfwd, hotspot: genHotspot, queue: genQueue, failover: genFailover, harden: genHarden };

  /* ---------- Rendering ---------- */
  // One block span per line (for the hanging indent); the newline stays
  // inside it so the element's text is still the plain script.
  function highlight(s) {
    return s.split('\n').map(function (l) {
      var h;
      if (/^#/.test(l)) {
        h = '<span class="' + (/WARNING/.test(l) ? 'c w' : 'c') + '">' + esc(l) + '</span>';
      } else {
        var m = /^(\/[a-z0-9 \-]*?)( (?:add|set|disable|enable|remove|save)\b.*)$/.exec(l);
        if (m) h = '<span class="p">' + esc(m[1]) + '</span>' + esc(m[2]);
        else if (/^\/export/.test(l)) h = '<span class="p">/export</span>' + esc(l.slice(7));
        else h = esc(l);
      }
      return '<span class="l">' + h + '\n</span>';
    }).join('');
  }

  function render() {
    clearErrors();
    out = [];
    try {
      GEN[scenario]();
    } catch (e) {
      errors.push('Something went wrong building the script: ' + e.message);
    }

    if (errors.length) {
      script = '';
      codeEl.innerHTML = '<span class="c"># Fix the ' + (errors.length === 1 ? 'field' : errors.length + ' fields') + ' marked in red to build the script.</span>';
      noteEl.textContent = errors[0] + (errors.length > 1 ? ' (and ' + (errors.length - 1) + ' more)' : '');
      noteEl.classList.add('is-bad');
      statsEl.textContent = '';
      copyBtn.disabled = dlBtn.disabled = true;
      return;
    }

    script = out.join('\n') + '\n';
    codeEl.innerHTML = highlight(script.replace(/\n$/, ''));
    var cmds = out.filter(function (l) { return /^\//.test(l); }).length;
    statsEl.textContent = cmds + ' commands · ' + out.length + ' lines · RouterOS v' + ver;
    noteEl.classList.remove('is-bad');
    noteEl.innerHTML = 'Copy into <em>New Terminal</em> with Safe Mode on, or download and run <code>/import file-name=' + esc(SCENARIOS[scenario].file) + '</code>.';
    copyBtn.disabled = dlBtn.disabled = false;
  }

  var timer = 0;
  function schedule() {
    window.clearTimeout(timer);
    timer = window.setTimeout(render, 60);
  }

  /* ---------- Conditional fields ---------- */
  function updateShows() {
    $$('[data-show]', form).forEach(function (node) {
      var spec = node.getAttribute('data-show').split('=');
      var src = el(spec[0]);
      var want = spec[1].split(',');
      var cur = src.type === 'checkbox' ? (src.checked ? 'on' : 'off') : src.value;
      node.hidden = want.indexOf(cur) === -1;
    });
    var type = val('bWanType');
    el('bDnsOpt').textContent = type === 'static' ? '(required for a static IP)'
      : on('bDnsRemote') ? '(optional — the ISP\'s are used too)' : '(required — handed to LAN devices)';
    el('sNtpOpt').textContent = ver === 7 ? '(names or IPs, comma-separated)' : '(v6: up to two IP addresses)';
  }

  /* ---------- Rule rows ---------- */
  var DEL_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';

  function field(cls, label, html) {
    return '<label class="qr-field ' + cls + '"><span>' + label + '</span>' + html + '</label>';
  }
  function input(cls, value, ph, mode) {
    return '<input type="text" class="' + cls + '" value="' + esc(value || '') + '" placeholder="' + esc(ph || '') + '" spellcheck="false"' + (mode ? ' inputmode="' + mode + '"' : '') + '>';
  }

  function addFwdRow(d) {
    d = d || {};
    var row = document.createElement('div');
    row.className = 'mt-rule';
    row.innerHTML =
      field('mt-rule-name', 'Name', input('r-name', d.name, 'e.g. CCTV')) +
      '<button type="button" class="mt-rule-del" aria-label="Remove this rule">' + DEL_ICON + '</button>' +
      field('mt-c1', 'Protocol', '<select class="r-proto"><option value="tcp">TCP</option><option value="udp">UDP</option><option value="both">TCP+UDP</option></select>') +
      field('mt-c2', 'External port', input('r-ext', d.ext, 'e.g. 8080', 'numeric')) +
      field('mt-c3', 'Internal IP', input('r-ip', d.ip, 'e.g. 192.168.88.10', 'decimal')) +
      field('mt-c4', 'Internal port', input('r-int', d.int, 'same as external', 'numeric'));
    if (d.proto) row.querySelector('.r-proto').value = d.proto;
    el('fRules').appendChild(row);
    syncDel('fRules');
  }

  function addQueueRow(d) {
    d = d || {};
    var row = document.createElement('div');
    row.className = 'mt-rule is-queue';
    row.innerHTML =
      field('mt-rule-name', 'Name', input('r-name', d.name, 'e.g. Office-PC')) +
      '<button type="button" class="mt-rule-del" aria-label="Remove this limit">' + DEL_ICON + '</button>' +
      field('mt-c1', 'IP or subnet', input('r-target', d.target, 'e.g. 192.168.88.50', 'decimal')) +
      field('mt-c2', 'Upload', input('r-up', d.up, 'e.g. 2M')) +
      field('mt-c3', 'Download', input('r-down', d.down, 'e.g. 5M'));
    el('qRules').appendChild(row);
    syncDel('qRules');
  }

  // Port forwarding keeps at least one row; the queue list may be empty.
  function syncDel(id) {
    var rows = $$('#' + id + ' .mt-rule');
    rows.forEach(function (r) { r.querySelector('.mt-rule-del').disabled = id === 'fRules' && rows.length === 1; });
  }

  form.addEventListener('click', function (e) {
    var del = e.target.closest('.mt-rule-del');
    if (!del || del.disabled) return;
    var list = del.closest('.mt-rules');
    del.closest('.mt-rule').remove();
    syncDel(list.id);
    render();
  });

  el('fAdd').addEventListener('click', function () {
    addFwdRow();
    render();
    var rows = $$('#fRules .mt-rule');
    rows[rows.length - 1].querySelector('.r-name').focus();
  });
  el('qAdd').addEventListener('click', function () {
    addQueueRow();
    render();
    var rows = $$('#qRules .mt-rule');
    rows[rows.length - 1].querySelector('.r-name').focus();
  });

  /* ---------- Linked defaults ---------- */
  // Follow the gateway address with the DHCP range until the user edits the range.
  function linkPool(addrId, poolId) {
    var touched = false;
    el(poolId).addEventListener('input', function () { touched = true; });
    el(addrId).addEventListener('input', function () {
      if (touched) return;
      var c = cidr(val(addrId));
      if (!c || c.prefix > 29 || c.prefix < 16) return;
      var first = c.net + (c.bcast - c.net > 20 ? 10 : 2);
      if (c.ip >= first) first = c.ip + 1;
      if (first >= c.bcast) return;
      el(poolId).value = intToIp(first) + '-' + intToIp(c.bcast - 1);
    });
  }
  linkPool('bLanAddr', 'bPool');
  linkPool('hAddr', 'hPool');

  /* ---------- Tabs and version ---------- */
  var tabs = $$('.mt-topline .qr-tab');
  function setScenario(sc) {
    scenario = sc;
    tabs.forEach(function (t) {
      var active = t.getAttribute('data-sc') === sc;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
      t.tabIndex = active ? 0 : -1;
    });
    $$('.mt-section', form).forEach(function (s) { s.hidden = s.getAttribute('data-sc') !== sc; });
    assumeEl.innerHTML = SCENARIOS[sc].assume;
    try { history.replaceState(null, '', '#' + sc); } catch (e) {}
    render();
  }
  tabs.forEach(function (t) {
    t.addEventListener('click', function () { setScenario(t.getAttribute('data-sc')); });
    t.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      var i = tabs.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1);
      var next = tabs[(i + tabs.length) % tabs.length];
      next.focus();
      setScenario(next.getAttribute('data-sc'));
    });
  });

  var verBtns = $$('.mt-ver button');
  function setVer(v) {
    ver = v;
    verBtns.forEach(function (b) { b.setAttribute('aria-pressed', +b.getAttribute('data-ver') === v ? 'true' : 'false'); });
    // Swap the NTP default when it has not been edited.
    var ntp = el('sNtp');
    if (v === 6 && ntp.value.trim() === NTP_V7) ntp.value = NTP_V6;
    if (v === 7 && ntp.value.trim() === NTP_V6) ntp.value = NTP_V7;
    el('bWifi').querySelector('option[value="wifi"]').textContent = v === 6
      ? 'wifi1 — "wifi" package (not available on v6)'
      : 'wifi1 — "wifi" package (v7.13+, ax devices and wifi-qcom-ac)';
    updateShows();
    render();
  }
  verBtns.forEach(function (b) {
    b.addEventListener('click', function () { setVer(+b.getAttribute('data-ver')); });
  });

  /* ---------- Output actions ---------- */
  copyBtn.addEventListener('click', function () {
    if (!script) return;
    writeClipboard(script).then(function () {
      copyBtn.classList.add('copied');
      window.setTimeout(function () { copyBtn.classList.remove('copied'); }, 1400);
      showToast('Script copied');
    }).catch(function () { showToast('Copy failed — select the script and copy manually'); });
  });

  dlBtn.addEventListener('click', function () {
    if (!script) return;
    var blob = new Blob([script], { type: 'text/plain;charset=utf-8' });
    var href = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = href;
    a.download = SCENARIOS[scenario].file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(href); }, 4000);
    showToast('Saved ' + SCENARIOS[scenario].file);
  });

  form.addEventListener('input', function () { updateShows(); schedule(); });
  form.addEventListener('change', function () { updateShows(); schedule(); });
  form.addEventListener('submit', function (e) { e.preventDefault(); });

  /* ---------- Start ---------- */
  addFwdRow({ name: 'Web server', proto: 'tcp', ext: '8080', ip: '192.168.88.10', int: '80' });
  addQueueRow({ name: 'Guest-PC', target: '192.168.88.50', up: '2M', down: '5M' });
  updateShows();
  var start = (location.hash || '').slice(1);
  setScenario(SCENARIOS[start] ? start : 'basic');
})();
