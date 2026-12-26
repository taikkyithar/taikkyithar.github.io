/* =============================================================
   Interactive terminal on the homepage

   The hero terminal plays a scripted demo (main.js) until someone
   clicks it, focuses it and presses a key, or taps it on a phone.
   Then it becomes a small shell they type into with their own
   keyboard: a real <input> keeps the keystrokes (so phone keyboards,
   IMEs and screen readers all work), and the line on screen mirrors
   it with a block cursor.

   Commands are a mix of portfolio content (about, skills, projects,
   blog, tools), a tiny read-only file system for ls/cd/cat, and a
   few that return real data: myip, dig (DNS over HTTPS) and ping
   (timed HTTPS requests, since browsers cannot send ICMP).

   `exit` hands the card back to the demo.
   ============================================================= */
(function () {
  'use strict';

  var term  = document.getElementById('terminal');
  var body  = document.getElementById('termBody');
  var demo  = document.getElementById('termScreen');
  var input = document.getElementById('termInput');
  var hint  = document.getElementById('termHint');
  if (!term || !body || !demo || !input) return;

  var DATA = {};
  try { DATA = JSON.parse(document.getElementById('termData').textContent); } catch (e) { DATA = {}; }
  var POSTS = DATA.posts || [];
  var TOOL_GROUPS = DATA.tools || [];
  var TOOLS = [];
  TOOL_GROUPS.forEach(function (g) { (g.tools || []).forEach(function (t) { TOOLS.push(t); }); });

  var USER = 'guest';
  var HOST = 'taikkyithar';
  var MAX_LINES = 500;
  var started = Date.now();

  var live = false;
  var screen = null;       // output container while live
  var promptLine = null;   // the line being typed on
  var cwd = '~';
  var history = [];
  var hIndex = 0;
  var draft = '';
  var job = null;          // { cancelled } while an async command runs

  /* ---------- Content ---------- */

  var PROFILE = [
    ['role', 'IT Support Specialist'],
    ['focus', '[linux, security, support]'],
    ['os', 'Linux / Windows Server'],
    ['taught', 'Kali · Parrot · web app sec'],
    ['since', '2013']
  ];

  var SKILLS = [
    ['AI & Automation', 'Gemini API, Claude-assisted development, LLM subtitles & TTS, AI chatbots, Django web apps, Google Sheets automation, local LLM servers'],
    ['Operating Systems', 'Ubuntu, CentOS, Kali Linux, Windows Server 2008/2016/2019, Windows 10/11'],
    ['Cloud & Virtualization', 'AWS, Alibaba Cloud, DigitalOcean, Docker, backup & recovery'],
    ['Networking & Security', 'Active Directory, AD DS, Group Policy, MikroTik RouterOS, endpoint security, web app security'],
    ['Enterprise Applications', 'Odoo ERP — configuration, containerized deployment, issue triage; commercial POS'],
    ['IT Operations', 'Server monitoring, hardware & software support, tier 1–3 helpdesk, IT procurement, vendor liaison']
  ];

  var PROJECTS = [
    ['movie-recap.md', 'Movie Recap App', 'Web app on the Gemini API: automatic subtitles, text-to-speech narration, text and PDF to video.'],
    ['pentestvilla.md', 'PentestVilla Linux Learning App', 'Django learning platform — 27 courses, 264 lessons, KBZPay and Wave enrolment, simulated Linux labs.'],
    ['mygolf.md', 'MyGolf', 'Managed end-to-end delivery of a golf app on Google Play and the App Store, with a Django backend.', 'https://mygolf.com.mm/'],
    ['telegram-shop-bot.md', 'Telegram Shop Bot', 'Gift-card and lottery sales bot in Burmese and English, run from Google Sheets.'],
    ['audiobook-studio.md', 'Audiobook Studio Pro', 'Produces Burmese audiobook videos and thumbnails — a server with an Electron desktop app.'],
    ['pos-polyfill.md', 'POS Set Methods Polyfill', 'Odoo Apps Store module that keeps the Odoo 19 POS working on older Android terminals.'],
    ['local-llm.md', 'Local LLM Server', 'Self-hosted LLM server running AI workloads on my own hardware.'],
    ['amm-education.md', 'AMM Education Magway', 'Website and Telegram bot for a school with campuses in Magway and Minbu.', 'https://www.ammeducationmagway.com/']
  ];

  /* ---------- Helpers ---------- */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function span(cls, text) { return '<span class="' + cls + '">' + esc(text) + '</span>'; }
  function link(text, href, ext) {
    return '<a href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + '>' + esc(text) + '</a>';
  }
  function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }

  function out(html, cls) {
    var el = document.createElement('div');
    el.className = 'line' + (cls ? ' ' + cls : '');
    el.innerHTML = html === '' ? '&#8203;' : html;
    screen.insertBefore(el, promptLine);
    while (screen.children.length > MAX_LINES) screen.removeChild(screen.firstChild);
    scrollDown();
    return el;
  }
  function outText(text, cls) { return out(esc(text), cls); }
  function err(text) { return out(span('err', text)); }

  function scrollDown() { body.scrollTop = body.scrollHeight; }

  function ps1() {
    return span('ps-user', USER + '@' + HOST) + ':' + span('ps-path', cwd) + '$ ';
  }

  /* ---------- File system ---------- */

  function fsDir(path) {
    if (path === '~') return ['about.txt', 'profile.yml', 'skills.txt', 'contact.txt', 'blog/', 'projects/', 'tools/'];
    if (path === '~/projects') return PROJECTS.map(function (p) { return p[0]; });
    if (path === '~/blog') return POSTS.map(function (p) { return slug(p.title) + '.md'; });
    if (path === '~/tools') return TOOLS.map(function (t) { return slug(t.name) + '.url'; });
    return null;
  }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); }

  // Resolve a path typed by the user against cwd. Returns '~', '~/x' or '~/x/file'.
  function resolve(p) {
    if (!p || p === '~' || p === '/') return '~';
    var parts = (p.charAt(0) === '~' || p.charAt(0) === '/') ? [] : cwd.split('/').slice(1);
    p.replace(/^~\/?|^\//, '').split('/').forEach(function (seg) {
      if (!seg || seg === '.') return;
      if (seg === '..') parts.pop(); else parts.push(seg);
    });
    return parts.length ? '~/' + parts.join('/') : '~';
  }

  function isDir(path) { return !!fsDir(path); }
  function fileExists(path) {
    var i = path.lastIndexOf('/');
    var dir = path.slice(0, i), name = path.slice(i + 1);
    var list = fsDir(dir);
    return !!list && list.indexOf(name) > -1;
  }

  function catFile(path) {
    switch (path) {
      case '~/about.txt':
        outText('I started in mobile hardware repair in 2013 and grew into IT administration — ' +
                'Linux and Windows servers, networks, Odoo ERP and POS systems — with a steady ' +
                'side of security, homelab tinkering and writing about what I break.');
        return true;
      case '~/profile.yml':
        PROFILE.forEach(function (kv) {
          out(span('key', kv[0]) + ': ' + span('val', kv[1]) + (kv[0] === 'since' ? ' ' + span('comment', '# still learning') : ''));
        });
        return true;
      case '~/skills.txt':
        SKILLS.forEach(function (s) { out(span('key', s[0])); out('  ' + span('val', s[1])); });
        return true;
      case '~/contact.txt':
        contact();
        return true;
    }
    var m;
    if ((m = path.match(/^~\/projects\/(.+)$/))) {
      var p = PROJECTS.filter(function (x) { return x[0] === m[1]; })[0];
      if (!p) return false;
      out(span('cmd', '# ' + p[1]));
      outText(p[2]);
      if (p[3]) out(link(p[3], p[3], true));
      return true;
    }
    if ((m = path.match(/^~\/blog\/(.+)\.md$/))) {
      var post = POSTS.filter(function (x) { return slug(x.title) === m[1]; })[0];
      if (!post) return false;
      out(span('cmd', '# ' + post.title));
      out(span('dim', post.date) + '  ' + link(location.origin + post.url, post.url));
      return true;
    }
    if ((m = path.match(/^~\/tools\/(.+)\.url$/))) {
      var tool = TOOLS.filter(function (x) { return slug(x.name) === m[1]; })[0];
      if (!tool) return false;
      out(span('val', tool.name) + '  ' + link(location.origin + tool.url, tool.url));
      return true;
    }
    return false;
  }

  /* ---------- Commands ---------- */

  function contact() {
    if (DATA.email) out(pad('email', 10) + link(DATA.email, 'mailto:' + DATA.email));
    if (DATA.github) out(pad('github', 10) + link(DATA.github.replace(/^https?:\/\//, ''), DATA.github, true));
    if (DATA.linkedin) out(pad('linkedin', 10) + link(DATA.linkedin.replace(/^https?:\/\//, ''), DATA.linkedin, true));
  }

  // Targets for `open`: pages, sections of the homepage and every tool.
  function openTargets() {
    var t = {
      blog: DATA.blog || '/blog/',
      tools: DATA.toolsPage || '/tools/',
      cv: DATA.cv,
      github: DATA.github,
      linkedin: DATA.linkedin,
      about: '#about', skills: '#skills', projects: '#projects', contact: '#contact'
    };
    TOOLS.forEach(function (x) { t[slug(x.name)] = x.url; });
    return t;
  }

  var COMMANDS = {
    help: {
      desc: 'list commands',
      run: function () {
        var groups = [
          ['about me', ['whoami', 'about', 'skills', 'projects', 'blog', 'tools', 'contact', 'cv']],
          ['files', ['ls', 'cd', 'cat', 'pwd']],
          ['network', ['myip', 'dig', 'ping']],
          ['go', ['open', 'theme', 'clear', 'history', 'exit']],
          ['fun', ['neofetch', 'matrix', 'date', 'uptime', 'echo']]
        ];
        groups.forEach(function (g) {
          out(span('comment', '# ' + g[0]));
          g[1].forEach(function (name) {
            var c = COMMANDS[name];
            out('  ' + span('cmd', pad(name + (c.usage ? ' ' + c.usage : ''), 22)) + span('dim', c.desc));
          });
        });
        out('');
        out(span('dim', 'Tab completes · ↑/↓ history · Ctrl+C cancels · Ctrl+L clears'));
      }
    },
    whoami: { desc: 'who runs this server', run: function () { out(span('val', 'taikkyithar') + span('dim', '   (you are ' + USER + ')')); } },
    about: { desc: 'a short intro', run: function () { catFile('~/about.txt'); out(''); catFile('~/profile.yml'); } },
    skills: { desc: 'what I work with', run: function () { catFile('~/skills.txt'); } },
    projects: {
      desc: 'things I have built',
      run: function () {
        PROJECTS.forEach(function (p) {
          out(span('val', pad(p[1], 34)) + span('dim', 'cat projects/' + p[0]));
        });
      }
    },
    blog: {
      desc: 'latest posts',
      run: function () {
        if (!POSTS.length) { outText('No posts yet.'); return; }
        POSTS.forEach(function (p) { out(span('dim', p.date) + '  ' + link(p.title, p.url)); });
        out(span('dim', 'all posts: ') + link('open blog', DATA.blog || '/blog/'));
      }
    },
    tools: {
      desc: 'free tools on this site',
      run: function () {
        TOOL_GROUPS.forEach(function (g) {
          out(span('comment', '# ' + g.group));
          (g.tools || []).forEach(function (t) { out('  ' + link(t.name, t.url)); });
        });
      }
    },
    contact: { desc: 'email and profiles', run: contact },
    cv: {
      desc: 'open my CV',
      run: function () {
        if (!DATA.cv) { err('cv: not found'); return; }
        outText('Opening CV in a new tab…');
        window.open(DATA.cv, '_blank', 'noopener');
      }
    },

    ls: {
      desc: 'list files', usage: '[dir]',
      run: function (args) {
        var path = resolve(args[0] || '.');
        var list = fsDir(path);
        if (!list) {
          if (fileExists(path)) { outText(args[0]); return; }
          err('ls: cannot access \'' + (args[0] || '') + '\': No such file or directory'); return;
        }
        out(list.map(function (n) { return /\/$/.test(n) ? span('dir', n) : span('val', n); }).join('  '));
      }
    },
    cd: {
      desc: 'change directory', usage: '<dir>',
      run: function (args) {
        var path = resolve(args[0] || '~');
        if (isDir(path)) { cwd = path; return; }
        err('cd: ' + (args[0] || '') + ': ' + (fileExists(path) ? 'Not a directory' : 'No such file or directory'));
      }
    },
    pwd: { desc: 'where am I', run: function () { outText(cwd.replace(/^~/, '/home/' + USER)); } },
    cat: {
      desc: 'print a file', usage: '<file>',
      run: function (args) {
        if (!args.length) { err('cat: missing file operand — try: cat profile.yml'); return; }
        args.forEach(function (a) {
          var path = resolve(a);
          if (isDir(path)) { err('cat: ' + a + ': Is a directory'); return; }
          if (!catFile(path)) err('cat: ' + a + ': No such file or directory');
        });
      }
    },

    myip: {
      desc: 'your public IP (live)',
      run: function () {
        outText('Asking ipwho.is…', 'dim');
        return getJSON('https://ipwho.is/').then(function (d) {
          if (!d || d.success === false || !d.ip) throw new Error('no answer');
          out(pad('ip', 10) + span('val', d.ip));
          var place = [d.city, d.region, d.country].filter(Boolean).join(', ');
          if (place) out(pad('location', 10) + span('val', place) + (d.flag && d.flag.emoji ? ' ' + esc(d.flag.emoji) : ''));
          if (d.connection) out(pad('network', 10) + span('val', (d.connection.isp || d.connection.org || '') + (d.connection.asn ? '  AS' + d.connection.asn : '')));
          out(span('dim', 'full report: ') + link('open what-is-my-ip', '/tools/ip-checker/'));
        }).catch(function () {
          return getJSON('https://ipapi.co/json/').then(function (d) {
            if (!d || !d.ip) throw new Error('no answer');
            out(pad('ip', 10) + span('val', d.ip));
            out(pad('location', 10) + span('val', [d.city, d.region, d.country_name].filter(Boolean).join(', ')));
            if (d.org) out(pad('network', 10) + span('val', d.org + (d.asn ? '  ' + d.asn : '')));
          });
        });
      }
    },
    dig: {
      desc: 'DNS lookup (live)', usage: '<domain> [type]',
      run: function (args) {
        var name = (args[0] || '').replace(/^https?:\/\//i, '').replace(/[\/?#].*$/, '').toLowerCase();
        var type = (args[1] || 'A').toUpperCase();
        if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(name)) { err('usage: dig <domain> [A|AAAA|MX|TXT|NS|CNAME|SOA|CAA]'); return; }
        if (!/^(A|AAAA|MX|TXT|NS|CNAME|SOA|CAA|PTR|SRV|DS|DNSKEY|HTTPS)$/.test(type)) { err('dig: unsupported type ' + type); return; }
        var t0 = performance.now();
        return getJSON('https://cloudflare-dns.com/dns-query?name=' + encodeURIComponent(name) + '&type=' + type,
          { headers: { accept: 'application/dns-json' } }).then(function (d) {
          var ms = Math.round(performance.now() - t0);
          var status = ['NOERROR', 'FORMERR', 'SERVFAIL', 'NXDOMAIN', 'NOTIMP', 'REFUSED'][d.Status] || ('RCODE ' + d.Status);
          out(span('comment', ';; ' + name + ' ' + type + '  status: ' + status + (d.AD ? '  (DNSSEC validated)' : '')));
          var ans = (d.Answer || []);
          if (!ans.length) { out(span('dim', ';; no ' + type + ' records')); }
          ans.forEach(function (a) {
            out(span('val', pad(a.name.replace(/\.$/, ''), 26)) + ' ' + span('dim', pad(a.TTL, 6)) + ' ' +
                span('key', pad(RRTYPES[a.type] || a.type, 6)) + ' ' + esc(a.data));
          });
          out(span('comment', ';; via cloudflare-dns.com in ' + ms + ' ms'));
        });
      }
    },
    ping: {
      desc: 'HTTPS round-trip (live)', usage: '<host>',
      run: function (args) {
        var host = (args[0] || '').replace(/^https?:\/\//i, '').replace(/[\/?#].*$/, '').toLowerCase();
        if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) { err('usage: ping <host>   e.g. ping github.com'); return; }
        var count = 4, times = [], seq = 0, my = job;
        out(span('dim', 'PING ' + host + ' over HTTPS — browsers cannot send ICMP, so this times a request.'));
        function one() {
          if (my.cancelled) return Promise.resolve();
          if (seq >= count) {
            if (times.length) {
              var min = Math.min.apply(null, times), max = Math.max.apply(null, times);
              var avg = times.reduce(function (a, b) { return a + b; }, 0) / times.length;
              out(span('comment', '--- ' + host + ': ' + count + ' sent, ' + times.length + ' answered, rtt min/avg/max = ' +
                  min + '/' + Math.round(avg) + '/' + max + ' ms'));
            } else {
              err('--- ' + host + ': no answers');
            }
            return Promise.resolve();
          }
          seq++;
          var t0 = performance.now();
          return timeout(fetch('https://' + host + '/favicon.ico?_=' + Date.now() + seq, { mode: 'no-cors', cache: 'no-store' }), 5000)
            .then(function () {
              if (my.cancelled) return;
              var ms = Math.round(performance.now() - t0);
              times.push(ms);
              out('reply from ' + span('val', host) + ': seq=' + seq + ' time=' + span('ok', ms + ' ms') + (seq === 1 ? span('dim', '  (includes DNS + TLS setup)') : ''));
            }, function () {
              if (my.cancelled) return;
              out('seq=' + seq + ' ' + span('warn', 'no reply'));
            })
            .then(function () { return my.cancelled ? null : sleep(seq < count ? 700 : 0).then(one); });
        }
        return one();
      }
    },

    open: {
      desc: 'go to a page or tool', usage: '<name>',
      run: function (args) {
        var key = slug(args.join(' '));
        var targets = openTargets();
        if (!key) { out(span('dim', 'open one of: ') + Object.keys(targets).slice(0, 9).join(', ') + ', or any tool name'); return; }
        var url = targets[key];
        if (!url) {
          var hit = Object.keys(targets).filter(function (k) { return k.indexOf(key) > -1; });
          if (hit.length === 1) url = targets[hit[0]];
          else if (hit.length > 1) { out(span('dim', 'did you mean: ') + esc(hit.slice(0, 6).join(', '))); return; }
        }
        if (!url) { err('open: nothing called "' + args.join(' ') + '" — try: open tools'); return; }
        if (url.charAt(0) === '#') {
          outText('Scrolling to ' + url.slice(1) + '…');
          var el = document.querySelector(url);
          if (el) el.scrollIntoView({ behavior: 'smooth' });
          return;
        }
        if (/^https?:/.test(url) && url.indexOf(location.origin) !== 0) {
          outText('Opening ' + url + ' in a new tab…');
          window.open(url, '_blank', 'noopener');
          return;
        }
        outText('Opening ' + url + '…');
        setTimeout(function () { location.href = url; }, 350);
      }
    },
    theme: {
      desc: 'toggle light / dark',
      run: function () {
        var btn = document.getElementById('themeToggle');
        if (btn) btn.click();
        outText('Theme: ' + (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'));
      }
    },
    clear: { desc: 'clear the screen', run: function () { clearScreen(); } },
    history: {
      desc: 'commands you typed',
      run: function () { history.forEach(function (h, i) { out(span('dim', pad(i + 1, 4)) + esc(h)); }); }
    },
    exit: { desc: 'back to the demo', run: function () { outText('logout'); setTimeout(stop, 450); return 'exit'; } },

    neofetch: {
      desc: 'system info',
      run: function () {
        // Logo and info sit side by side in one block, so the logo can use tight
        // line spacing (box-drawing characters join up) without squashing the text.
        var logo = [
          '╭────────────╮',
          '│ $ _        │',
          '│            │',
          '│            │',
          '╰─────┬┬─────╯',
          '   ───┴┴───   '
        ].join('\n');
        var years = new Date().getFullYear() - 2013;
        var info = [
          span('ps-user', USER + '@' + HOST),
          span('dim', '-----------------'),
          span('key', 'Role') + ': IT Support Specialist',
          span('key', 'Host') + ': ' + esc(location.host || 'localhost'),
          span('key', 'Uptime') + ': ' + years + ' years in IT (since 2013)',
          span('key', 'Shell') + ': tsh 1.0 (in your browser)',
          span('key', 'Client') + ': ' + esc(browserName() + ' on ' + osName()),
          span('key', 'Display') + ': ' + screen_w() + ' · ' + (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark') + ' theme',
          span('key', 'Location') + ': Myanmar',
          span('key', 'Tools') + ': ' + TOOLS.length + ' free tools · ' + span('dim', 'type tools'),
          ['#ff5f56', '#ffbd2e', '#27c93f', '#34ff76', '#22d3ee', '#a78bfa'].map(function (c) {
            return '<span class="swatch" style="background:' + c + '"></span>';
          }).join('')
        ];
        out('<span class="nf"><span class="nf-logo">' + esc(logo) + '</span><span class="nf-info">' +
            info.map(function (l) { return '<span>' + l + '</span>'; }).join('') + '</span></span>');
      }
    },
    matrix: { desc: 'follow the white rabbit', run: function () { return matrix(); } },
    date: { desc: 'current time', run: function () { outText(new Date().toString()); } },
    uptime: {
      desc: 'how long you have been here',
      run: function () {
        var s = Math.round((Date.now() - started) / 1000);
        outText('session up ' + Math.floor(s / 60) + 'm ' + (s % 60) + 's · career up since 2013 · load: coffee');
      }
    },
    echo: { desc: 'print text', usage: '<text>', run: function (args, raw) { outText(raw.replace(/^\s*echo\s?/, '')); } }
  };

  // Answers to things people try, without cluttering `help`.
  var EASTER = {
    sudo: function () { err(USER + ' is not in the sudoers file. This incident will be reported.'); },
    su: function () { err('su: Authentication failure'); },
    rm: function (args) {
      if (args.join(' ').indexOf('-rf') > -1) err('rm: nice try. This is a static site — there is nothing to delete.');
      else err('rm: read-only file system');
    },
    nmap: function () { out(span('dim', 'This server is a static page in your browser. For real recon, try ') + link('ssl-certificate-checker', '/tools/ssl-certificate-checker/') + span('dim', ' or ') + link('whois-lookup', '/tools/whois-lookup/')); },
    vim: function () { outText('You are now trapped in vim. Just kidding — try nano. (Just kidding again.)'); },
    nano: function () { outText('No editor here, only reading. Try: cat about.txt'); },
    hack: function () { outText('Access granted… to the blog:'); COMMANDS.blog.run([]); },
    hello: function () { outText('Hi! 👋 Type help to look around.'); },
    hi: function () { outText('Hi! 👋 Type help to look around.'); },
    mingalaba: function () { outText('မင်္ဂလာပါ 🙏  Type help to look around.'); },
    ssh: function () { err('ssh: connect to host: permission denied (publickey)'); }
  };

  var RRTYPES = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 43: 'DS', 48: 'DNSKEY', 65: 'HTTPS', 257: 'CAA' };

  /* ---------- Async helpers ---------- */

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function timeout(p, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
      p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }
  function getJSON(url, opts) {
    return timeout(fetch(url, opts || {}), 8000).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function browserName() {
    var ua = navigator.userAgent;
    if (/Edg\//.test(ua)) return 'Edge';
    if (/OPR\//.test(ua)) return 'Opera';
    if (/Firefox\//.test(ua)) return 'Firefox';
    if (/Chrome\//.test(ua)) return 'Chrome';
    if (/Safari\//.test(ua)) return 'Safari';
    return 'a browser';
  }
  function osName() {
    var ua = navigator.userAgent;
    if (/Android/.test(ua)) return 'Android';
    if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
    if (/Windows/.test(ua)) return 'Windows';
    if (/Mac OS X/.test(ua)) return 'macOS';
    if (/Linux/.test(ua)) return 'Linux';
    return 'an unknown OS';
  }
  function screen_w() { return window.screen ? window.screen.width + '×' + window.screen.height : '?'; }

  /* ---------- matrix ---------- */

  function matrix() {
    var my = job;
    var canvas = document.createElement('canvas');
    canvas.className = 'term-matrix';
    term.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var w = canvas.width = term.clientWidth;
    var h = canvas.height = term.clientHeight;
    var size = 14, cols = Math.ceil(w / size), drops = [];
    for (var i = 0; i < cols; i++) drops[i] = Math.random() * -40;
    var chars = 'アカサタナハマヤラワ0123456789ABCDEFｱｲｳｴｵ$#*+=<>'.split('');
    var end = Date.now() + 6000;
    outText('Wake up, ' + USER + '… (any key stops it)', 'dim');
    return new Promise(function (resolve) {
      function frame() {
        if (my.cancelled || Date.now() > end) {
          canvas.remove();
          resolve();
          return;
        }
        ctx.fillStyle = 'rgba(5, 10, 7, 0.16)';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#34ff76';
        ctx.font = size + 'px "JetBrains Mono", monospace';
        for (var c = 0; c < cols; c++) {
          var ch = chars[Math.floor(Math.random() * chars.length)];
          ctx.fillText(ch, c * size, drops[c] * size);
          if (drops[c] * size > h && Math.random() > 0.96) drops[c] = 0;
          drops[c] += 1;
        }
        setTimeout(function () { requestAnimationFrame(frame); }, 45);
      }
      frame();
    });
  }

  /* ---------- Prompt line ---------- */

  function renderPrompt() {
    if (!promptLine) return;
    var v = input.value;
    var pos = input.selectionStart == null ? v.length : input.selectionStart;
    var before = v.slice(0, pos), at = v.charAt(pos) || ' ', after = v.slice(pos + 1);
    promptLine.innerHTML = ps1() + esc(before) + '<span class="tcur">' + esc(at) + '</span>' + esc(after);
    scrollDown();
  }

  function newPrompt() {
    promptLine = document.createElement('div');
    promptLine.className = 'line prompt-line';
    screen.appendChild(promptLine);
    input.value = '';
    renderPrompt();
  }

  function freezePrompt(text, suffix) {
    // Turn the live prompt into a plain history line.
    promptLine.className = 'line';
    promptLine.innerHTML = ps1() + esc(text) + (suffix || '');
    promptLine = null;
  }

  function clearScreen() {
    while (screen.firstChild) screen.removeChild(screen.firstChild);
    promptLine = null;
  }

  /* ---------- Running commands ---------- */

  function parse(raw) {
    var args = [], m, re = /"([^"]*)"|'([^']*)'|(\S+)/g;
    while ((m = re.exec(raw))) args.push(m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]);
    return args;
  }

  function execute(raw) {
    var text = raw.trim();
    freezePrompt(raw);
    if (text) {
      if (history[history.length - 1] !== text) history.push(text);
      if (history.length > 100) history.shift();
    }
    hIndex = history.length;
    draft = '';
    if (!text) { newPrompt(); return; }

    var args = parse(text);
    var name = args.shift().toLowerCase();
    // Let `cat profile.yml`-style muscle memory work for the common aliases.
    if (name === 'll' || name === 'dir') name = 'ls';
    if (name === 'cls') name = 'clear';
    if (name === 'ifconfig' || name === 'ipconfig' || (name === 'curl' && /ifconfig|ipinfo|icanhazip/.test(text))) name = 'myip';
    if (name === 'nslookup' || name === 'host') name = 'dig';
    if (name === 'man') { name = 'help'; }

    var cmd = COMMANDS[name];
    var result;
    try {
      if (cmd) result = (job = { cancelled: false }, cmd.run(args, text));
      else if (EASTER[name]) EASTER[name](args);
      else err(name + ': command not found. Type help for a list.');
    } catch (e) {
      err(name + ': ' + (e && e.message ? e.message : 'failed'));
    }

    if (result === 'exit') return;
    if (result && typeof result.then === 'function') {
      term.classList.add('busy');
      var my = job;
      result.catch(function (e) {
        if (!my.cancelled) err(name + ': ' + (e && e.message === 'timeout' ? 'timed out' : 'request failed — the service may be down or blocked'));
      }).then(function () {
        if (my.cancelled || !live) return;
        job = null;
        term.classList.remove('busy');
        newPrompt();
      });
    } else {
      job = null;
      if (live) newPrompt();
    }
  }

  function cancelJob() {
    if (!job) return false;
    job.cancelled = true;
    job = null;
    term.classList.remove('busy');
    out('^C');
    newPrompt();
    return true;
  }

  /* ---------- Tab completion ---------- */

  function complete() {
    var v = input.value;
    var parts = v.split(/\s+/);
    var word = parts[parts.length - 1];
    var options;
    if (parts.length === 1) {
      options = Object.keys(COMMANDS).filter(function (c) { return c.indexOf(word.toLowerCase()) === 0; });
      if (options.length === 1) { input.value = options[0] + ' '; renderPrompt(); return; }
    } else {
      var cmd = parts[0].toLowerCase();
      if (cmd === 'open') {
        options = Object.keys(openTargets()).filter(function (k) { return k.indexOf(word.toLowerCase()) === 0; });
      } else if (cmd === 'cat' || cmd === 'cd' || cmd === 'ls') {
        var slash = word.lastIndexOf('/');
        var dirPart = slash > -1 ? word.slice(0, slash + 1) : '';
        var base = word.slice(slash + 1);
        var list = fsDir(resolve(dirPart || '.')) || [];
        if (cmd === 'cd') list = list.filter(function (n) { return /\/$/.test(n); });
        options = list.filter(function (n) { return n.indexOf(base) === 0; }).map(function (n) { return dirPart + n; });
      } else if (cmd === 'dig' && parts.length === 3) {
        options = ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME', 'SOA', 'CAA'].filter(function (t) { return t.indexOf(word.toUpperCase()) === 0; });
      } else {
        options = [];
      }
      if (options.length === 1) {
        parts[parts.length - 1] = options[0];
        input.value = parts.join(' ') + (/\/$/.test(options[0]) ? '' : ' ');
        renderPrompt();
        return;
      }
    }
    if (!options || !options.length) return;
    // Several matches: fill the common prefix, then list them like bash does.
    var prefix = options.reduce(function (a, b) { var i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); });
    if (prefix.length > word.length) {
      parts[parts.length - 1] = prefix;
      input.value = parts.join(' ');
      renderPrompt();
      return;
    }
    var typed = input.value;
    freezePrompt(typed);
    out(options.map(function (o) { return /\/$/.test(o) ? span('dir', o) : esc(o); }).join('  '));
    newPrompt();
    input.value = typed;
    renderPrompt();
  }

  /* ---------- Live mode ---------- */

  function start() {
    if (live) return;
    live = true;
    body.dispatchEvent(new CustomEvent('term:stop'));
    term.classList.add('is-live');
    body.classList.add('interactive');
    demo.hidden = true;
    if (hint) hint.textContent = 'live · type exit to leave';

    screen = document.createElement('div');
    screen.className = 'term-live';
    screen.setAttribute('role', 'log');
    screen.setAttribute('aria-live', 'polite');
    body.appendChild(screen);
    promptLine = null;
    cwd = '~';

    out(span('cmd', 'tsh 1.0') + span('dim', ' — you are live on ' + HOST + '. Last login: ' + new Date().toLocaleString()));
    out('Type ' + span('cmd', 'help') + ' for commands, or try ' + span('cmd', 'neofetch') + ' · ' + span('cmd', 'myip') + ' · ' + span('cmd', 'dig github.com') + ' · ' + span('cmd', 'blog'));
    out('');
    newPrompt();
  }

  function stop() {
    if (!live) return;
    if (job) { job.cancelled = true; job = null; }
    live = false;
    term.classList.remove('is-live', 'busy', 'blurred');
    body.classList.remove('interactive');
    if (screen) { screen.remove(); screen = null; }
    promptLine = null;
    demo.hidden = false;
    if (hint) hint.innerHTML = '&#9656; click to type';
    input.blur();
    body.scrollTop = 0;
    body.dispatchEvent(new CustomEvent('term:start'));
  }

  function focusInput() {
    // preventScroll: the input sits at the card's edge; don't let the page jump.
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
  }

  /* ---------- Wiring ---------- */

  term.addEventListener('click', function (e) {
    if (e.target.closest('a')) return;           // let links in output work
    if (window.getSelection && String(window.getSelection())) return;  // allow copying text
    if (!live) start();
    focusInput();
  });

  // Keyboard users: focus the card with Tab, then Enter or any printable key goes live.
  term.addEventListener('keydown', function (e) {
    if (e.target !== term) return;
    if (e.key === 'Enter' || e.key === ' ' || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) {
      e.preventDefault();
      if (!live) start();
      focusInput();
      if (e.key.length === 1 && e.key !== ' ') { input.value = e.key; renderPrompt(); }
    }
  });

  input.addEventListener('input', renderPrompt);
  input.addEventListener('select', renderPrompt);
  input.addEventListener('keyup', function (e) {
    if (/^Arrow|^Home$|^End$/.test(e.key)) renderPrompt();
  });
  input.addEventListener('focus', function () { term.classList.remove('blurred'); if (!live) start(); renderPrompt(); });
  input.addEventListener('blur', function () { if (live) term.classList.add('blurred'); });

  input.addEventListener('keydown', function (e) {
    if (e.isComposing || e.keyCode === 229) return;   // IME (e.g. Burmese keyboards) is mid-word
    if (!live) return;

    // A running command owns the keyboard: Ctrl+C or any key on `matrix` stops it.
    if (job) {
      if ((e.ctrlKey && e.key.toLowerCase() === 'c') || e.key === 'Escape' || term.querySelector('.term-matrix')) {
        e.preventDefault();
        cancelJob();
      } else {
        e.preventDefault();
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      execute(input.value);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      complete();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!history.length) return;
      if (hIndex === history.length) draft = input.value;
      hIndex = Math.max(0, hIndex - 1);
      input.value = history[hIndex];
      input.setSelectionRange(input.value.length, input.value.length);
      renderPrompt();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (hIndex >= history.length) return;
      hIndex++;
      input.value = hIndex === history.length ? draft : history[hIndex];
      input.setSelectionRange(input.value.length, input.value.length);
      renderPrompt();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      var keep = input.value;
      clearScreen();
      newPrompt();
      input.value = keep;
      renderPrompt();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      if (input.selectionStart !== input.selectionEnd) return;  // a real copy
      e.preventDefault();
      freezePrompt(input.value, '^C');
      newPrompt();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'u') {
      e.preventDefault();
      input.value = input.value.slice(input.selectionStart);
      input.setSelectionRange(0, 0);
      renderPrompt();
    } else if (e.key === 'Escape') {
      input.blur();
    }
  });
})();
