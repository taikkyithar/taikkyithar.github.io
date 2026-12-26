/* =============================================================
   Internet Speed Test — latency, jitter, download, upload

   Talks straight to Cloudflare's public speed-test endpoints,
   which allow cross-origin requests and Resource Timing:
     GET  https://speed.cloudflare.com/__down?bytes=N
     POST https://speed.cloudflare.com/__up
   (/meta is not readable cross-origin, so it is not used.)

   • Latency: one warm-up, then 10 sequential bytes=0 requests.
     Each is timed with Resource Timing (responseStart −
     requestStart) minus the server processing time Cloudflare
     reports in Server-Timing; the median is shown. Jitter is the
     mean absolute difference between consecutive samples.
   • Download: up to four parallel fetch streams, read chunk by
     chunk so partial transfers count. Request size grows from
     100 kB to 25 MB with the measured speed. The first 30% of the
     run (TCP slow start) is left out of the final figure.
   • Upload: the same with XHR, whose upload progress events let
     partial transfers count too.
   • Latency under load: a small request every 500 ms during the
     transfers.
   • The data-centre code comes from the cf-meta-colo header of
     the __up response, which Cloudflare exposes cross-origin. If
     it is missing, nothing is shown.

   Nothing is stored or sent anywhere else.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var startBtn  = $('#stStart');
  var startText = $('#stStartText');
  var cancelBtn = $('#stCancel');
  var saverEl   = $('#stSaver');
  var numEl     = $('#stNum');
  var unitEl    = $('#stUnit');
  var phaseEl   = $('#stPhase');
  var fillEl    = $('#stFill');
  var trackEl   = $('#stTrack');
  var ticksEl   = $('#stTicks');
  var barEl     = $('#stBar');
  var metaEl    = $('#stMeta');
  var errorBox  = $('#stError');
  var summary   = $('#stSummary');
  var summaryTx = $('#stSummaryText');
  var copyBtn   = $('#stCopy');
  var toast     = $('#toast');
  var toastText = $('#toastText');
  var out = {
    down: $('#stDown'), downSub: $('#stDownSub'), cardDown: $('#stCardDown'),
    up: $('#stUp'), upSub: $('#stUpSub'), cardUp: $('#stCardUp'),
    ping: $('#stPing'), pingSub: $('#stPingSub'), cardPing: $('#stCardPing'),
    jitter: $('#stJitter'), jitterSub: $('#stJitterSub'), cardJitter: $('#stCardJitter')
  };

  if (!startBtn || !fillEl) return;

  var BASE = 'https://speed.cloudflare.com';
  var SIZES = [1e5, 1e6, 1e7, 2.5e7];
  var PINGS = 10;
  var CFG = {
    normal: { maxDur: 10000, minDur: 4000, capDown: 250e6, capUp: 100e6 },
    saver:  { maxDur: 6000,  minDur: 3000, capDown: 25e6,  capUp: 10e6 }
  };

  // A few common Cloudflare locations, for a friendlier label. Any other
  // code is shown as-is.
  var COLOS = {
    AMS: 'Amsterdam', ARN: 'Stockholm', ATL: 'Atlanta', BKK: 'Bangkok', BOM: 'Mumbai', BOS: 'Boston', CDG: 'Paris',
    CGK: 'Jakarta', DEL: 'New Delhi', DEN: 'Denver', DFW: 'Dallas', DUB: 'Dublin', DXB: 'Dubai', EWR: 'Newark',
    FRA: 'Frankfurt', GRU: 'São Paulo', HAN: 'Hanoi', HKG: 'Hong Kong', IAD: 'Ashburn', ICN: 'Seoul', IST: 'Istanbul',
    JNB: 'Johannesburg', KUL: 'Kuala Lumpur', LAX: 'Los Angeles', LHR: 'London', MAD: 'Madrid', MAN: 'Manchester',
    MEL: 'Melbourne', MIA: 'Miami', MNL: 'Manila', MXP: 'Milan', NRT: 'Tokyo', ORD: 'Chicago', PRG: 'Prague',
    RGN: 'Yangon', SEA: 'Seattle', SGN: 'Ho Chi Minh City', SIN: 'Singapore', SJC: 'San Jose', SYD: 'Sydney',
    TPE: 'Taipei', VIE: 'Vienna', WAW: 'Warsaw', YUL: 'Montréal', YYZ: 'Toronto', ZRH: 'Zurich', KIX: 'Osaka',
    MAA: 'Chennai', BLR: 'Bangalore', CPH: 'Copenhagen', HEL: 'Helsinki', OSL: 'Oslo', LIS: 'Lisbon', ATH: 'Athens',
    CAI: 'Cairo', LOS: 'Lagos', NBO: 'Nairobi', SCL: 'Santiago', BOG: 'Bogotá', EZE: 'Buenos Aires', AKL: 'Auckland',
    PNH: 'Phnom Penh', DAC: 'Dhaka', KHI: 'Karachi', CMB: 'Colombo', KTM: 'Kathmandu'
  };

  /* ---------- Helpers ---------- */
  function now() { return performance.now(); }
  function median(a) {
    if (!a.length) return NaN;
    var s = a.slice().sort(function (x, y) { return x - y; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function fmtMbps(v) {
    if (!isFinite(v)) return '—';
    if (v === 0) return '0';
    if (v < 1) return v.toFixed(2);
    if (v < 100) return v.toFixed(1);
    return String(Math.round(v));
  }
  function fmtMs(v) { return !isFinite(v) ? '—' : v < 10 ? v.toFixed(1) : String(Math.round(v)); }
  function fmtMB(b) { return b < 1e6 ? (b / 1e3).toFixed(0) + ' kB' : b < 1e8 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e6) + ' MB'; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* ---------- Gauge ---------- */
  var CX = 100, CY = 100, R = 80, A0 = 135, SWEEP = 270, MAXV = 1000;
  var ARC_LEN = Math.PI * R * SWEEP / 180;
  function pt(deg, r) {
    var a = deg * Math.PI / 180;
    return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
  }
  function frac(v) { return Math.min(1, Math.log(1 + Math.max(0, v)) / Math.log(1 + MAXV)); }
  (function initGauge() {
    var s = pt(A0, R), e = pt(A0 + SWEEP, R);
    var d = 'M' + s[0].toFixed(2) + ' ' + s[1].toFixed(2) + ' A' + R + ' ' + R + ' 0 1 1 ' + e[0].toFixed(2) + ' ' + e[1].toFixed(2);
    trackEl.setAttribute('d', d);
    fillEl.setAttribute('d', d);
    fillEl.style.strokeDasharray = ARC_LEN.toFixed(2);
    fillEl.style.strokeDashoffset = ARC_LEN.toFixed(2);
    var html = '';
    [0, 1, 5, 10, 50, 100, 500, 1000].forEach(function (v) {
      var p = pt(A0 + SWEEP * frac(v), R - 20);
      html += '<text class="st-tick" x="' + p[0].toFixed(1) + '" y="' + (p[1] + 3).toFixed(1) + '" text-anchor="middle">' + (v === 1000 ? '1G' : v) + '</text>';
    });
    ticksEl.innerHTML = html;
  })();
  function setGauge(v, unit) {
    fillEl.style.strokeDashoffset = (ARC_LEN * (1 - frac(v))).toFixed(2);
    numEl.textContent = unit === 'ms' ? fmtMs(v) : fmtMbps(v);
    unitEl.textContent = unit || 'Mbps';
  }

  /* ---------- Test state ---------- */
  var run = null;   // { id, cancelled, ctrls:Set, xhrs:Set, bytesDown, bytesUp }

  function track(ctrl) { if (run) run.ctrls.push(ctrl); return ctrl; }
  function abortAll() {
    if (!run) return;
    run.ctrls.forEach(function (c) { try { c.abort(); } catch (e) { /* ignore */ } });
    run.xhrs.forEach(function (x) { try { x.abort(); } catch (e) { /* ignore */ } });
    run.ctrls = []; run.xhrs = [];
  }
  function checkCancel(r) { if (r.cancelled) throw new Error('cancelled'); }

  /* ---------- Latency ---------- */
  function serverMs(entry) {
    var best = 0;
    (entry && entry.serverTiming || []).forEach(function (t) {
      if (/^cfSpeed|^cfRequestDuration/.test(t.name) && t.duration > best) best = t.duration;
    });
    return best;
  }
  // One bytes=0 request; resolves to milliseconds or NaN.
  function ping(r, timeout) {
    var url = BASE + '/__down?bytes=0&r=' + uid();
    var ctrl = track(new AbortController());
    var t0 = now();
    var timer = setTimeout(function () { ctrl.abort(); }, timeout || 5000);
    return fetch(url, { cache: 'no-store', signal: ctrl.signal, credentials: 'omit' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.arrayBuffer();
    }).then(function () {
      clearTimeout(timer);
      var wall = now() - t0;
      var e = performance.getEntriesByName(url)[0];
      var v = wall;
      if (e && e.responseStart > 0 && e.requestStart > 0) v = e.responseStart - e.requestStart - serverMs(e);
      return Math.max(0.1, v);
    }, function () { clearTimeout(timer); return NaN; });
  }

  function findColo(r) {
    var ctrl = track(new AbortController());
    setTimeout(function () { ctrl.abort(); }, 5000);
    return fetch(BASE + '/__up', { method: 'POST', body: 'x', signal: ctrl.signal, credentials: 'omit', headers: { 'Content-Type': 'text/plain' } })
      .then(function (res) { return res.headers.get('cf-meta-colo') || ''; }, function () { return ''; })
      .then(function (c) { if (r) r.colo = /^[A-Z]{3}$/.test(c) ? c : ''; });
  }

  function measureLatency(r) {
    phaseEl.textContent = 'Latency';
    out.cardPing.classList.add('active');
    out.cardJitter.classList.add('active');
    var samples = [];
    return ping(r, 8000).then(function (first) {            // warm-up, not counted
      checkCancel(r);
      if (isNaN(first)) throw new Error('unreachable');
      var chain = Promise.resolve();
      for (var i = 0; i < PINGS; i++) {
        chain = chain.then(function () {
          checkCancel(r);
          return ping(r).then(function (v) {
            if (!isNaN(v)) {
              samples.push(v);
              setGauge(v, 'ms');
              out.ping.innerHTML = fmtMs(median(samples)) + '<small>ms</small>';
            }
            setBar(0.1 * samples.length / PINGS);
          });
        });
      }
      return chain;
    }).then(function () {
      checkCancel(r);
      if (samples.length < 3) throw new Error('unreachable');
      var j = 0;
      for (var k = 1; k < samples.length; k++) j += Math.abs(samples[k] - samples[k - 1]);
      r.ping = median(samples);
      r.jitter = j / (samples.length - 1);
      r.pingMin = Math.min.apply(null, samples);
      out.ping.innerHTML = fmtMs(r.ping) + '<small>ms</small>';
      out.pingSub.textContent = 'median of ' + samples.length + ', idle';
      out.jitter.innerHTML = fmtMs(r.jitter) + '<small>ms</small>';
      out.jitterSub.textContent = r.jitter < 5 ? 'steady' : r.jitter < 20 ? 'some variation' : 'unsteady';
      out.cardPing.classList.remove('active');
      out.cardJitter.classList.remove('active');
    });
  }

  /* ---------- Throughput (shared) ---------- */
  // Runs `startOne(size, onBytes)` in parallel workers until a stop rule
  // fires. Returns { mbps, bytes, loaded:[ms] }.
  function measureThroughput(r, dir, startOne) {
    var cfg = saverEl.checked ? CFG.saver : CFG.normal;
    var cap = dir === 'down' ? cfg.capDown : cfg.capUp;
    var t0 = now();
    var total = 0, samples = [[0, 0]], stopped = false, live = 0;
    var loaded = [];
    var streams = 1;

    function addBytes(n) {
      total += n;
      if (dir === 'down') r.bytesDown += n; else r.bytesUp += n;
    }
    function elapsed() { return now() - t0; }
    function rateBetween(ta, tb) {
      // bytes between two times (ms since start), from the sample list
      function at(t) {
        for (var i = samples.length - 1; i >= 0; i--) if (samples[i][0] <= t) return samples[i][1];
        return 0;
      }
      var dt = tb - ta;
      return dt > 0 ? (at(tb) - at(ta)) * 8 / dt / 1000 : 0;   // Mbps
    }
    function chooseSize() {
      var mbps = Math.max(live, 0.1);
      var target = mbps * 1e6 / 8 * 1.2 / streams;              // ~1.2 s per request
      var size = SIZES[0];
      SIZES.forEach(function (s) { if (s <= target) size = s; });
      return Math.min(size, Math.max(SIZES[0], cap - total));
    }

    return new Promise(function (resolve) {
      var ticker = setInterval(function () {
        var t = elapsed();
        samples.push([t, total]);
        live = rateBetween(Math.max(0, t - 1000), t);
        if (t > 300) setGauge(live, 'Mbps');
        var card = dir === 'down' ? out.down : out.up;
        card.innerHTML = fmtMbps(live) + '<small>Mbps</small>';
        metaEl.innerHTML = metaLine();
        var base = dir === 'down' ? 0.1 : 0.55;
        setBar(base + 0.45 * Math.min(1, t / cfg.maxDur));
        // More streams once the link proves it is not tiny.
        if (streams < 4 && t > 600 && live > 2) { streams = 4; for (var i = 1; i < 4; i++) worker(); }
        // Stop rules
        var steady = false;
        if (t >= cfg.minDur) {
          var a = rateBetween(t - 2000, t - 1000), b = rateBetween(t - 1000, t);
          steady = a > 0 && Math.abs(b - a) / a < 0.05;
        }
        if (t >= cfg.maxDur || total >= cap || steady || r.cancelled) finish();
      }, 200);

      var pinger = setInterval(function () {
        ping(r, 3000).then(function (v) { if (!stopped && !isNaN(v)) loaded.push(v); });
      }, 500);

      function finish() {
        if (stopped) return;
        stopped = true;
        clearInterval(ticker);
        clearInterval(pinger);
        abortAll();
        var t = elapsed();
        samples.push([t, total]);
        var from = t * 0.3;
        var mbps = rateBetween(from, t);
        resolve({ mbps: mbps, bytes: total, loaded: loaded, dur: t });
      }

      function worker() {
        if (stopped || r.cancelled) return;
        if (total >= cap) return;
        var size = chooseSize();
        startOne(size, addBytes).then(function () {
          if (!stopped) worker();
        }, function () {
          if (!stopped) setTimeout(worker, 300);
        });
      }
      worker();
    });
  }

  function downloadOne(size, onBytes) {
    var ctrl = track(new AbortController());
    return fetch(BASE + '/__down?bytes=' + size + '&r=' + uid(), { cache: 'no-store', signal: ctrl.signal, credentials: 'omit' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        if (!res.body || !res.body.getReader) return res.arrayBuffer().then(function (b) { onBytes(b.byteLength); });
        var reader = res.body.getReader();
        function pump() {
          return reader.read().then(function (c) {
            if (c.done) return;
            onBytes(c.value.byteLength);
            return pump();
          });
        }
        return pump();
      });
  }

  var noise = null;
  function payload(size) {
    if (!noise) {
      noise = new Uint8Array(1 << 20);
      for (var o = 0; o < noise.length; o += 65536) crypto.getRandomValues(noise.subarray(o, o + 65536));
    }
    var parts = [], left = size;
    while (left > 0) { var n = Math.min(left, noise.length); parts.push(n === noise.length ? noise : noise.subarray(0, n)); left -= n; }
    return new Blob(parts, { type: 'application/octet-stream' });
  }
  function uploadOne(size, onBytes) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var sent = 0;
      if (run) run.xhrs.push(xhr);
      xhr.open('POST', BASE + '/__up?r=' + uid());
      xhr.upload.onprogress = function (e) { onBytes(e.loaded - sent); sent = e.loaded; };
      xhr.onload = function () {
        if (sent < size) { onBytes(size - sent); sent = size; }
        if (xhr.status >= 200 && xhr.status < 300) resolve(); else reject(new Error('HTTP ' + xhr.status));
      };
      xhr.onerror = xhr.onabort = function () { reject(new Error('aborted')); };
      xhr.send(payload(size));
    });
  }

  /* ---------- UI ---------- */
  function setBar(f) { barEl.style.width = (Math.max(0, Math.min(1, f)) * 100).toFixed(1) + '%'; }
  function serverLabel(r) {
    if (!r || !r.colo) return '';
    return 'Cloudflare ' + r.colo + (COLOS[r.colo] ? ' (' + COLOS[r.colo] + ')' : '');
  }
  function metaLine() {
    if (!run) return '';
    var used = run.bytesDown + run.bytesUp;
    var s = serverLabel(run);
    return (s ? 'Server: <strong>' + s + '</strong> · ' : '') + 'Data used: <strong>' + fmtMB(used) + '</strong>';
  }
  function resetCards() {
    ['down', 'up', 'ping', 'jitter'].forEach(function (k) { out[k].textContent = '—'; out[k + 'Sub'].textContent = ''; });
    ['cardDown', 'cardUp', 'cardPing', 'cardJitter'].forEach(function (k) { out[k].classList.remove('active'); });
  }
  function setRunning(on) {
    startBtn.hidden = on;
    cancelBtn.hidden = !on;
    saverEl.disabled = on;
  }
  function showError(msg) { errorBox.textContent = msg; errorBox.classList.add('show'); }
  function clearError() { errorBox.textContent = ''; errorBox.classList.remove('show'); }

  function loadedText(a) { return a.length ? 'under load ' + fmtMs(median(a)) + ' ms' : ''; }

  function start() {
    abortAll();
    var r = run = { cancelled: false, ctrls: [], xhrs: [], bytesDown: 0, bytesUp: 0, colo: '' };
    clearError();
    summary.hidden = true;
    resetCards();
    setRunning(true);
    setGauge(0, 'ms');
    setBar(0);
    try { performance.setResourceTimingBufferSize(5000); performance.clearResourceTimings(); } catch (e) { /* old browser */ }
    metaEl.textContent = 'Connecting to speed.cloudflare.com…';

    findColo(r).then(function () {
      checkCancel(r);
      metaEl.innerHTML = metaLine() || 'Measuring latency…';
      return measureLatency(r);
    }).then(function () {
      checkCancel(r);
      phaseEl.textContent = 'Download';
      out.cardDown.classList.add('active');
      return measureThroughput(r, 'down', downloadOne);
    }).then(function (d) {
      checkCancel(r);
      r.down = d.mbps; r.downLoaded = median(d.loaded);
      out.down.innerHTML = fmtMbps(d.mbps) + '<small>Mbps</small>';
      out.downSub.textContent = loadedText(d.loaded);
      out.cardDown.classList.remove('active');
      phaseEl.textContent = 'Upload';
      out.cardUp.classList.add('active');
      setGauge(0, 'Mbps');
      return sleep(300).then(function () { return measureThroughput(r, 'up', uploadOne); });
    }).then(function (u) {
      checkCancel(r);
      r.up = u.mbps; r.upLoaded = median(u.loaded);
      out.up.innerHTML = fmtMbps(u.mbps) + '<small>Mbps</small>';
      out.upSub.textContent = loadedText(u.loaded);
      out.cardUp.classList.remove('active');
      finishRun(r);
    }).catch(function (err) {
      if (run !== r) return;
      abortAll();
      setRunning(false);
      phaseEl.textContent = r.cancelled ? 'Cancelled' : 'Error';
      setGauge(0, 'Mbps');
      setBar(0);
      ['cardDown', 'cardUp', 'cardPing', 'cardJitter'].forEach(function (k) { out[k].classList.remove('active'); });
      if (r.cancelled) {
        metaEl.innerHTML = 'Test cancelled. ' + metaLine();
      } else if (err && err.message === 'unreachable') {
        showError('Could not reach speed.cloudflare.com. An ad blocker, firewall, school or office network, or being offline can block it. Allow speed.cloudflare.com and try again.');
        metaEl.textContent = '';
      } else {
        showError('The test stopped unexpectedly: ' + (err && err.message || err) + '. Try again.');
      }
      startText.textContent = 'Start test';
    });
  }

  function finishRun(r) {
    setRunning(false);
    setBar(1);
    phaseEl.textContent = 'Done';
    setGauge(r.down, 'Mbps');
    numEl.textContent = fmtMbps(r.down);
    unitEl.textContent = 'Mbps download';
    startText.textContent = 'Test again';
    metaEl.innerHTML = metaLine() + (saverEl.checked ? ' · data saver on' : '');
    var d = new Date();
    var lines = [
      'Internet speed test — ' + d.toLocaleString(),
      'Download: ' + fmtMbps(r.down) + ' Mbps',
      'Upload:   ' + fmtMbps(r.up) + ' Mbps',
      'Latency:  ' + fmtMs(r.ping) + ' ms (jitter ' + fmtMs(r.jitter) + ' ms)'
    ];
    if (isFinite(r.downLoaded) || isFinite(r.upLoaded)) {
      lines.push('Latency under load: ' + fmtMs(r.downLoaded) + ' ms download, ' + fmtMs(r.upLoaded) + ' ms upload');
    }
    if (r.colo) lines.push('Server:   ' + serverLabel(r));
    lines.push('Data used: ' + fmtMB(r.bytesDown + r.bytesUp));
    lines.push('Measured with speed.cloudflare.com at ' + location.origin + location.pathname);
    summaryTx.textContent = lines.join('\n');
    summary.hidden = false;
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

  /* ---------- Wiring ---------- */
  startBtn.addEventListener('click', start);
  cancelBtn.addEventListener('click', function () {
    if (!run) return;
    run.cancelled = true;
    abortAll();
  });
  copyBtn.addEventListener('click', function () {
    writeClipboard(summaryTx.textContent).then(function () {
      showToast('Copied results');
      copyBtn.classList.add('copied');
      window.setTimeout(function () { copyBtn.classList.remove('copied'); }, 1200);
    }).catch(function () { showToast('Copy failed'); });
  });
  if (/(^|[?&])saver=1/.test(location.search)) saverEl.checked = true;
  var conn = navigator.connection;
  if (conn && (conn.saveData || conn.type === 'cellular') && !saverEl.checked) {
    saverEl.checked = true;
    metaEl.textContent = 'Data saver is on because your browser reports a mobile or data-saving connection. Turn it off for a fuller test.';
  }
})();
