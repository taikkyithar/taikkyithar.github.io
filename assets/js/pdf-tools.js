/* =============================================================
   PDF Tools — merge, split / extract, rotate & reorder,
   images → PDF, lossless compress.

   All processing happens in this tab with pdf-lib (MIT), which is
   vendored at /assets/js/vendor/pdf-lib.min.js and only loaded the
   first time a file is added. Nothing is uploaded.

   Page operations copy the chosen pages into a fresh document
   (copyPages), so the output contains only what those pages need.
   Document-level extras — outline, AcroForm, named destinations —
   are not carried over; the page says so.

   Encrypted PDFs are refused: pdf-lib can't decrypt, and loading
   with ignoreEncryption would write out pages whose streams are
   still encrypted, i.e. a broken file.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  var engineNote = $('#pdfEngine');
  var toast      = $('#toast');
  var toastText  = $('#toastText');
  if (!engineNote) return;

  var SCRIPT_BASE = ((document.currentScript && document.currentScript.src) || '').replace(/[^\/]*$/, '');
  var LIB_URL = SCRIPT_BASE + 'vendor/pdf-lib.min.js';
  var ZIP_URL = SCRIPT_BASE + 'zip-store.js';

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

  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  function baseName(name) {
    return String(name || 'document').replace(/\.[^.]+$/, '').replace(/[\\\/:*?"<>|]+/g, '_') || 'document';
  }

  function showToast(msg) {
    if (!toast) return;
    toastText.textContent = msg;
    toast.classList.add('show');
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(function () { toast.classList.remove('show'); }, 2200);
  }

  function note(el, msg) {
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('show', !!msg);
  }

  function errEl(name) { return $('[data-err="' + name + '"]'); }

  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Could not load ' + src.split('/').pop() + '. Check your connection and reload the page.')); };
      document.head.appendChild(s);
    });
  }

  var libPromise = null;
  function ensureLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (!libPromise) {
      note(engineNote, 'Loading the PDF engine (about 520 KB, only the first time)…');
      libPromise = loadScript(LIB_URL).then(function () {
        note(engineNote, '');
        if (!window.PDFLib) throw new Error('The PDF engine did not start.');
        return window.PDFLib;
      }, function (e) {
        libPromise = null;
        note(engineNote, '');
        throw e;
      });
    }
    return libPromise;
  }

  function ensureZip() {
    return window.ZipStore ? Promise.resolve() : loadScript(ZIP_URL);
  }

  function readBytes(file) {
    if (file.arrayBuffer) return file.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(new Uint8Array(r.result)); };
      r.onerror = function () { reject(r.error); };
      r.readAsArrayBuffer(file);
    });
  }

  // Friendly error for anything that goes wrong while opening a PDF.
  function openError(file, e) {
    var msg = String(e && e.message || e || '');
    if (e && e.code === 'notpdf') return '“' + file.name + '” is not a PDF file.';
    if (/encrypt/i.test(msg)) {
      return '“' + file.name + '” is encrypted (password-protected or locked against editing), so it can’t be changed here. ' +
        'If you are allowed to, open it in a PDF reader, choose Print → Save as PDF, and use that copy.';
    }
    return '“' + file.name + '” could not be read as a PDF — it may be damaged or use features pdf-lib doesn’t support.' +
      (msg ? ' (' + msg.slice(0, 120) + ')' : '');
  }

  // Resolves to { doc, bytes, pages } or rejects with a friendly message.
  function openPdf(file) {
    return Promise.all([ensureLib(), readBytes(file)]).then(function (r) {
      var lib = r[0], bytes = r[1];
      // Real PDFs start with %PDF within the first 1 KB.
      var head = '';
      for (var i = 0; i < Math.min(1024, bytes.length); i++) head += String.fromCharCode(bytes[i]);
      if (head.indexOf('%PDF') === -1) { var err = new Error('notpdf'); err.code = 'notpdf'; throw err; }
      return lib.PDFDocument.load(bytes, { updateMetadata: false }).then(function (doc) {
        return { doc: doc, bytes: bytes, pages: doc.getPageCount() };
      });
    }).catch(function (e) {
      var err = new Error(openError(file, e));
      var raw = String(e && e.message || '');
      err.short = e && e.code === 'notpdf' ? 'Not a PDF file — skipped'
        : /encrypt/i.test(raw) ? 'Encrypted / password-protected — can’t be edited here'
        : 'Damaged or unsupported PDF — skipped';
      err.encrypted = /encrypt/i.test(raw);
      throw err;
    });
  }

  function newDoc(src) {
    return PDFLib.PDFDocument.create().then(function (d) {
      if (src) {
        try {
          var t = src.getTitle(); if (t) d.setTitle(t);
          var a = src.getAuthor(); if (a) d.setAuthor(a);
        } catch (e) { /* metadata is optional */ }
      }
      return d;
    });
  }

  function save(doc) {
    return doc.save({ useObjectStreams: true }).then(function (bytes) {
      return new Blob([bytes], { type: 'application/pdf' });
    });
  }

  function fileIcon(label) { return '<span class="tf-file-ico">' + esc(label) + '</span>'; }

  var ICONS = {
    up: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>',
    down: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    left: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    right: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
    x: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    rotl: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    rotr: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
    undo: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
    grip: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    dl: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>'
  };

  // Shows the outcome of an operation with a "download again" button.
  function showResult(name, html, blob, fileName, warn) {
    var box = $('[data-result="' + name + '"]');
    box.classList.toggle('is-warn', !!warn);
    box.innerHTML = '<p>' + html + '</p>' +
      (blob ? '<button type="button" class="btn btn-ghost">' + ICONS.dl + 'Download again</button>' : '');
    box.hidden = false;
    if (blob) {
      box.querySelector('button').addEventListener('click', function () { download(blob, fileName); });
    }
  }
  function hideResult(name) { var b = $('[data-result="' + name + '"]'); b.hidden = true; b.innerHTML = ''; }

  function busy(btn, on) {
    btn.classList.toggle('is-busy', on);
    btn.setAttribute('aria-busy', on ? 'true' : 'false');
  }

  /* ---------- Drop zones ---------- */

  function wireDrop(name, onFiles) {
    var zone = $('[data-drop="' + name + '"]');
    var input = $('input[type="file"]', zone);
    ['dragenter', 'dragover'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add('is-over'); });
    });
    ['dragleave', 'dragend', 'drop'].forEach(function (ev) {
      zone.addEventListener(ev, function () { zone.classList.remove('is-over'); });
    });
    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files.length) onFiles(Array.prototype.slice.call(e.dataTransfer.files));
    });
    input.addEventListener('change', function () {
      if (input.files.length) onFiles(Array.prototype.slice.call(input.files));
      input.value = '';
    });
    return zone;
  }

  // Page-level drops (a file dropped next to the zone) must not open the
  // PDF in the browser and lose the user's work.
  ['dragover', 'drop'].forEach(function (ev) {
    window.addEventListener(ev, function (e) {
      if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') !== -1) e.preventDefault();
    });
  });

  /* ---------- Drag-to-reorder for rows and page tiles ---------- */

  function sortable(container, selector, onMove) {
    var from = -1;
    container.addEventListener('dragstart', function (e) {
      var el = e.target.closest && e.target.closest(selector);
      if (!el) return;
      from = $$(selector, container).indexOf(el);
      el.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', String(from)); } catch (x) { /* IE */ }
    });
    container.addEventListener('dragover', function (e) {
      if (from < 0) return;
      e.preventDefault();
      var el = e.target.closest && e.target.closest(selector);
      $$(selector, container).forEach(function (n) { n.classList.toggle('is-drop-target', n === el); });
    });
    container.addEventListener('drop', function (e) {
      if (from < 0) return;
      e.preventDefault();
      e.stopPropagation();
      var el = e.target.closest && e.target.closest(selector);
      var to = el ? $$(selector, container).indexOf(el) : -1;
      if (to >= 0 && to !== from) onMove(from, to);
    });
    container.addEventListener('dragend', function () {
      from = -1;
      $$(selector, container).forEach(function (n) { n.classList.remove('is-dragging', 'is-drop-target'); });
    });
  }

  function move(arr, from, to) {
    var x = arr.splice(from, 1)[0];
    arr.splice(to, 0, x);
  }

  /* ---------- Page ranges ---------- */

  // "1-3, 5, 8-" → [{a:1,b:3},{a:5,b:5},{a:8,b:n}] (1-based, inclusive).
  // Throws an Error with a message for the user.
  function parseRanges(str, n) {
    var parts = String(str || '').split(/[,;]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!parts.length) throw new Error('Type the pages you want, for example 1-3, 5, 8-.');
    return parts.map(function (p) {
      var m = /^(\d+)?\s*(?:([-–—]|to)\s*(\d+)?)?$/i.exec(p);
      if (!m || (!m[1] && !m[3])) throw new Error('“' + p + '” isn’t a page or a range. Use numbers like 3, 1-5 or 8-.');
      var a = m[1] ? parseInt(m[1], 10) : 1;
      var b = m[2] ? (m[3] ? parseInt(m[3], 10) : n) : a;
      [a, b].forEach(function (x) {
        if (x < 1) throw new Error('There is no page 0 — pages are numbered from 1.');
        if (x > n) throw new Error('There is no page ' + x + ' — this PDF has ' + plural(n, 'page') + '.');
      });
      if (b < a) throw new Error('“' + p + '” runs backwards — write it as ' + b + '-' + a + '.');
      return { a: a, b: b };
    });
  }

  function rangeLabel(r) { return r.a === r.b ? String(r.a) : r.a + '-' + r.b; }

  function expand(ranges) {
    var out = [];
    ranges.forEach(function (r) { for (var i = r.a; i <= r.b; i++) out.push(i - 1); });
    return out;
  }

  // Compact "1–3, 5, 8–12" description of a list of 0-based indices.
  function describe(idx) {
    var out = [], i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && idx[j + 1] === idx[j] + 1) j++;
      out.push(i === j ? String(idx[i] + 1) : (idx[i] + 1) + '–' + (idx[j] + 1));
      i = j + 1;
    }
    return out.join(', ');
  }

  /* ---------- Tabs ---------- */

  $$('.qr-tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      var name = tab.getAttribute('data-pane');
      $$('.qr-tab').forEach(function (t) {
        var on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      $$('.tf-pane[data-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-pane') !== name; });
    });
  });

  /* ======================= Merge ======================= */

  (function () {
    var listEl = $('#mergeList');
    var goBtn = $('#mergeGo');
    var clearBtn = $('#mergeClear');
    var stats = $('#mergeStats');
    var err = errEl('merge');
    var files = [];   // { file, pages, err, loading }

    function render() {
      listEl.innerHTML = '';
      files.forEach(function (f, i) {
        var li = document.createElement('li');
        li.className = 'tf-file' + (f.err ? ' is-error' : '');
        li.draggable = true;
        li.innerHTML =
          '<span class="tf-handle" title="Drag to reorder">' + ICONS.grip + '</span>' +
          fileIcon(String(i + 1)) +
          '<span class="tf-file-main"><span class="tf-file-name"></span>' +
          '<span class="tf-file-meta' + (f.err ? ' is-error' : '') + '"></span></span>' +
          '<span class="tf-file-btns">' +
            '<button type="button" class="tf-icon-btn" data-act="up"' + (i === 0 ? ' disabled' : '') + '>' + ICONS.up + '</button>' +
            '<button type="button" class="tf-icon-btn" data-act="down"' + (i === files.length - 1 ? ' disabled' : '') + '>' + ICONS.down + '</button>' +
            '<button type="button" class="tf-icon-btn is-danger" data-act="rm">' + ICONS.x + '</button>' +
          '</span>';
        $('.tf-file-name', li).textContent = f.file.name;
        $('.tf-file-meta', li).textContent = f.err ? f.err : f.loading ? 'Reading…' : plural(f.pages, 'page') + ' · ' + size(f.file.size);
        $('[data-act="up"]', li).setAttribute('aria-label', 'Move ' + f.file.name + ' up');
        $('[data-act="down"]', li).setAttribute('aria-label', 'Move ' + f.file.name + ' down');
        $('[data-act="rm"]', li).setAttribute('aria-label', 'Remove ' + f.file.name);
        li.addEventListener('click', function (e) {
          var b = e.target.closest('button');
          if (!b) return;
          var act = b.getAttribute('data-act');
          if (act === 'up') move(files, i, i - 1);
          else if (act === 'down') move(files, i, i + 1);
          else files.splice(i, 1);
          hideResult('merge');
          render();
        });
        listEl.appendChild(li);
      });

      var good = files.filter(function (f) { return !f.err && !f.loading; });
      var loading = files.some(function (f) { return f.loading; });
      var bad = files.filter(function (f) { return f.err; }).length;
      var pages = good.reduce(function (s, f) { return s + f.pages; }, 0);
      goBtn.disabled = good.length < 2 || loading;
      clearBtn.hidden = !files.length;
      stats.textContent = files.length
        ? plural(good.length, 'file') + ' · ' + plural(pages, 'page') + (bad ? ' · ' + bad + ' skipped' : '') + (good.length === 1 ? ' · add at least one more' : '')
        : '';
    }

    sortable(listEl, '.tf-file', function (a, b) { move(files, a, b); hideResult('merge'); render(); });

    wireDrop('merge', function (list) {
      note(err, '');
      hideResult('merge');
      list.forEach(function (file) {
        var f = { file: file, pages: 0, err: '', loading: true };
        files.push(f);
        openPdf(file).then(function (r) { f.pages = r.pages; }, function (e) {
          f.err = e.short || e.message;
          if (e.encrypted) note(err, 'Encrypted PDFs can’t be merged here. If you are allowed to, open the file in a PDF reader, choose Print → Save as PDF, and add that copy instead.');
        }).then(function () { f.loading = false; render(); });
      });
      render();
    });

    clearBtn.addEventListener('click', function () { files = []; note(err, ''); hideResult('merge'); render(); });

    goBtn.addEventListener('click', function () {
      var good = files.filter(function (f) { return !f.err && !f.loading; });
      if (good.length < 2) return;
      note(err, '');
      busy(goBtn, true);
      var out, total = 0, inSize = 0;
      ensureLib().then(function () { return newDoc(); }).then(function (d) {
        out = d;
        // One source at a time keeps memory to roughly one input at once.
        return good.reduce(function (p, f) {
          return p.then(function () { return openPdf(f.file); }).then(function (r) {
            inSize += f.file.size;
            return out.copyPages(r.doc, r.doc.getPageIndices()).then(function (pages) {
              pages.forEach(function (pg) { out.addPage(pg); });
              total += pages.length;
            });
          });
        }, Promise.resolve());
      }).then(function () { return save(out); }).then(function (blob) {
        var name = baseName(good[0].file.name) + '-merged.pdf';
        download(blob, name);
        showResult('merge', 'Merged ' + plural(good.length, 'file') + ' into <strong>' + esc(name) + '</strong> &mdash; ' +
          plural(total, 'page') + ', ' + esc(size(blob.size)) + ' <span>(inputs ' + esc(size(inSize)) + ')</span>', blob, name);
        showToast('Downloaded ' + name);
      }).catch(function (e) {
        note(err, 'Merging failed: ' + (e && e.message ? e.message : e));
      }).then(function () { busy(goBtn, false); });
    });
  })();

  /* ======================= Split / extract ======================= */

  (function () {
    var info = $('#splitInfo');
    var opts = $('#splitOpts');
    var modeSel = $('#splitMode');
    var rangeIn = $('#splitRange');
    var rangeField = $('#splitRangeField');
    var everyIn = $('#splitEvery');
    var everyField = $('#splitEveryField');
    var preview = $('#splitPreview');
    var actions = $('#splitActions');
    var goBtn = $('#splitGo');
    var err = errEl('split');
    var cur = null;    // { file, doc, pages }

    var LABELS = { extract: 'Extract pages', ranges: 'Split into files', each: 'Split every page', every: 'Split', delete: 'Delete pages' };

    // Returns [{ name, idx: [0-based] }] for the current settings, or throws.
    function plan() {
      var n = cur.pages, base = baseName(cur.file.name), mode = modeSel.value;
      if (mode === 'each') {
        if (n < 2) throw new Error('This PDF has only one page — there is nothing to split.');
        var all = [];
        for (var i = 0; i < n; i++) all.push({ name: base + '-page-' + (i + 1) + '.pdf', idx: [i] });
        return all;
      }
      if (mode === 'every') {
        var k = parseInt(everyIn.value, 10);
        if (!(k >= 1)) throw new Error('Enter how many pages each file should have.');
        if (k >= n) throw new Error('This PDF has ' + plural(n, 'page') + ', so splitting every ' + k + ' would give just one file.');
        var parts = [];
        for (var s = 0; s < n; s += k) {
          var idx = [];
          for (var j = s; j < Math.min(n, s + k); j++) idx.push(j);
          parts.push({ name: base + '-pages-' + describe(idx).replace(/–/g, '-') + '.pdf', idx: idx });
        }
        return parts;
      }
      var ranges = parseRanges(rangeIn.value, n);
      if (mode === 'ranges') {
        return ranges.map(function (r) {
          return { name: base + '-' + (r.a === r.b ? 'page-' : 'pages-') + rangeLabel(r) + '.pdf', idx: expand([r]) };
        });
      }
      if (mode === 'delete') {
        var del = {};
        expand(ranges).forEach(function (x) { del[x] = true; });
        var keep = [];
        for (var q = 0; q < n; q++) if (!del[q]) keep.push(q);
        if (!keep.length) throw new Error('That would delete every page. Leave at least one.');
        return [{ name: base + '-edited.pdf', idx: keep, deleted: n - keep.length }];
      }
      return [{ name: base + '-pages-' + ranges.map(rangeLabel).join('_') + '.pdf', idx: expand(ranges) }];
    }

    function update() {
      var mode = modeSel.value;
      rangeField.hidden = mode === 'each' || mode === 'every';
      everyField.hidden = mode !== 'every';
      $('label', rangeField).textContent = mode === 'delete' ? 'Pages to delete' : mode === 'ranges' ? 'Ranges (one file each)' : 'Pages to keep';
      goBtn.querySelector('span').textContent = LABELS[mode];
      note(err, '');
      hideResult('split');
      if (!cur) return;
      var needsRange = !rangeField.hidden;
      if (needsRange && !rangeIn.value.trim()) {
        preview.textContent = 'This PDF has ' + plural(cur.pages, 'page') + '.';
        goBtn.disabled = true;
        return;
      }
      try {
        var p = plan();
        if (p.length === 1) {
          preview.textContent = (mode === 'delete'
            ? 'Deleting ' + plural(p[0].deleted, 'page') + ' — keeping ' + describe(p[0].idx)
            : 'Pages ' + describe(p[0].idx)) + ' → 1 PDF with ' + plural(p[0].idx.length, 'page');
        } else {
          preview.textContent = plural(p.length, 'PDF') + ' in a ZIP: ' + p.slice(0, 4).map(function (x) { return describe(x.idx); }).join(' · ') + (p.length > 4 ? ' · …' : '');
        }
        rangeIn.classList.remove('is-bad');
        goBtn.disabled = false;
      } catch (e) {
        preview.textContent = 'This PDF has ' + plural(cur.pages, 'page') + '.';
        rangeIn.classList.toggle('is-bad', needsRange);
        note(err, e.message);
        goBtn.disabled = true;
      }
    }

    wireDrop('split', function (list) {
      var file = list[0];
      note(err, '');
      hideResult('split');
      info.innerHTML = '<li class="tf-file">' + fileIcon('PDF') + '<span class="tf-file-main"><span class="tf-file-name"></span><span class="tf-file-meta">Reading…</span></span></li>';
      $('.tf-file-name', info).textContent = file.name;
      cur = null;
      [opts, preview, actions].forEach(function (el) { el.hidden = true; });
      openPdf(file).then(function (r) {
        cur = { file: file, doc: r.doc, pages: r.pages };
        $('.tf-file-meta', info).textContent = plural(r.pages, 'page') + ' · ' + size(file.size);
        $('[data-drop="split"]').classList.add('is-compact');
        [opts, preview, actions].forEach(function (el) { el.hidden = false; });
        update();
        if (!rangeField.hidden) rangeIn.focus();
      }, function (e) {
        info.innerHTML = '';
        note(err, e.message);
      });
    });

    modeSel.addEventListener('change', update);
    rangeIn.addEventListener('input', update);
    everyIn.addEventListener('input', update);

    goBtn.addEventListener('click', function () {
      if (!cur) return;
      var p;
      try { p = plan(); } catch (e) { note(err, e.message); return; }
      busy(goBtn, true);
      var outputs = [];
      p.reduce(function (chain, part) {
        return chain.then(function () { return newDoc(cur.doc); }).then(function (d) {
          return d.copyPages(cur.doc, part.idx).then(function (pages) {
            pages.forEach(function (pg) { d.addPage(pg); });
            return save(d);
          });
        }).then(function (blob) { outputs.push({ name: part.name, blob: blob, pages: part.idx.length }); });
      }, Promise.resolve()).then(function () {
        if (outputs.length === 1) {
          var o = outputs[0];
          download(o.blob, o.name);
          showResult('split', 'Saved <strong>' + esc(o.name) + '</strong> &mdash; ' + plural(o.pages, 'page') + ', ' + esc(size(o.blob.size)), o.blob, o.name);
          showToast('Downloaded ' + o.name);
          return;
        }
        return ensureZip().then(function () {
          return Promise.all(outputs.map(function (o) {
            return o.blob.arrayBuffer().then(function (b) { return { name: o.name, data: new Uint8Array(b) }; });
          }));
        }).then(function (entries) {
          var zip = window.ZipStore.build(entries);
          var name = baseName(cur.file.name) + '-split.zip';
          download(zip, name);
          showResult('split', 'Split into ' + plural(outputs.length, 'PDF') + ', saved as <strong>' + esc(name) + '</strong> (' + esc(size(zip.size)) + ')', zip, name);
          showToast('Downloaded ' + name);
        });
      }).catch(function (e) {
        note(err, 'Splitting failed: ' + (e && e.message ? e.message : e));
      }).then(function () { busy(goBtn, false); });
    });
  })();

  /* ======================= Rotate & reorder ======================= */

  (function () {
    var info = $('#orgInfo');
    var tools = $('#orgTools');
    var hint = $('#orgHint');
    var grid = $('#orgPages');
    var actions = $('#orgActions');
    var stats = $('#orgStats');
    var goBtn = $('#orgGo');
    var err = errEl('organize');
    var cur = null;     // { file, doc }
    var pages = [];     // display order: { src, w, h, rot, delta, deleted }

    function norm(a) { return ((a % 360) + 360) % 360; }

    function render() {
      grid.innerHTML = '';
      pages.forEach(function (pg, i) {
        var eff = norm(pg.rot + pg.delta);
        var w = eff % 180 ? pg.h : pg.w, h = eff % 180 ? pg.w : pg.h;
        var scale = Math.min(84 / w, 88 / h);
        var tile = document.createElement('div');
        tile.className = 'tf-page' + (pg.deleted ? ' is-deleted' : '');
        tile.draggable = true;
        tile.innerHTML =
          '<div class="tf-sheet-box"><div class="tf-sheet rot-' + norm(pg.delta) + '" style="width:' + Math.round(w * scale) + 'px;height:' + Math.round(h * scale) + 'px;">' + (pg.src + 1) + '</div></div>' +
          '<div class="tf-page-meta"></div>' +
          '<div class="tf-page-btns">' +
            '<button type="button" class="tf-icon-btn" data-act="left"' + (i === 0 ? ' disabled' : '') + '>' + ICONS.left + '</button>' +
            '<button type="button" class="tf-icon-btn" data-act="rotl">' + ICONS.rotl + '</button>' +
            '<button type="button" class="tf-icon-btn" data-act="rotr">' + ICONS.rotr + '</button>' +
            '<button type="button" class="tf-icon-btn" data-act="right"' + (i === pages.length - 1 ? ' disabled' : '') + '>' + ICONS.right + '</button>' +
          '</div>' +
          '<button type="button" class="tf-icon-btn is-danger tf-page-del" data-act="del">' + (pg.deleted ? ICONS.undo : ICONS.x) + '</button>';
        var n = pg.src + 1;
        $('.tf-page-meta', tile).textContent = pg.deleted ? 'deleted' : (pg.delta ? 'rotated ' + (norm(pg.delta) === 270 ? '−90' : norm(pg.delta)) + '°' : paperName(pg.w, pg.h));
        $('[data-act="left"]', tile).setAttribute('aria-label', 'Move page ' + n + ' earlier');
        $('[data-act="right"]', tile).setAttribute('aria-label', 'Move page ' + n + ' later');
        $('[data-act="rotl"]', tile).setAttribute('aria-label', 'Rotate page ' + n + ' left');
        $('[data-act="rotr"]', tile).setAttribute('aria-label', 'Rotate page ' + n + ' right');
        $('[data-act="del"]', tile).setAttribute('aria-label', (pg.deleted ? 'Restore page ' : 'Delete page ') + n);
        $('[data-act="del"]', tile).title = pg.deleted ? 'Restore' : 'Delete';
        tile.addEventListener('click', function (e) {
          var b = e.target.closest('button');
          if (!b) return;
          var act = b.getAttribute('data-act');
          if (act === 'left') move(pages, i, i - 1);
          else if (act === 'right') move(pages, i, i + 1);
          else if (act === 'rotl') pg.delta -= 90;
          else if (act === 'rotr') pg.delta += 90;
          else if (act === 'del') pg.deleted = !pg.deleted;
          changed();
          // keep keyboard focus on the same control after re-render
          var tiles = $$('.tf-page', grid);
          var j = act === 'left' ? i - 1 : act === 'right' ? i + 1 : i;
          var again = tiles[j] && $('[data-act="' + act + '"]', tiles[j]);
          if (again && !again.disabled) again.focus();
        });
        grid.appendChild(tile);
      });
      var kept = pages.filter(function (p) { return !p.deleted; }).length;
      var rotated = pages.filter(function (p) { return !p.deleted && norm(p.delta); }).length;
      var moved = pages.some(function (p, i) { return p.src !== i; });
      stats.textContent = plural(kept, 'page') + ' kept' +
        (pages.length - kept ? ' · ' + (pages.length - kept) + ' deleted' : '') +
        (rotated ? ' · ' + rotated + ' rotated' : '') + (moved ? ' · reordered' : '');
      goBtn.disabled = !kept;
    }

    function paperName(w, h) {
      var a = Math.min(w, h), b = Math.max(w, h);
      var kind = Math.abs(a - 595) < 4 && Math.abs(b - 842) < 4 ? 'A4'
        : Math.abs(a - 612) < 4 && Math.abs(b - 792) < 4 ? 'Letter'
        : Math.abs(a - 612) < 4 && Math.abs(b - 1008) < 4 ? 'Legal'
        : Math.abs(a - 420) < 4 && Math.abs(b - 595) < 4 ? 'A5'
        : Math.round(w / 72 * 25.4) + '×' + Math.round(h / 72 * 25.4) + ' mm';
      return kind;
    }

    function changed() { hideResult('organize'); note(err, ''); render(); }

    sortable(grid, '.tf-page', function (a, b) { move(pages, a, b); changed(); });

    wireDrop('organize', function (list) {
      var file = list[0];
      note(err, '');
      hideResult('organize');
      grid.innerHTML = '';
      pages = [];
      cur = null;
      [tools, hint, actions].forEach(function (el) { el.hidden = true; });
      info.innerHTML = '<li class="tf-file">' + fileIcon('PDF') + '<span class="tf-file-main"><span class="tf-file-name"></span><span class="tf-file-meta">Reading…</span></span></li>';
      $('.tf-file-name', info).textContent = file.name;
      openPdf(file).then(function (r) {
        cur = { file: file, doc: r.doc };
        pages = r.doc.getPages().map(function (pg, i) {
          var sz = pg.getSize();
          return { src: i, w: sz.width || 612, h: sz.height || 792, rot: norm(pg.getRotation().angle || 0), delta: 0, deleted: false };
        });
        $('.tf-file-meta', info).textContent = plural(r.pages, 'page') + ' · ' + size(file.size);
        $('[data-drop="organize"]').classList.add('is-compact');
        [tools, hint, actions].forEach(function (el) { el.hidden = false; });
        if (pages.length > 400) note(err, 'This PDF has ' + pages.length + ' pages; editing that many here works but the page list may be slow.');
        render();
      }, function (e) {
        info.innerHTML = '';
        note(err, e.message);
      });
    });

    $$('[data-org]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!pages.length) return;
        var act = b.getAttribute('data-org');
        if (act === 'rotl' || act === 'rotr') pages.forEach(function (p) { p.delta += act === 'rotl' ? -90 : 90; });
        else if (act === 'reverse') pages.reverse();
        else if (act === 'reset') {
          pages.sort(function (x, y) { return x.src - y.src; });
          pages.forEach(function (p) { p.delta = 0; p.deleted = false; });
        }
        changed();
      });
    });

    goBtn.addEventListener('click', function () {
      if (!cur) return;
      var keep = pages.filter(function (p) { return !p.deleted; });
      if (!keep.length) { note(err, 'Every page is deleted. Restore at least one.'); return; }
      busy(goBtn, true);
      var d;
      newDoc(cur.doc).then(function (nd) {
        d = nd;
        return d.copyPages(cur.doc, keep.map(function (p) { return p.src; }));
      }).then(function (copied) {
        copied.forEach(function (pg, i) {
          var p = keep[i];
          if (norm(p.delta)) pg.setRotation(PDFLib.degrees(norm(p.rot + p.delta)));
          d.addPage(pg);
        });
        return save(d);
      }).then(function (blob) {
        var name = baseName(cur.file.name) + '-edited.pdf';
        download(blob, name);
        showResult('organize', 'Saved <strong>' + esc(name) + '</strong> &mdash; ' + plural(keep.length, 'page') + ', ' + esc(size(blob.size)), blob, name);
        showToast('Downloaded ' + name);
      }).catch(function (e) {
        note(err, 'Saving failed: ' + (e && e.message ? e.message : e));
      }).then(function () { busy(goBtn, false); });
    });
  })();

  /* ======================= Images → PDF ======================= */

  (function () {
    var listEl = $('#imgList');
    var opts = $('#imgOpts');
    var goBtn = $('#imgGo');
    var clearBtn = $('#imgClear');
    var stats = $('#imgStats');
    var pageSel = $('#imgPage');
    var orientSel = $('#imgOrient');
    var marginSel = $('#imgMargin');
    var err = errEl('images');
    var items = [];   // { file, url, w, h, err, prepared: Promise<{kind, bytes}> }

    var SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

    // EXIF orientation of a JPEG (1 when absent or unreadable).
    function jpegOrientation(b) {
      if (b[0] !== 0xFF || b[1] !== 0xD8) return 1;
      var o = 2;
      while (o + 4 < b.length) {
        if (b[o] !== 0xFF) return 1;
        var marker = b[o + 1], len = (b[o + 2] << 8) | b[o + 3];
        if (marker === 0xDA || marker === 0xD9) return 1;     // image data starts: no EXIF
        if (marker === 0xE1 && b[o + 4] === 0x45 && b[o + 5] === 0x78 && b[o + 6] === 0x69 && b[o + 7] === 0x66) {
          var t = o + 10, le = b[t] === 0x49;
          var r16 = function (p) { return le ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1]; };
          var r32 = function (p) { return le ? (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0 : ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0; };
          var ifd = t + r32(t + 4);
          var count = r16(ifd);
          for (var i = 0; i < count; i++) {
            var e = ifd + 2 + i * 12;
            if (e + 10 > b.length) return 1;
            if (r16(e) === 0x0112) { var v = r16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
          }
          return 1;
        }
        o += 2 + len;
      }
      return 1;
    }

    // Re-encode through a canvas (applies EXIF orientation).
    function viaCanvas(file, type, q) {
      var dec = window.createImageBitmap
        ? createImageBitmap(file, { imageOrientation: 'from-image' })
        : Promise.reject(new Error('no createImageBitmap'));
      return dec.then(function (bm) {
        var c = document.createElement('canvas');
        c.width = bm.width; c.height = bm.height;
        var ctx = c.getContext('2d');
        if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.drawImage(bm, 0, 0);
        if (bm.close) bm.close();
        return new Promise(function (resolve, reject) {
          c.toBlob(function (b) {
            c.width = c.height = 0;
            if (!b) return reject(new Error('encode'));
            readBytes(b).then(resolve, reject);
          }, type, q);
        });
      });
    }

    // Bytes pdf-lib can embed: { kind: 'jpg'|'png', bytes }
    function prepare(item) {
      return readBytes(item.file).then(function (b) {
        var isJpg = b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
        var isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
        if (isJpg && jpegOrientation(b) === 1) return { kind: 'jpg', bytes: b };
        if (isPng) return { kind: 'png', bytes: b };
        if (isJpg) {
          item.note = 'turned upright';
          return viaCanvas(item.file, 'image/jpeg', 0.95).then(function (x) { return { kind: 'jpg', bytes: x }; });
        }
        var t = item.file.type;
        var asPng = /gif|bmp|icon|svg/.test(t);
        item.note = 'converted to ' + (asPng ? 'PNG' : 'JPEG');
        return viaCanvas(item.file, asPng ? 'image/png' : 'image/jpeg', 0.92).then(function (x) {
          return { kind: asPng ? 'png' : 'jpg', bytes: x };
        });
      });
    }

    function render() {
      listEl.innerHTML = '';
      items.forEach(function (it, i) {
        var li = document.createElement('li');
        li.className = 'tf-file' + (it.err ? ' is-error' : '');
        li.draggable = true;
        li.innerHTML =
          '<span class="tf-handle" title="Drag to reorder">' + ICONS.grip + '</span>' +
          '<span class="tf-file-ico">' + (it.url && !it.err ? '<img alt="">' : 'IMG') + '</span>' +
          '<span class="tf-file-main"><span class="tf-file-name"></span><span class="tf-file-meta' + (it.err ? ' is-error' : '') + '"></span></span>' +
          '<span class="tf-file-btns">' +
            '<button type="button" class="tf-icon-btn" data-act="up"' + (i === 0 ? ' disabled' : '') + '>' + ICONS.up + '</button>' +
            '<button type="button" class="tf-icon-btn" data-act="down"' + (i === items.length - 1 ? ' disabled' : '') + '>' + ICONS.down + '</button>' +
            '<button type="button" class="tf-icon-btn is-danger" data-act="rm">' + ICONS.x + '</button>' +
          '</span>';
        var img = $('img', li);
        if (img) img.src = it.url;
        $('.tf-file-name', li).textContent = (i + 1) + '. ' + it.file.name;
        $('.tf-file-meta', li).textContent = it.err || ((it.w ? it.w + '×' + it.h + ' px · ' : '') + size(it.file.size) + (it.note ? ' · ' + it.note : ''));
        $('[data-act="up"]', li).setAttribute('aria-label', 'Move ' + it.file.name + ' up');
        $('[data-act="down"]', li).setAttribute('aria-label', 'Move ' + it.file.name + ' down');
        $('[data-act="rm"]', li).setAttribute('aria-label', 'Remove ' + it.file.name);
        li.addEventListener('click', function (e) {
          var b = e.target.closest('button');
          if (!b) return;
          var act = b.getAttribute('data-act');
          if (act === 'up') move(items, i, i - 1);
          else if (act === 'down') move(items, i, i + 1);
          else { if (it.url) URL.revokeObjectURL(it.url); items.splice(i, 1); }
          hideResult('images');
          render();
        });
        listEl.appendChild(li);
      });
      var good = items.filter(function (it) { return !it.err; }).length;
      opts.hidden = !items.length;
      clearBtn.hidden = !items.length;
      goBtn.disabled = !good;
      stats.textContent = items.length ? plural(good, 'page') + (items.length - good ? ' · ' + (items.length - good) + ' skipped' : '') : '';
    }

    sortable(listEl, '.tf-file', function (a, b) { move(items, a, b); hideResult('images'); render(); });

    wireDrop('images', function (list) {
      note(err, '');
      hideResult('images');
      var skipped = 0;
      list.forEach(function (file) {
        if (!/^image\//.test(file.type)) { skipped++; return; }
        var it = { file: file, url: URL.createObjectURL(file), w: 0, h: 0, err: '' };
        items.push(it);
        var probe = new Image();
        probe.onload = function () { it.w = probe.naturalWidth; it.h = probe.naturalHeight; render(); };
        probe.onerror = function () { it.err = '“' + file.name + '” can’t be opened by your browser — skipped.'; render(); };
        probe.src = it.url;
      });
      if (skipped) note(err, 'Skipped ' + plural(skipped, 'file') + ' that ' + (skipped === 1 ? 'isn’t an image' : 'aren’t images') + '.');
      render();
    });

    clearBtn.addEventListener('click', function () {
      items.forEach(function (it) { if (it.url) URL.revokeObjectURL(it.url); });
      items = [];
      note(err, '');
      hideResult('images');
      render();
    });

    goBtn.addEventListener('click', function () {
      var good = items.filter(function (it) { return !it.err; });
      if (!good.length) return;
      note(err, '');
      busy(goBtn, true);
      var margin = parseFloat(marginSel.value) || 0;
      var doc;
      ensureLib().then(function () { return PDFLib.PDFDocument.create(); }).then(function (d) {
        doc = d;
        return good.reduce(function (p, it) {
          return p.then(function () { return prepare(it); }).then(function (prep) {
            return prep.kind === 'jpg' ? doc.embedJpg(prep.bytes) : doc.embedPng(prep.bytes);
          }).then(function (img) {
            var iw = img.width, ih = img.height, pw, ph;
            if (pageSel.value === 'fit') {
              // 96 px per inch, so a 1920 px wide image makes a 20-inch page
              pw = iw * 0.75 + margin * 2;
              ph = ih * 0.75 + margin * 2;
            } else {
              var s = SIZES[pageSel.value];
              var land = orientSel.value === 'landscape' || (orientSel.value === 'auto' && iw > ih);
              pw = land ? s[1] : s[0];
              ph = land ? s[0] : s[1];
            }
            var page = doc.addPage([pw, ph]);
            var bw = pw - margin * 2, bh = ph - margin * 2;
            var sc = Math.min(bw / iw, bh / ih);
            var w = iw * sc, h = ih * sc;
            page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
          }).catch(function (e) {
            throw new Error('“' + it.file.name + '” could not be added: ' + (e && e.message ? e.message : e));
          });
        }, Promise.resolve());
      }).then(function () { return save(doc); }).then(function (blob) {
        var name = (good.length === 1 ? baseName(good[0].file.name) : 'images') + '.pdf';
        download(blob, name);
        render();   // show "turned upright" / "converted" notes
        showResult('images', 'Created <strong>' + esc(name) + '</strong> &mdash; ' + plural(good.length, 'page') + ', ' + esc(size(blob.size)), blob, name);
        showToast('Downloaded ' + name);
      }).catch(function (e) {
        note(err, e && e.message ? e.message : String(e));
      }).then(function () { busy(goBtn, false); });
    });
  })();

  /* ======================= Compress (lossless) ======================= */

  (function () {
    var info = $('#zipInfo');
    var err = errEl('compress');

    function deflate(bytes) {
      var cs = new CompressionStream('deflate');   // zlib format = FlateDecode
      var stream = new Blob([bytes]).stream().pipeThrough(cs);
      return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
    }

    // Flate-compress streams that have no filter at all (some generators
    // write content streams and fonts raw). XMP metadata is left readable,
    // as the PDF spec recommends.
    function compressRawStreams(doc) {
      if (typeof CompressionStream === 'undefined') return Promise.resolve(0);
      var L = PDFLib;
      var N = function (s) { return L.PDFName.of(s); };
      var jobs = [];
      doc.context.enumerateIndirectObjects().forEach(function (pair) {
        var ref = pair[0], obj = pair[1];
        if (!(obj instanceof L.PDFRawStream)) return;
        var dict = obj.dict;
        if (dict.get(N('Filter')) || dict.get(N('DecodeParms'))) return;
        var type = dict.get(N('Type'));
        if (type && (type === N('Metadata') || type === N('XRef') || type === N('ObjStm'))) return;
        if (obj.contents.length < 200) return;
        jobs.push(deflate(obj.contents).then(function (z) {
          if (z.length >= obj.contents.length) return 0;
          var nd = dict.clone(doc.context);
          nd.set(N('Filter'), N('FlateDecode'));
          nd.set(N('Length'), L.PDFNumber.of(z.length));
          doc.context.assign(ref, L.PDFRawStream.of(nd, z));
          return 1;
        }));
      });
      return Promise.all(jobs).then(function (r) { return r.reduce(function (a, b) { return a + b; }, 0); });
    }

    wireDrop('compress', function (list) {
      var file = list[0];
      note(err, '');
      hideResult('compress');
      info.innerHTML = '<li class="tf-file">' + fileIcon('PDF') + '<span class="tf-file-main"><span class="tf-file-name"></span><span class="tf-file-meta">Optimising…</span></span></li>';
      $('.tf-file-name', info).textContent = file.name;
      var pages = 0, packed = 0;
      openPdf(file).then(function (r) {
        pages = r.pages;
        return compressRawStreams(r.doc).then(function (n) {
          packed = n;
          return save(r.doc);
        });
      }).then(function (blob) {
        $('[data-drop="compress"]').classList.add('is-compact');
        $('.tf-file-meta', info).textContent = plural(pages, 'page') + ' · ' + size(file.size);
        var saved = file.size - blob.size;
        var pct = saved / file.size * 100;
        var name = baseName(file.name) + '-compressed.pdf';
        if (pct >= 1) {
          showResult('compress', 'Reduced from ' + esc(size(file.size)) + ' to <strong>' + esc(size(blob.size)) + '</strong> &mdash; ' +
            pct.toFixed(pct < 10 ? 1 : 0) + '% smaller, with nothing on the pages changed.' +
            (packed ? ' <span>(' + plural(packed, 'uncompressed stream') + ' compressed.)</span>' : ''), blob, name);
          var box = $('[data-result="compress"]');
          var btn = $('button', box);
          btn.className = 'btn btn-primary';
          btn.innerHTML = ICONS.dl + 'Download (' + esc(size(blob.size)) + ')';
        } else {
          showResult('compress', 'No worthwhile saving: the optimised copy would be ' + esc(size(blob.size)) + ' against ' +
            esc(size(file.size)) + ' now. This PDF is already compact. Images and embedded fonts, which usually make up most of a PDF, ' +
            'are not touched by this lossless clean-up. Keep your original.', null, null, true);
        }
      }).catch(function (e) {
        info.innerHTML = '';
        note(err, e && e.message ? e.message : String(e));
      });
    });
  })();
})();
