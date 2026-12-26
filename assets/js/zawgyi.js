/* =============================================================
   Zawgyi ↔ Unicode Converter
   Detection: Google myanmar-tools ZawgyiDetector (vendor/zawgyi-detector.js)
   Conversion: Rabbit rules (vendor/rabbit.js)
   Everything runs locally; nothing is sent anywhere.
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };

  var input      = $('#zgInput');
  var output     = $('#zgOutput');
  var detectBox  = $('#zgDetect');
  var detectText = $('#zgDetectText');
  var meter      = $('#zgMeter');
  var warn       = $('#zgWarn');
  var inEnc      = $('#zgInEnc');
  var outEnc     = $('#zgOutEnc');
  var inCount    = $('#zgInCount');
  var outCount   = $('#zgOutCount');
  var copyBtn    = $('#zgCopy');
  var pasteBtn   = $('#zgPaste');
  var clearBtn   = $('#zgClear');
  var swapBtn    = $('#zgSwap');
  var tabs       = document.querySelectorAll('.zg-bar .qr-tab');
  var toast      = $('#toast');
  var toastText  = $('#toastText');

  if (!input || !output) return;

  if (!window.Rabbit || !window.ZawgyiDetector) {
    detectText.textContent = 'The converter failed to load. Reload the page and try again.';
    return;
  }

  var detector = null;
  try { detector = new window.ZawgyiDetector(); } catch (e) { detector = null; }

  // Above HIGH the text is treated as Zawgyi, below LOW as Unicode; in
  // between, auto mode follows the more likely side but says it is unsure.
  var HIGH = 0.95, LOW = 0.05;
  var MYANMAR = /[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/;

  var SAMPLES = {
    // The well-known Burmese pangram, typed in Zawgyi.
    zawgyi: 'သီဟိုဠ္မွ ဉာဏ္ႀကီးရွင္သည္ အာယုဝဍ္ဎနေဆးၫႊန္းစာကို ဇလြန္ေဈးေဘးဗာဒံပင္ထက္ အဓိ႒ာန္လ်က္ ဂဃနဏဖတ္ခဲ့သည္။',
    // Article 1 of the Universal Declaration of Human Rights, in Unicode.
    unicode: 'လူတိုင်းသည် တူညီ လွတ်လပ်သော ဂုဏ်သိက္ခာဖြင့် လည်းကောင်း၊ တူညီလွတ်လပ်သော အခွင့်အရေးများဖြင့် လည်းကောင်း၊ မွေးဖွားလာသူများ ဖြစ်သည်။ ထိုသူတို့၌ ပိုင်းခြား ဝေဖန်တတ်သော ဉာဏ်နှင့် ကျင့်ဝတ် သိတတ်သော စိတ်တို့ရှိကြ၍ ထိုသူတို့သည် အချင်းချင်း မေတ္တာထား၍ ဆက်ဆံကျင့်သုံးသင့်၏။'
  };

  var mode = 'auto';      // 'auto' | 'z2u' | 'u2z'
  var timer = 0;

  /* ---------- Helpers ---------- */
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

  function countChars(s) {
    // Burmese is all in the BMP, but count code points so emoji count as one.
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) i++;
      n++;
    }
    return n.toLocaleString('en-US') + (n === 1 ? ' character' : ' characters');
  }

  function pct(p) {
    var v = p * 100;
    if (v > 99.9 && v < 100) return '>99.9%';
    if (v < 0.1 && v > 0) return '<0.1%';
    return (v >= 10 || v === 0 ? v.toFixed(0) : v.toFixed(1)) + '%';
  }

  function setEnc(el, enc) {
    if (!enc) { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = enc === 'z' ? 'Zawgyi' : 'Unicode';
    el.classList.toggle('is-zawgyi', enc === 'z');
  }

  /* ---------- Detection ---------- */
  // Returns { p: probability of Zawgyi, or null when there is no Burmese text }
  function detect(text) {
    if (!MYANMAR.test(text)) return { p: null };
    if (!detector) return { p: 0.5 };
    var p = detector.getZawgyiProbability(text);
    if (p === Number.NEGATIVE_INFINITY || isNaN(p)) return { p: null };
    return { p: p };
  }

  function renderDetect(p) {
    detectBox.classList.remove('is-zawgyi', 'is-unsure');
    if (p === null) {
      meter.style.width = '0';
      detectText.textContent = input.value ? 'No Burmese text found' : 'Paste Burmese text to detect its encoding';
      return;
    }
    meter.style.width = Math.max(3, Math.round(p * 100)) + '%';
    var label;
    if (p >= HIGH) { label = 'Zawgyi'; detectBox.classList.add('is-zawgyi'); }
    else if (p <= LOW) { label = 'Unicode'; }
    else { label = 'not sure'; detectBox.classList.add('is-unsure'); }
    detectText.innerHTML = '';
    var a = document.createElement('span');
    a.className = 'zg-detect-num';
    a.textContent = pct(p) + ' Zawgyi';
    var b = document.createElement('span');
    b.appendChild(document.createTextNode(' · '));
    var strong = document.createElement('strong');
    strong.textContent = label === 'not sure' ? 'Not sure' : 'Looks like ' + label;
    b.appendChild(strong);
    detectText.appendChild(a);
    detectText.appendChild(b);
  }

  /* ---------- Conversion ---------- */
  function run() {
    var text = input.value;
    var d = detect(text);
    renderDetect(d.p);

    // Which direction actually runs.
    var dir = mode;
    var tie = false;
    if (mode === 'auto') {
      dir = d.p === null ? null : (d.p >= 0.5 ? 'z2u' : 'u2z');
      if (d.p !== null && d.p > LOW && d.p < HIGH) {
        // Unsure: prefer the reading that survives a round trip. Real
        // Unicode converts to Zawgyi and back unchanged, and so does real
        // Zawgyi the other way; text read in the wrong encoding usually does not.
        var R = window.Rabbit;
        var asZ = R.uni2zg(R.zg2uni(text)) === text;
        var asU = R.zg2uni(R.uni2zg(text)) === text;
        if (asZ !== asU) { dir = asZ ? 'z2u' : 'u2z'; tie = true; }
      }
    }

    var out = text;
    if (dir === 'z2u') out = window.Rabbit.zg2uni(text);
    else if (dir === 'u2z') out = window.Rabbit.uni2zg(text);
    output.value = out;

    // Fonts and badges follow the encoding of each box.
    var inZ = dir === 'z2u', outZ = dir === 'u2z';
    input.classList.toggle('is-zawgyi', inZ);
    output.classList.toggle('is-zawgyi', outZ);
    setEnc(inEnc, dir ? (inZ ? 'z' : 'u') : null);
    setEnc(outEnc, dir ? (outZ ? 'z' : 'u') : null);

    inCount.textContent = countChars(text);
    outCount.textContent = countChars(out);

    // Warn when a manual choice fights a confident detection: converting
    // Unicode "from Zawgyi" (or the reverse) scrambles the text.
    var msg = '';
    if (d.p !== null) {
      if (mode === 'z2u' && d.p <= LOW) {
        msg = 'This text looks like Unicode already. Converting it from Zawgyi will scramble it — choose Auto-detect or Unicode → Zawgyi.';
      } else if (mode === 'u2z' && d.p >= HIGH) {
        msg = 'This text looks like Zawgyi already. Converting it from Unicode will scramble it — choose Auto-detect or Zawgyi → Unicode.';
      } else if (mode === 'auto' && d.p > LOW && d.p < HIGH) {
        msg = 'The detector is not sure about this text (short text often is). Auto-detect went with ' +
              (dir === 'z2u' ? 'Zawgyi → Unicode' : 'Unicode → Zawgyi') +
              (tie ? ', the only direction that converts back cleanly' : '') +
              '; pick the direction yourself if the result looks wrong.';
      }
    }
    warn.textContent = msg;
    warn.hidden = !msg;
  }

  function schedule() {
    window.clearTimeout(timer);
    // Short text converts on every keystroke; long pastes get a brief pause.
    if (input.value.length < 4000) run();
    else timer = window.setTimeout(run, 150);
  }

  function setMode(m) {
    mode = m;
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-dir') === m;
      tabs[i].classList.toggle('is-active', on);
      tabs[i].setAttribute('aria-checked', on ? 'true' : 'false');
      tabs[i].tabIndex = on ? 0 : -1;
    }
    run();
  }

  /* ---------- Events ---------- */
  input.addEventListener('input', schedule);

  for (var i = 0; i < tabs.length; i++) {
    tabs[i].addEventListener('click', function () { setMode(this.getAttribute('data-dir')); });
    tabs[i].addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      var list = Array.prototype.slice.call(tabs);
      var idx = list.indexOf(this) + (e.key === 'ArrowRight' ? 1 : -1);
      var next = list[(idx + list.length) % list.length];
      next.focus();
      setMode(next.getAttribute('data-dir'));
    });
  }
  setMode('auto');

  swapBtn.addEventListener('click', function () {
    if (!output.value) return;
    input.value = output.value;
    if (mode === 'z2u') setMode('u2z');
    else if (mode === 'u2z') setMode('z2u');
    else run();
    input.focus();
  });

  copyBtn.addEventListener('click', function () {
    if (!output.value) { showToast('Nothing to copy yet'); return; }
    writeClipboard(output.value)
      .then(function () { showToast('Result copied'); })
      .catch(function () { output.select(); showToast('Copy failed — press Ctrl+C'); });
  });

  clearBtn.addEventListener('click', function () {
    input.value = '';
    run();
    input.focus();
  });

  pasteBtn.addEventListener('click', function () {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      input.focus();
      showToast('Press Ctrl+V to paste');
      return;
    }
    navigator.clipboard.readText().then(function (t) {
      input.value = t;
      run();
    }).catch(function () {
      input.focus();
      showToast('Press Ctrl+V to paste');
    });
  });

  var sampleBtns = document.querySelectorAll('[data-sample]');
  for (var j = 0; j < sampleBtns.length; j++) {
    sampleBtns[j].addEventListener('click', function () {
      input.value = SAMPLES[this.getAttribute('data-sample')] || '';
      if (mode !== 'auto') setMode('auto'); else run();
    });
  }
})();
