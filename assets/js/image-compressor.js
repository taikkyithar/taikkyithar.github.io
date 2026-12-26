/* =============================================================
   Image Compressor & Converter

   Everything happens in this tab — no image is ever uploaded:
     decode  → createImageBitmap(file, { imageOrientation: 'from-image' })
               (falls back to an <img>, which also honours EXIF
               orientation in every current browser)
     resize  → draw onto a <canvas> at the target size
     encode  → canvas.toBlob(type, quality)

   Re-encoding through a canvas keeps only pixels, so EXIF, GPS,
   camera data and colour profiles are all dropped.

   Output formats are feature-detected: a browser that cannot encode
   a type silently returns PNG from toBlob(), so each type is tried
   once on a 1×1 canvas and only real encoders are offered.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var drop      = $('#imgDrop');
  var input     = $('#imgInput');
  var fmtSel    = $('#imgFormat');
  var quality   = $('#imgQuality');
  var qualVal   = $('#imgQualityVal');
  var maxW      = $('#imgMaxW');
  var maxH      = $('#imgMaxH');
  var preset    = $('#imgPreset');
  var errEl     = $('#imgErr');
  var fmtNote   = $('#imgFormatNote');
  var results   = $('#imgResults');
  var list      = $('#imgList');
  var summary   = $('#imgSummary');
  var zipBtn    = $('#imgZip');
  var clearBtn  = $('#imgClear');
  var toast     = $('#toast');
  var toastText = $('#toastText');

  if (!drop || !list) return;

  var SCRIPT_BASE = ((document.currentScript && document.currentScript.src) || '').replace(/[^\/]*$/, '');
  var MAX_PIXELS = 16777216;       // iOS Safari canvas limit (4096 × 4096)
  var EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };
  var LABEL = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/avif': 'AVIF' };

  var supported = { 'image/jpeg': true, 'image/png': true, 'image/webp': false, 'image/avif': false };
  var items = [];
  var nextId = 1;
  var gen = 0;          // bumped whenever settings change, so stale encodes are dropped

  /* ---------- Helpers ---------- */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function size(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }

  function showToast(msg) {
    if (!toast) return;
    toastText.textContent = msg;
    toast.classList.add('show');
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(function () { toast.classList.remove('show'); }, 2000);
  }

  function note(el, msg) {
    el.textContent = msg || '';
    el.classList.toggle('show', !!msg);
  }

  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }

  function baseName(name) { return String(name).replace(/\.[^.]+$/, '') || 'image'; }

  function toBlob(canvas, type, q) {
    return new Promise(function (resolve) {
      try { canvas.toBlob(resolve, type, q); } catch (e) { resolve(null); }
    });
  }

  /* ---------- Encoder detection ---------- */

  function detect() {
    var c = document.createElement('canvas');
    c.width = c.height = 1;
    return Promise.all(['image/webp', 'image/avif'].map(function (t) {
      return toBlob(c, t, 0.8).then(function (b) { supported[t] = !!(b && b.type === t); });
    })).then(function () {
      Array.prototype.slice.call(fmtSel.options).forEach(function (o) {
        if (o.value in supported && !supported[o.value]) o.parentNode.removeChild(o);
        else { o.hidden = false; o.disabled = false; }
      });
      fmtSel.value = supported['image/webp'] ? 'image/webp' : 'image/jpeg';
      updateControls();
    });
  }

  /* ---------- Settings ---------- */

  function targetType(item) {
    var v = fmtSel.value;
    if (v !== 'same') return v;
    var t = item.file.type;
    if (supported[t]) return t;
    if (t === 'image/gif' || t === 'image/bmp' || t === 'image/x-icon' || t === 'image/svg+xml') return 'image/png';
    return supported['image/webp'] ? 'image/webp' : 'image/jpeg';
  }

  function lossless() { return fmtSel.value === 'image/png'; }

  function updateControls() {
    var pct = (quality.value - quality.min) / (quality.max - quality.min) * 100;
    quality.style.setProperty('--pct', pct + '%');
    qualVal.textContent = quality.value;
    quality.disabled = lossless();
    quality.closest('.field').style.opacity = lossless() ? '.5' : '';
    var v = fmtSel.value;
    var extra = v === 'image/jpeg' ? ' JPEG has no transparency, so transparent areas become white.'
      : v === 'image/png' ? ' PNG is lossless, so quality does not apply — expect large files for photos.'
      : '';
    fmtNote.innerHTML = 'Re-encoding removes all metadata &mdash; EXIF, camera details and <strong>GPS location</strong>. Photos are turned upright first.' + esc(extra);
  }

  function limits() {
    var w = parseInt(maxW.value, 10), h = parseInt(maxH.value, 10);
    return { w: w > 0 ? w : Infinity, h: h > 0 ? h : Infinity };
  }

  /* ---------- Decode / encode ---------- */

  function decode(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () {
        return decodeImg(file);
      });
    }
    return decodeImg(file);
  }

  function decodeImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        // keep the URL alive until drawn; released in release()
        img._url = url;
        resolve(img);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('undecodable')); };
      img.src = url;
    });
  }

  function release(src) {
    if (!src) return;
    if (src.close) src.close();
    if (src._url) URL.revokeObjectURL(src._url);
  }

  function encode(item, myGen) {
    return decode(item.file).then(function (src) {
      if (myGen !== gen) { release(src); return null; }
      var sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
      if (!sw || !sh) { release(src); throw new Error('undecodable'); }
      var lim = limits();
      var scale = Math.min(1, lim.w / sw, lim.h / sh);
      var clamped = false;
      if (sw * sh * scale * scale > MAX_PIXELS) {
        scale = Math.sqrt(MAX_PIXELS / (sw * sh));
        clamped = true;
      }
      var w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
      var type = targetType(item);

      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d');
      if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, w, h);
      release(src);

      var q = type === 'image/png' ? undefined : quality.value / 100;
      return toBlob(canvas, type, q).then(function (blob) {
        canvas.width = canvas.height = 0;   // free the bitmap memory now
        if (!blob) throw new Error('encode');
        return { blob: blob, type: blob.type, w: w, h: h, sw: sw, sh: sh, clamped: clamped };
      });
    });
  }

  /* ---------- Cards ---------- */

  var ICON_DL = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>';

  function makeCard(item) {
    var el = document.createElement('article');
    el.className = 'tf-img';
    el.innerHTML =
      '<div class="tf-compare is-busy">' +
        '<img class="tf-before" alt="">' +
        '<img class="tf-after" alt="">' +
        '<input type="range" min="0" max="100" value="50" aria-label="Compare before and after">' +
        '<span class="tf-compare-line" aria-hidden="true"></span>' +
        '<div class="tf-tagbar" aria-hidden="true"><span>Before</span><span>After</span></div>' +
      '</div>' +
      '<div class="tf-img-body">' +
        '<div class="tf-img-head"><p class="tf-img-name"></p>' +
          '<button type="button" class="tf-icon-btn is-danger tf-rm" aria-label="Remove">' +
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
          '</button></div>' +
        '<div class="tf-sizes"></div>' +
        '<p class="tf-img-warn" hidden></p>' +
        '<div class="tf-img-btns">' +
          '<button type="button" class="copy-btn tf-dl" disabled>' + ICON_DL + '<span>Download</span></button>' +
          '<button type="button" class="copy-btn tf-orig" hidden>Download original</button>' +
        '</div>' +
      '</div>';
    el.querySelector('.tf-img-name').textContent = item.file.name;
    el.querySelector('.tf-img-name').title = item.file.name;
    el.querySelector('.tf-rm').setAttribute('aria-label', 'Remove ' + item.file.name);

    var cmp = el.querySelector('.tf-compare');
    var range = cmp.querySelector('input');
    range.addEventListener('input', function () { cmp.style.setProperty('--cut', range.value + '%'); });

    var before = el.querySelector('.tf-before');
    item.origUrl = URL.createObjectURL(item.file);
    before.src = item.origUrl;
    before.alt = 'Original ' + item.file.name;

    el.querySelector('.tf-dl').addEventListener('click', function () {
      if (item.out) { download(item.out.blob, outName(item)); showToast('Downloaded ' + outName(item)); }
    });
    el.querySelector('.tf-orig').addEventListener('click', function () {
      download(item.file, item.file.name);
      showToast('Downloaded the original');
    });
    el.querySelector('.tf-rm').addEventListener('click', function () { remove(item); });

    item.el = el;
    list.appendChild(el);
  }

  function outName(item) {
    return baseName(item.file.name) + '-min.' + EXT[item.out.type];
  }

  // True when the original is the better file to hand out.
  function preferOriginal(item) {
    var o = item.out;
    return !!o && o.blob.size >= item.file.size && o.type === item.file.type && o.w === o.sw && o.h === o.sh;
  }

  function renderCard(item) {
    var el = item.el;
    var cmp = el.querySelector('.tf-compare');
    var sizes = el.querySelector('.tf-sizes');
    var warn = el.querySelector('.tf-img-warn');
    var dl = el.querySelector('.tf-dl');
    var orig = el.querySelector('.tf-orig');

    el.classList.toggle('is-error', !!item.err);
    if (item.err) {
      cmp.classList.remove('is-busy');
      cmp.innerHTML = '';
      cmp.style.aspectRatio = '4 / 1';
      sizes.innerHTML = '<span class="tf-img-err">' + esc(item.err) + '</span>';
      warn.hidden = true;
      dl.hidden = true;
      return;
    }
    if (!item.out) {
      cmp.classList.add('is-busy');
      sizes.innerHTML = '<span>' + esc(size(item.file.size)) + '</span><span>· working…</span>';
      dl.disabled = true;
      return;
    }

    var o = item.out;
    cmp.classList.remove('is-busy');
    var after = el.querySelector('.tf-after');
    if (item.outUrl) URL.revokeObjectURL(item.outUrl);
    item.outUrl = URL.createObjectURL(o.blob);
    after.src = item.outUrl;
    after.alt = 'Compressed ' + item.file.name;

    var diff = (o.blob.size - item.file.size) / item.file.size * 100;
    var good = o.blob.size < item.file.size;
    var dims = o.w === o.sw && o.h === o.sh ? o.w + '×' + o.h : o.sw + '×' + o.sh + ' → ' + o.w + '×' + o.h;
    sizes.innerHTML =
      '<span>' + esc(size(item.file.size)) + ' → <b>' + esc(size(o.blob.size)) + '</b></span>' +
      '<span class="tf-badge ' + (good ? 'good' : 'bad') + '">' + (good ? '−' : '+') + Math.abs(diff).toFixed(diff > -1 && diff < 1 ? 1 : 0) + '%</span>' +
      '<span>' + esc(LABEL[o.type] || o.type) + ' · ' + esc(dims) + '</span>';

    var msgs = [];
    if (!good) {
      msgs.push(preferOriginal(item)
        ? 'The re-encoded file is no smaller than the original, which was already well compressed. Keep the original — Download all uses it for this image.'
        : 'The converted file is no smaller than the original. Try a lower quality, a smaller size or another format — or keep the original.');
    }
    if (o.clamped) msgs.push('Scaled down to fit the browser’s 16.7-megapixel canvas limit.');
    if (item.file.type === 'image/gif') msgs.push('GIF: only the first frame is kept.');
    warn.textContent = msgs.join(' ');
    warn.hidden = !msgs.length;
    orig.hidden = good;
    dl.disabled = false;
    dl.querySelector('span').textContent = good ? 'Download ' + (LABEL[o.type] || '') : 'Download anyway';
  }

  function renderSummary() {
    results.hidden = !items.length;
    var done = items.filter(function (i) { return i.out; });
    var busy = items.filter(function (i) { return !i.out && !i.err; }).length;
    var failed = items.filter(function (i) { return i.err; }).length;
    var before = 0, after = 0;
    done.forEach(function (i) {
      before += i.file.size;
      after += preferOriginal(i) ? i.file.size : i.out.blob.size;
    });
    var parts = [items.length + ' image' + (items.length === 1 ? '' : 's')];
    if (done.length) {
      var pct = before ? (1 - after / before) * 100 : 0;
      parts.push('<b>' + esc(size(before)) + '</b> → <b>' + esc(size(after)) + '</b> ' +
        (after < before ? '<span class="tf-down">(saved ' + pct.toFixed(0) + '%)</span>' : '<span class="tf-up">(no saving)</span>'));
    }
    if (busy) parts.push(busy + ' working…');
    if (failed) parts.push(failed + ' could not be read');
    summary.innerHTML = parts.join(' · ');
    zipBtn.disabled = !done.length || busy > 0;
  }

  /* ---------- Processing queue ---------- */

  var running = false;
  var pending = false;

  function processAll() {
    if (running) { pending = true; return; }
    running = true;
    var myGen = gen;
    var queue = items.filter(function (i) { return !i.err && (!i.out || i.gen !== myGen); });

    function step() {
      if (myGen !== gen) return finish(true);
      var item = queue.shift();
      if (!item) return finish(false);
      if (items.indexOf(item) === -1) return step();
      encode(item, myGen).then(function (out) {
        if (!out || myGen !== gen || items.indexOf(item) === -1) return;
        item.out = out;
        item.gen = myGen;
        renderCard(item);
      }, function (e) {
        if (myGen !== gen) return;
        item.err = e && e.message === 'encode'
          ? 'Your browser could not encode this image as ' + (LABEL[targetType(item)] || 'that format') + '.'
          : /heic|heif/i.test(item.file.type + item.file.name)
            ? 'This browser can’t open HEIC photos. Safari on a Mac or iPhone can; elsewhere, export the photo as JPEG first.'
            : 'This file can’t be opened as an image by your browser — it may be damaged or in an unsupported format.';
        renderCard(item);
      }).then(function () {
        renderSummary();
        // Let the page paint between images so it stays responsive.
        window.setTimeout(step, 0);
      });
    }

    function finish(restart) {
      running = false;
      if (restart || pending) { pending = false; processAll(); }
      renderSummary();
    }

    step();
  }

  var settingsTimer = 0;
  function settingsChanged() {
    updateControls();
    window.clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(function () {
      gen++;
      items.forEach(function (i) { if (!i.err) { i.out = null; renderCard(i); } });
      renderSummary();
      processAll();
    }, 250);
  }

  function addFiles(fileList) {
    note(errEl, '');
    var skipped = [];
    Array.prototype.forEach.call(fileList, function (f) {
      var looksImage = /^image\//.test(f.type) || /\.(heic|heif|avif|jfif|webp)$/i.test(f.name);
      if (!looksImage) { skipped.push(f.name); return; }
      var item = { id: nextId++, file: f, out: null, err: '', gen: -1 };
      items.push(item);
      makeCard(item);
      renderCard(item);
    });
    if (skipped.length) {
      note(errEl, 'Skipped ' + skipped.length + ' file' + (skipped.length === 1 ? '' : 's') + ' that ' +
        (skipped.length === 1 ? 'isn’t an image' : 'aren’t images') + ': ' + skipped.slice(0, 3).join(', ') + (skipped.length > 3 ? '…' : '') + '.');
    }
    renderSummary();
    processAll();
  }

  function remove(item) {
    var i = items.indexOf(item);
    if (i === -1) return;
    items.splice(i, 1);
    if (item.origUrl) URL.revokeObjectURL(item.origUrl);
    if (item.outUrl) URL.revokeObjectURL(item.outUrl);
    item.el.parentNode.removeChild(item.el);
    renderSummary();
  }

  /* ---------- Wiring ---------- */

  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
  });
  ['dragleave', 'dragend', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function () { drop.classList.remove('is-over'); });
  });
  drop.addEventListener('drop', function (e) {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });
  input.addEventListener('change', function () {
    if (input.files.length) addFiles(input.files);
    input.value = '';
  });

  fmtSel.addEventListener('change', settingsChanged);
  quality.addEventListener('input', settingsChanged);

  function syncPreset() {
    var w = maxW.value, h = maxH.value;
    var match = w && w === h && preset.querySelector('option[value="' + w + '"]');
    preset.value = !w && !h ? '' : match ? w : 'custom';
  }
  [maxW, maxH].forEach(function (el) {
    el.addEventListener('input', function () { syncPreset(); settingsChanged(); });
  });
  preset.addEventListener('change', function () {
    if (preset.value === 'custom') return;
    // A box of N × N keeps the long edge at N for both portrait and landscape.
    maxW.value = preset.value;
    maxH.value = preset.value;
    settingsChanged();
  });

  clearBtn.addEventListener('click', function () {
    items.slice().forEach(remove);
    gen++;
    note(errEl, '');
  });

  zipBtn.addEventListener('click', function () {
    var done = items.filter(function (i) { return i.out; });
    if (!done.length) return;
    if (done.length === 1) {
      var only = done[0];
      if (preferOriginal(only)) download(only.file, only.file.name);
      else download(only.out.blob, outName(only));
      showToast('Downloaded 1 image');
      return;
    }
    zipBtn.classList.add('is-busy');
    var ready = window.ZipStore ? Promise.resolve() : loadScript(SCRIPT_BASE + 'zip-store.js');
    ready.then(function () {
      return Promise.all(done.map(function (i) {
        var useOrig = preferOriginal(i);
        var blob = useOrig ? i.file : i.out.blob;
        return blob.arrayBuffer().then(function (buf) {
          return { name: useOrig ? i.file.name : outName(i), data: new Uint8Array(buf) };
        });
      }));
    }).then(function (files) {
      var zip = window.ZipStore.build(files);
      download(zip, 'images-compressed.zip');
      showToast('Downloaded ' + files.length + ' images as a ZIP (' + size(zip.size) + ')');
    }).catch(function (e) {
      note(errEl, 'Could not build the ZIP: ' + (e && e.message ? e.message : e) + '. Download the images one by one instead.');
    }).then(function () { zipBtn.classList.remove('is-busy'); });
  });

  updateControls();
  detect();
})();
