/* =============================================================
   Minimal ZIP writer — "store" method (no compression).

   Used by the image compressor and PDF tools to bundle several
   outputs into one download. JPEG, WebP, PNG and PDF data is
   already compressed, so deflating it again would save almost
   nothing; storing keeps this file tiny and fast.

   window.ZipStore.build([{ name: 'a.jpg', data: Uint8Array|ArrayBuffer }])
     → Blob (application/zip)

   File names are written as UTF-8 (general-purpose flag bit 11), so
   Burmese, Thai or CJK names survive. No ZIP64: the archive must stay
   under 4 GB, which is far beyond what a browser tab would hold anyway.
   ============================================================= */
(function () {
  'use strict';

  var TABLE = new Int32Array(256);
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    TABLE[n] = c;
  }

  function crc32(b) {
    var c = -1;
    for (var i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }

  function dosTime(d) {
    return {
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
    };
  }

  // Makes names unique inside the archive: a.jpg, a (2).jpg, a (3).jpg …
  function uniqueNames(list) {
    var seen = {};
    return list.map(function (f) {
      var name = String(f.name || 'file').replace(/[\\\/:*?"<>|\x00-\x1f]+/g, '_');
      var key = name.toLowerCase();
      if (!seen[key]) { seen[key] = 1; return name; }
      var dot = name.lastIndexOf('.');
      var base = dot > 0 ? name.slice(0, dot) : name;
      var ext = dot > 0 ? name.slice(dot) : '';
      var i = seen[key];
      var cand;
      do { i++; cand = base + ' (' + i + ')' + ext; } while (seen[cand.toLowerCase()]);
      seen[key] = i;
      seen[cand.toLowerCase()] = 1;
      return cand;
    });
  }

  function build(files) {
    var enc = new TextEncoder();
    var names = uniqueNames(files);
    var parts = [];
    var central = [];
    var offset = 0;
    var t = dosTime(new Date());

    files.forEach(function (f, i) {
      var data = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
      var name = enc.encode(names[i]);
      var crc = crc32(data);

      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);   // local file header
      lh.setUint16(4, 20, true);           // version needed
      lh.setUint16(6, 0x0800, true);       // UTF-8 names
      lh.setUint16(8, 0, true);            // method: store
      lh.setUint16(10, t.time, true);
      lh.setUint16(12, t.date, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true);
      lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true);
      lh.setUint16(28, 0, true);
      parts.push(lh.buffer, name, data);

      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);   // central directory header
      ch.setUint16(4, 20, true);           // made by
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true);
      ch.setUint16(12, t.time, true);
      ch.setUint16(14, t.date, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true);
      ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(ch.buffer, name);

      offset += 30 + name.length + data.length;
      if (offset > 0xFFFFFFFF) throw new Error('The ZIP would be larger than 4 GB.');
    });

    var cdSize = central.reduce(function (s, p) { return s + p.byteLength; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);

    return new Blob(parts.concat(central, [end.buffer]), { type: 'application/zip' });
  }

  window.ZipStore = { build: build, crc32: crc32 };
})();
