/* ProjectPrivateKey — Market Live Chart (v118)
   6 instrumen × 12 timeframe, candle langsung dari feed eksternal lewat Edge Function
   "scanner-data" (JWT + paket diperiksa di server).

   Timeframe yang tidak disediakan feed (M3, M10, M45, H3, W1) DIGABUNG sendiri
   dari timeframe dasar: M3←1m×3, M10←5m×2, M45←15m×3, H3←1h×3, W1←1d×5.

   v118:
   - chart bisa digeser bebas (mouse & sentuh), di-zoom waktu (pinch / +− / roda),
     dan skala HARGA bisa diregangkan/dirapatkan (seret sumbu harga kanan, atau ↕+/↕−).
   - tombol OTak (🧠) di dalam chart memulai pemindaian; radar berjalan di chart ini.
   Tidak ada auto-order, tidak ada ramalan arah. */
(function () {
  'use strict';

  var SYMS = [
    { id: 'XAUUSD', label: 'XAUUSD', tag: 'GOLD' },
    { id: 'BTCUSD', label: 'BTC', tag: 'BTCUSD' },
    { id: 'USDJPY', label: 'USDJPY', tag: 'JPY' },
    { id: 'EURUSD', label: 'EURUSD', tag: 'EUR' },
    { id: 'USTEC', label: 'NASDAQ', tag: 'US100' },
    { id: 'US500', label: 'SNP', tag: 'S&P 500' }
  ];

  // base = interval yang benar-benar ada di feed, x = jumlah candle dasar per 1 candle tampil
  var TFS = [
    { id: 'M1', base: '1m', x: 1 },
    { id: 'M3', base: '1m', x: 3 },
    { id: 'M5', base: '5m', x: 1 },
    { id: 'M10', base: '5m', x: 2 },
    { id: 'M15', base: '15m', x: 1 },
    { id: 'M30', base: '30m', x: 1 },
    { id: 'M45', base: '15m', x: 3 },
    { id: 'H1', base: '1h', x: 1 },
    { id: 'H3', base: '1h', x: 3 },
    { id: 'H4', base: '4h', x: 1 },
    { id: 'D1', base: '1d', x: 1 },
    { id: 'W1', base: '1d', x: 5 }
  ];

  var FN = '/functions/v1/scanner-data';
  function cfg() { return window.APP_CONFIG || {}; }
  function fnUrl() {
    var c = cfg();
    var own = String(c.scannerFunctionUrl || '').trim();
    if (own) return own;
    var base = String(c.supabaseUrl || '').replace(/\/+$/, '');
    return base ? base + FN : '';
  }
  function authHeaders() {
    var app = window.memberApp || null;
    var client = app && app.client;
    if (!client || !client.auth) return Promise.reject(new Error('NO_SESSION'));
    return client.auth.getSession().then(function (res) {
      var tok = res && res.data && res.data.session && res.data.session.access_token;
      if (!tok) throw new Error('NO_SESSION');
      return { apikey: cfg().supabaseAnonKey || '', Authorization: 'Bearer ' + tok };
    });
  }

  var $ = function (id) { return document.getElementById(id); };
  function isEN() { try { return localStorage.getItem('ppk-locale') === 'en'; } catch (e) { return false; } }
  function T(id, en) { return isEN() ? en : id; }

  var state = {
    sym: 'XAUUSD', tf: 'M5', bars: [], offset: 0, zoom: 70, priceZoom: 1, trends: [], trendProg: 1, zone: null, scan: { on: false, prog: 0, dir: 1, raf: 0 }, tick: { mid: null, bid: null, ask: null, at: 0, age: null },
    busy: false, timer: null, mounted: false, err: ''
  };
  var reqSeq = 0;
  var cache = {};

  function tfOf(id) { for (var i = 0; i < TFS.length; i++) if (TFS[i].id === id) return TFS[i]; return TFS[2]; }
  function symOf(id) { for (var i = 0; i < SYMS.length; i++) if (SYMS[i].id === id) return SYMS[i]; return SYMS[0]; }

  /* ---------- data ---------- */
  function fetchBase(feed, iv, limit) {
    var url = fnUrl();
    if (!url) return Promise.reject(new Error('NO_CONFIG'));
    return authHeaders().then(function (h) {
      return fetch(url + '?symbol=' + encodeURIComponent(feed) + '&interval=' + encodeURIComponent(iv) + '&limit=' + limit, { headers: h, cache: 'no-store' });
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw new Error('NO_PLAN');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      return (j.bars || []).map(function (b) {
        return { time: Date.parse(b.openTime), open: +b.open, high: +b.high, low: +b.low, close: +b.close, isOpen: !!b.isOpen };
      }).filter(function (b) { return isFinite(b.time) && [b.open, b.high, b.low, b.close].every(isFinite); })
        .sort(function (a, b) { return a.time - b.time; });
    });
  }

  function aggregate(bars, x) {
    if (x <= 1) return bars;
    var out = [];
    for (var i = 0; i < bars.length; i += x) {
      var chunk = bars.slice(i, i + x);
      if (!chunk.length) continue;
      var o = chunk[0], c = chunk[chunk.length - 1];
      var hi = -Infinity, lo = Infinity;
      chunk.forEach(function (b) { if (b.high > hi) hi = b.high; if (b.low < lo) lo = b.low; });
      out.push({ time: o.time, open: o.open, high: hi, low: lo, close: c.close, isOpen: c.isOpen });
    }
    return out;
  }

  function load(force) {
    var tf = tfOf(state.tf), sym = symOf(state.sym);
    var key = state.sym + '|' + state.tf;
    var hit = cache[key];
    if (hit && !force && Date.now() - hit.at < 4000) { state.bars = hit.bars; draw(); return Promise.resolve(); }
    state.busy = true;
    var mySeq = ++reqSeq;
    var need = tf.x > 1 ? Math.min(1500, 300 * tf.x) : 300;
    if (!state.bars.length) setState(T('memuat candle…', 'loading candles…'));
    return fetchBase(sym.id, tf.base, need).then(function (base) {
      if (mySeq !== reqSeq) return;                      // sudah ganti simbol/TF — buang jawaban basi
      var bars = aggregate(base, tf.x);
      var closed = bars.filter(function (b) { return !b.isOpen; });
      bars = closed.length >= 20 ? closed : bars.slice(0, -1);
      if (!bars.length) throw new Error('NO_DATA');
      state.bars = bars;
      state.err = '';
      cache[key] = { at: Date.now(), bars: bars };
      state.busy = false;
      setState('');
      draw();
    }).catch(function (err) {
      if (mySeq !== reqSeq) return;
      state.busy = false;
      var msg = String(err && err.message || '');
      state.err = msg;
      state.bars = [];
      draw();
      setState(msg === 'NO_DATA' ? T('Feed tidak punya ' + state.tf + ' untuk ' + sym.label + ' — pilih timeframe lain (M5 ke atas biasanya ada).',
        'The feed has no ' + state.tf + ' for ' + sym.label + ' — pick another timeframe (M5 and up usually exist).')
        : msg === 'NO_PLAN' ? T('Chart live hanya untuk paket VVIP.', 'Live chart is VVIP only.')
          : msg === 'NO_SESSION' ? T('Masuk dulu untuk melihat chart live.', 'Sign in to see the live chart.')
            : T('Feed sedang tidak menjawab. Coba lagi.', 'Feed is not answering. Try again.'), true);
    });
  }

  function setState(msg, bad) {
    var el = $('mkState');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('bad', !!bad);
  }

  /* ---------- geometri ---------- */
  var PAD_R = 54;   // lebar sumbu harga kanan
  function viewRange(src) {
    var bars = src && src.length ? src : state.bars, n = Math.min(state.zoom, bars.length);
    var end = bars.length - Math.max(0, Math.min(state.offset, bars.length - 10));
    var start = Math.max(0, end - n);
    return { start: start, end: end, view: bars.slice(start, end) };
  }
  function priceBounds(view) {
    var hi = -Infinity, lo = Infinity;
    view.forEach(function (b) { if (b.high > hi) hi = b.high; if (b.low < lo) lo = b.low; });
    if (!isFinite(hi) || !isFinite(lo) || hi <= lo) { hi = (hi || 1) + 0.5; lo = (lo || 0) - 0.5; }
    var mid = (hi + lo) / 2, half = ((hi - lo) / 2) / Math.max(0.25, Math.min(6, state.priceZoom));
    return { hi: mid + half * 1.06, lo: mid - half * 1.06, mid: mid };
  }

  /* ---------- gambar ---------- */
  function draw() {
    var cv = $('mktChart');
    if (!cv) return;
    var wrap = cv.parentElement;
    var W = wrap.clientWidth || 320, H = wrap.clientHeight || 280;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    var g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    var left = 6, right = W - PAD_R, top = 12, bottom = H - 20;
    var bars = state.bars;
    if (!bars.length) {
      g.fillStyle = 'rgba(107,127,153,.85)';
      g.font = '700 10px ui-monospace,monospace';
      g.textAlign = 'center';
      g.fillText(T('menunggu data feed…', 'waiting for feed data…'), W / 2, H / 2);
      paintHead();
      return;
    }

    var src = series();                                  // v130: + candle live di ujung kanan
    var r = viewRange(src);
    var view = r.view.length ? r.view : src.slice(-Math.min(state.zoom, src.length));
    var pb = priceBounds(view);
    var y = function (p) { return bottom - (p - pb.lo) / (pb.hi - pb.lo) * (bottom - top); };

    // grid + label harga
    var digits = digitsOf();
    g.strokeStyle = 'rgba(13,99,201,0.10)'; g.lineWidth = 1;
    g.font = '700 8px ui-monospace,monospace'; g.fillStyle = 'rgba(107,127,153,0.95)'; g.textAlign = 'left';
    for (var i = 0; i <= 4; i++) {
      var gy = top + (bottom - top) * i / 4;
      g.beginPath(); g.moveTo(left, gy); g.lineTo(right, gy); g.stroke();
      g.fillText(fmt(pb.hi - (pb.hi - pb.lo) * i / 4, digits), right + 5, gy + 3);
    }

    // candle
    var step = (right - left) / view.length;
    var bw = Math.max(1.2, Math.min(11, step * 0.62));
    view.forEach(function (b, i2) {
      var x = left + step * (i2 + 0.5);
      var up = b.close >= b.open;
      var col = up ? '#0f9d58' : '#d93025';
      g.save();
      if (b.live) g.globalAlpha = 0.72;                  // candle yang sedang berjalan
      g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y(b.high)); g.lineTo(x, y(b.low)); g.stroke();
      var yo = y(b.open), yc = y(b.close);
      var y0 = Math.min(yo, yc), hh = Math.max(1.2, Math.abs(yc - yo));
      g.fillRect(x - bw / 2, y0, bw, hh);
      if (b.live) {                                      // titik harga berjalan
        g.globalAlpha = 1;
        g.fillStyle = col;
        g.beginPath(); g.arc(x, y(b.close), 2.1, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1;
        g.beginPath(); g.arc(x, y(b.close), 2.1, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    });

    // v124: SCAN CANDLE — penanda berjalan mengikuti CANDLE satu per satu (bukan garis layar)
    if (state.scan && state.scan.on) {
      var nScan = view.length;
      if (nScan > 2) {
        var pi = Math.max(0, Math.min(nScan - 1, Math.round(state.scan.prog * (nScan - 1))));
        var cx = function (i2) { return left + step * (i2 + 0.5); };
        // jejak pola harga yang sudah dipindai
        g.save();
        g.beginPath(); g.rect(left, top, right - left, bottom - top); g.clip();
        g.strokeStyle = 'rgba(232,163,61,.62)'; g.lineWidth = 1.25; g.setLineDash([]);
        g.beginPath();
        for (var si = 0; si <= pi; si++) {
          var yy = y(view[si].close);
          if (si === 0) g.moveTo(cx(si), yy); else g.lineTo(cx(si), yy);
        }
        g.stroke();
        // garis bantu tipis di candle yang sedang dipindai
        var mx = cx(pi), my = y(view[pi].close);
        g.strokeStyle = 'rgba(232,163,61,.34)'; g.lineWidth = 1; g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(mx, top); g.lineTo(mx, bottom); g.stroke();
        g.setLineDash([]);
        // sorotan candle aktif
        var bwS = Math.max(3, Math.min(14, step * 0.8));
        g.strokeStyle = 'rgba(232,163,61,.8)'; g.lineWidth = 1.2;
        g.strokeRect(mx - bwS / 2, y(view[pi].high) - 2, bwS, Math.max(4, y(view[pi].low) - y(view[pi].high) + 4));
        // titik + cincin berdenyut
        var pulse = 5 + 4 * (0.5 + 0.5 * Math.sin(Date.now() / 240));
        g.fillStyle = 'rgba(251,191,36,.16)';
        g.beginPath(); g.arc(mx, my, pulse, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#f0a825';
        g.beginPath(); g.arc(mx, my, 2.6, 0, Math.PI * 2); g.fill();
        g.restore();
        // label kecil dengan latar bulat supaya terbaca di atas candle
        g.save(); g.beginPath(); g.rect(left, top, right - left, bottom - top); g.clip();
        g.font = '800 7.5px ui-monospace,monospace'; g.textAlign = 'left';
        var lbl = T('PINDAI CANDLE ' + (pi + 1) + '/' + nScan, 'CANDLE SCAN ' + (pi + 1) + '/' + nScan);
        var lw = g.measureText(lbl).width + 10, lh = 13;
        var lx = Math.max(left + 1, Math.min(right - lw - 1, mx - lw / 2));
        var ly = my - 9 - lh < top + 2 ? my + 10 : my - 9 - lh;
        g.fillStyle = 'rgba(255,248,232,.96)';
        g.strokeStyle = 'rgba(232,163,61,.55)'; g.lineWidth = 1;
        if (g.roundRect) { g.beginPath(); g.roundRect(lx, ly, lw, lh, 5); g.fill(); g.stroke(); }
        else { g.fillRect(lx, ly, lw, lh); g.strokeRect(lx, ly, lw, lh); }
        g.fillStyle = 'rgba(150,104,0,.98)';
        g.fillText(lbl, lx + 5, ly + 9.4);
        g.restore();
      }
    }

    // v132: harga terakhir dihitung lebih awal — dipakai label tren untuk menghindar
    var lastBar = view[view.length - 1];
    var lastPx = lastBar.close, chg = 0;
    if (state.offset <= 0) {
      var tk0 = state.tick || {}, a0 = tickAge();
      if (isFinite(tk0.mid) && a0 != null && a0 <= 120) lastPx = tk0.mid;
    }
    if (view[0].open) chg = (lastPx - view[0].open) / view[0].open * 100;
    var ly = Math.max(top + 9, Math.min(bottom - 9, y(lastPx)));

    /* v132: garis tren digambar dari swing NYATA lalu diteruskan ke tepi kanan
       (seperti garis tren MT5). Label ditaruh di ujung kanan supaya tidak menimpa candle. */
    if (state.trends && state.trends.length) {
      var t00 = view[0].time, t99 = view[view.length - 1].time;
      var dtv = view.length > 1 ? (t99 - t00) / (view.length - 1) : 300000;
      var tx = function (t) { return left + step * ((t - t00) / dtv + 0.5); };
      var prog = Math.max(0, Math.min(1, state.trendProg));
      var takenX = [ly];                                  // hindari label harga & label lain
      state.trends.forEach(function (L) {
        if (!L || !isFinite(L.p1) || !isFinite(L.p2) || !isFinite(L.t1) || !isFinite(L.t2) || L.t2 === L.t1) return;
        var k = (L.p2 - L.p1) / (L.t2 - L.t1);              // harga per milidetik
        var priceAtX = function (x) { var t = t00 + ((x - left) / step - 0.5) * dtv; return L.p2 + k * (t - L.t2); };
        var sup = L.kind === 'support';
        var xa = Math.max(left + 1, Math.min(right, tx(L.t1)));
        var xEnd = xa + (right - xa) * prog;
        // v133: potong garis tepat di tepi area harga — label nempel di ujung yang benar-benar terlihat
        var yA = y(priceAtX(xa)), yB = y(priceAtX(xEnd));
        var xClip = xEnd;
        if (yB < top || yB > bottom) {
          var limitY = yB < top ? top : bottom;
          var f = (yA - yB) !== 0 ? (yA - limitY) / (yA - yB) : 0;
          if (f > 0 && f < 1) { xClip = xa + (xEnd - xa) * f; yB = limitY; }
          else if (f >= 1) { xClip = xa; yB = yA; }
        }
        g.save();
        g.strokeStyle = sup ? 'rgba(15,157,88,' + (L.approx ? 0.5 : 0.85) + ')' : 'rgba(217,48,37,' + (L.approx ? 0.48 : 0.8) + ')';
        g.lineWidth = L.approx ? 1.4 : 1.8; g.lineCap = 'round';
        if (L.approx) g.setLineDash([6, 4]);                 // garis perkiraan = putus-putus
        g.beginPath(); g.moveTo(xa, yA); g.lineTo(xClip, yB); g.stroke();
        g.setLineDash([]);
        // titik jangkar di KEDUA swing yang dipakai garis — biar kelihatan garisnya
        // memang lewat dua titik struktur, bukan garis karangan
        if (prog > 0.05) {
          g.fillStyle = sup ? 'rgba(15,157,88,.95)' : 'rgba(217,48,37,.92)';
          g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1;
          [L.t1, L.t2].forEach(function (tt) {
            if (!isFinite(tt)) return;
            var ax = tx(tt);
            if (ax < left - 1 || ax > right + 1) return;
            var ay = y(priceAtX(ax));
            if (ay < top - 2 || ay > bottom + 2) return;
            g.beginPath(); g.arc(ax, ay, 2.3, 0, Math.PI * 2); g.fill(); g.stroke();
          });
        }
        g.restore();
        if (prog > 0.96) {
          // label di ujung kanan garis, dijepit di dalam plot & tidak menimpa label lain
          g.font = '800 7px ui-monospace,monospace';
          var txt = sup ? T('TREN BAWAH', 'LOWER TREND') : T('TREN ATAS', 'UPPER TREND');
          var lw2 = g.measureText(txt).width + 8;
          var lx2 = Math.max(left + 1, Math.min(right - lw2 - 1, xClip - lw2 - 2));
          var lpy = Math.max(top + 7, Math.min(bottom - 2, yB - 5));
          for (var guard = 0; guard < 6; guard++) {
            var hit = false;
            takenX.forEach(function (oy) { if (Math.abs(oy - (lpy - 3)) < 12) hit = true; });
            if (!hit) break;
            lpy = lpy + 13 > bottom - 2 ? lpy - 13 : lpy + 13;
          }
          lpy = Math.max(top + 7, Math.min(bottom - 2, lpy));
          takenX.push(lpy - 3);
          g.fillStyle = sup ? 'rgba(15,157,88,.92)' : 'rgba(217,48,37,.9)';
          if (g.roundRect) { g.beginPath(); g.roundRect(lx2, lpy - 7.5, lw2, 10, 3); g.fill(); }
          else g.fillRect(lx2, lpy - 7.5, lw2, 10);
          g.fillStyle = '#fff'; g.textAlign = 'center';
          g.fillText(txt, lx2 + lw2 / 2, lpy);
        }
      });
    }

    /* v131: ZONA ENTRY hasil pindai digambar sebagai pita harga (seperti kotak OB di MT5),
       plus garis SL tipis. Satu label gabungan supaya tidak bertumpuk dengan candle. */
    if (state.zone && isFinite(state.zone.low) && isFinite(state.zone.high)) {
      var zLo = Math.min(state.zone.low, state.zone.high), zHi = Math.max(state.zone.low, state.zone.high);
      var zTop = Math.max(top - 4, Math.min(bottom + 4, y(zHi)));
      var zBot = Math.max(top - 4, Math.min(bottom + 4, y(zLo)));
      var zBad = state.zone.state === 'LEBAR', zWarn = state.zone.state === 'CUKUP';
      var zCol = zBad ? '217,48,37' : zWarn ? '203,132,26' : '37,99,235';
      g.save();
      g.fillStyle = 'rgba(' + zCol + ',.18)';
      g.fillRect(left, zTop, right - left, Math.max(3, zBot - zTop));
      g.strokeStyle = 'rgba(' + zCol + ',.75)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(left, zTop); g.lineTo(right, zTop); g.moveTo(left, zBot); g.lineTo(right, zBot); g.stroke();
      // penanda tebal di tepi kiri sebagai "dinding" zona
      g.fillStyle = 'rgba(' + zCol + ',.9)';
      g.fillRect(left, zTop, 2.5, Math.max(3, zBot - zTop));
      if (isFinite(state.zone.sl)) {
        var slY = y(state.zone.sl);
        if (slY > top - 2 && slY < bottom + 2) {
          g.strokeStyle = 'rgba(217,48,37,.8)'; g.lineWidth = 1.1; g.setLineDash([5, 3]);
          g.beginPath(); g.moveTo(left, slY); g.lineTo(right, slY); g.stroke();
          g.setLineDash([]);
        }
      }
      // satu label gabungan, di atas pita (atau di bawah kalau tidak ada ruang)
      var zLbl = T('ZONA ', 'ZONE ') + fmt(zLo, digits) + '–' + fmt(zHi, digits)
        + (isFinite(state.zone.sl) ? ' · SL ' + fmt(state.zone.sl, digits) : '');
      g.font = '800 7.5px ui-monospace,monospace';
      var zw = g.measureText(zLbl).width + 10, zh = 12;
      var zx2 = left + 3;
      var zy2 = zBot + 3;                                 // label di bawah pita (tidak menimpa garis SL)
      if (zy2 + zh > bottom - 1) zy2 = zTop - zh - 3;
      if (zy2 < top) zy2 = Math.max(top, Math.min(bottom - zh, zBot - zh - 3));
      g.fillStyle = 'rgba(' + zCol + ',.94)';
      if (g.roundRect) { g.beginPath(); g.roundRect(zx2, zy2, zw, zh, 4); g.fill(); }
      else g.fillRect(zx2, zy2, zw, zh);
      g.fillStyle = '#fff'; g.textAlign = 'left';
      g.fillText(zLbl, zx2 + 5, zy2 + 8.6);
      g.restore();
    }

    // garis harga terakhir + label  (v130: = harga tick live, dijepit di dalam chart)
    var last = lastPx;
    state.drawn = { price: last, live: !!lastBar.live, at: Date.now(), hi: pb.hi, lo: pb.lo, plotTop: top, plotBottom: bottom, y: ly };
    g.strokeStyle = 'rgba(30,136,229,0.85)'; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(left, ly); g.lineTo(right, ly); g.stroke(); g.setLineDash([]);
    var tag = fmt(last, digits);
    g.font = '800 9px ui-monospace,monospace';
    var tw = g.measureText(tag).width + 10;
    g.fillStyle = chg >= 0 ? '#0f9d58' : '#d93025';
    g.fillRect(W - tw - 2, ly - 8, tw, 16);
    g.fillStyle = '#fff'; g.textAlign = 'center';
    g.fillText(tag, W - tw / 2 - 2, ly + 3);

    // label waktu
    g.textAlign = 'left'; g.fillStyle = 'rgba(107,127,153,0.9)'; g.font = '700 8px ui-monospace,monospace';
    [0, Math.floor(view.length / 2), view.length - 1].forEach(function (idx) {
      var b = view[idx];
      if (!b) return;
      var lbl = timeLabel(b.time, state.tf);
      var x = left + step * (idx + 0.5);
      g.textAlign = idx === 0 ? 'left' : idx === view.length - 1 ? 'right' : 'center';
      g.fillText(lbl, idx === 0 ? left + 1 : idx === view.length - 1 ? right : x, H - 6);
    });

    paintHead(last, chg);
  }

  /* ---------- v129: harga TICK live (bukan cuma candle tertutup) ----------
     Chart sebelumnya hanya menggambar candle tertutup, jadi angka kepala chart bisa
     ketinggalan 1-3 menit. Sekarang kepala chart memakai quote tick dari feed
     (umur tick ditampilkan), dan angka ini juga dipakai kartu keputusan. */
  var FEED_BASE = 'https://biquote.io/api';
  function tickAge() {
    var tk = state.tick || {};
    if (!tk.at) return null;
    // v130: umur harga diambil dari FEED (quoteAgeSeconds) lalu ditambah waktu
    // berjalan sejak jawaban diterima. Sebelumnya cuma jam lokal → selalu "0s lalu"
    // walau feed sudah berhenti menjawab.
    var base = isFinite(tk.age0) ? tk.age0 : 0;
    return Math.max(0, Math.round(base + (Date.now() - tk.at) / 1000));
  }
  function pollTick() {
    var sym = state.sym;
    var url = FEED_BASE + '/' + encodeURIComponent(sym) + '?allowStale=false&t=' + Date.now();
    fetch(url, { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) {
        if (state.sym !== sym) return;
        var mid = Number(j && j.mid);
        if (!isFinite(mid) || mid <= 0) return;
        var qa = Number(j && j.quoteAgeSeconds);
        var day = Number(j && j.dayDiffPercent);
        state.tick = { mid: mid, bid: Number(j.bid), ask: Number(j.ask), at: Date.now(),
          age0: isFinite(qa) ? Math.max(0, qa) : 0, day: isFinite(day) ? day : null };
        draw();
        paintTickAge();
      })
      .catch(function () { });
  }
  function paintTickAge() {
    var el = $('mkTick');
    if (!el) return;
    var a = tickAge();
    if (a == null) { el.textContent = ''; return; }
    el.textContent = T(a + 's lalu', a + 's ago');
    el.className = 'mk-tick' + (a <= 30 ? ' ok' : a <= 120 ? ' warn' : ' bad');
  }
  var tickTimer = 0, tickAgeTimer = 0;
  function startTick() {
    if (tickTimer) return;
    pollTick();
    tickTimer = setInterval(function () {
      if (document.hidden) return;
      if (!$('mkCard')) return;
      pollTick();
    }, 5000);
    // v130: label umur ikut berdetak tiap detik walau feed berhenti
    tickAgeTimer = setInterval(function () {
      if (document.hidden) return;
      paintTickAge();
    }, 1000);
  }

  /* v130: candle yang SEDANG berjalan (dari harga tick) — supaya ujung kanan chart,
     label harga terakhir, dan angka besar di kepala chart selalu sama persis. */
  function tfMs(id) {
    var t = tfOf(id);
    var base = { '1m': 60000, '5m': 300000, '15m': 900000, '30m': 1800000, '1h': 3600000, '4h': 14400000, '1d': 86400000 }[t.base] || 300000;
    return base * t.x;
  }
  function liveBar() {
    var tk = state.tick || {};
    var a = tickAge();
    if (!isFinite(tk.mid) || tk.mid <= 0 || a == null || a > 120) return null;
    var bars = state.bars;
    if (!bars.length) return null;
    // kalau user sedang menggeser ke masa lalu, jangan tempel candle live di ujungnya
    if (state.offset > 0) return null;
    var lastB = bars[bars.length - 1];
    var mid = tk.mid;
    return {
      time: lastB.time + tfMs(state.tf), open: lastB.close,
      high: Math.max(lastB.close, mid), low: Math.min(lastB.close, mid),
      close: mid, isOpen: true, live: true
    };
  }
  function series() {
    var lb = liveBar();
    return lb ? state.bars.concat([lb]) : state.bars;
  }

  function digitsOf() {
    var s = state.sym;
    if (s === 'XAUUSD') return 2;
    if (s === 'USDJPY') return 3;
    if (s === 'BTCUSD') return 1;
    if (s === 'USTEC' || s === 'US500') return 2;
    return 5;
  }
  function fmt(p, d) {
    if (!isFinite(p)) return '—';
    var s = p.toFixed(d);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }
  function timeLabel(t, tf) {
    var d = new Date(t);
    var p = function (v) { return String(v).padStart(2, '0'); };
    if (tf === 'D1' || tf === 'W1') return p(d.getDate()) + '/' + p(d.getMonth() + 1);
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function paintHead(last, chg) {
    var p = $('mkPrice'), c = $('mkChange'), s = $('mkSymLabel'), t = $('mkTfLabel'), m = $('mkMeta');
    var bars = state.bars;
    var tk = state.tick || {};
    var ageNow = tickAge();
    var liveOk = isFinite(tk.mid) && tk.mid > 0 && ageNow != null && ageNow <= 120;
    var price = liveOk ? tk.mid : (isFinite(last) ? last : (bars.length ? bars[bars.length - 1].close : NaN));
    if (p) p.textContent = fmt(price, digitsOf());
    if (c) {
      var v = isFinite(chg) ? chg : 0;
      c.textContent = (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
      c.className = 'mk-change ' + (v >= 0 ? 'up' : 'down');
      c.title = T('perubahan harga sepanjang jendela chart yang terlihat', 'price change across the visible chart window');
    }
    if (s) s.textContent = symOf(state.sym).label;
    if (t) t.textContent = state.tf;
    if (m) {
      var tfx = tfOf(state.tf);
      var head = bars.length
        ? T(bars.length + ' candle tertutup + 1 live · ' + tfx.base + (tfx.x > 1 ? ' ×' + tfx.x : ''),
          bars.length + ' closed candles + 1 live · ' + tfx.base + (tfx.x > 1 ? ' ×' + tfx.x : ''))
        : T('menunggu feed…', 'waiting for feed…');
      m.textContent = head + (liveOk ? T(' · harga tick', ' · tick price') : T(' · feed lambat', ' · feed slow'));
    }
    var live = $('mkLive');
    if (live) {
      var stale = !!state.err || !liveOk;
      live.classList.toggle('stale', stale);
      live.textContent = stale ? T('TERTUNDA', 'DELAYED') : 'LIVE';
    }
    var sub = $('chartViewSub');
    if (sub) sub.textContent = symOf(state.sym).label + ' · ' + state.tf + T(' · harga live', ' · live price');
  }

  /* ---------- kendali ---------- */
  function setSym(id) {
    if (state.sym === id) return;
    state.sym = id; state.offset = 0; state.priceZoom = 1; state.trends = []; state.trendProg = 1; state.tick = { mid: null, bid: null, ask: null, at: 0 };
    paintChips(); cache = {};
    load(true);
  }
  function setTf(id) {
    if (state.tf === id) return;
    state.tf = id;
    state.offset = 0; state.priceZoom = 1; state.trends = []; state.trendProg = 1;
    state.zoom = (id === 'M1' || id === 'M3') ? 90 : 70;
    paintChips();
    load(true);
  }
  function paintChips() {
    document.querySelectorAll('#mkSyms [data-sym]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-sym') === state.sym);
    });
    document.querySelectorAll('#mkTfs [data-mtf]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-mtf') === state.tf);
    });
  }
  function zoomTime(f) {
    state.zoom = Math.max(16, Math.min(400, Math.round(state.zoom * f)));
    clampOffset();
    draw();
  }
  function zoomPrice(f) {
    state.priceZoom = Math.max(0.3, Math.min(6, state.priceZoom * f));
    draw();
  }
  function clampOffset() {
    state.offset = Math.max(0, Math.min(Math.max(0, state.bars.length - 8), state.offset));
  }
  function resetView() {
    state.offset = 0; state.zoom = 70; state.priceZoom = 1;
    load(true);
  }

  /* geser bebas + zoom waktu (pinch/roda) + seret sumbu harga */
  function bindChart() {
    var cv = $('mktChart'), wrap = $('mkWrap');
    if (!cv) return;
    cv.style.touchAction = 'none';
    var pts = {}, np = 0, mode = null, startX = 0, startY = 0, startOffset = 0, startDist = 0, startZoom = 70, startPz = 1, startZoomTime = 70;

    var dist = function () {
      var ids = Object.keys(pts);
      if (ids.length < 2) return 0;
      var a = pts[ids[0]], b = pts[ids[1]];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    var down = function (e) {
      try { if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId); } catch (err) { }   // sentuhan sintetis bisa menolak capture
      pts[e.pointerId] = { x: e.clientX, y: e.clientY }; np = Object.keys(pts).length;
      var rect = cv.getBoundingClientRect();
      if (np >= 2) {
        mode = 'pinch'; startDist = dist() || 1; startZoom = state.zoom; startPz = state.priceZoom;
      } else {
        var onAxis = (e.clientX - rect.left) > (rect.width - PAD_R);
        mode = onAxis ? 'price' : 'pan';
        startX = e.clientX; startY = e.clientY; startOffset = state.offset; startPz = state.priceZoom;
        cv.classList.add('chart-dragging');
      }
    };
    var move = function (e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (mode === 'pinch' && np >= 2) {
        var d = dist();
        if (startDist > 2 && d > 2) {
          var f = d / startDist;
          state.zoom = Math.max(16, Math.min(400, Math.round(startZoom * f)));
          clampOffset(); draw();
        }
        e.preventDefault && e.preventDefault();
        return;
      }
      var rect = cv.getBoundingClientRect();
      if (mode === 'pan') {
        var plotW = Math.max(40, rect.width - PAD_R - 6);
        var perBar = plotW / Math.max(10, Math.min(state.zoom, state.bars.length || 10));
        // dihitung dari TITIK AWAL seret, bukan per gerakan kecil — supaya geserannya terasa penuh
        state.offset = startOffset + Math.round((e.clientX - startX) / Math.max(1, perBar));
        clampOffset();
        draw();
        e.preventDefault && e.preventDefault();
      } else if (mode === 'price') {
        // tarik ke atas = regangkan skala harga, ke bawah = rapatkan
        var f2 = 1 + (-(e.clientY - startY) / 200);
        state.priceZoom = Math.max(0.3, Math.min(6, startPz * f2));
        draw();
        e.preventDefault && e.preventDefault();
      }
    };
    var up = function (e) {
      delete pts[e.pointerId]; np = Object.keys(pts).length;
      if (np < 2 && mode === 'pinch') mode = np === 1 ? 'pan' : null;
      if (!np) { mode = null; cv.classList.remove('chart-dragging'); }
    };
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move, { passive: false });
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', function (e) {
      e.preventDefault();
      if (e.shiftKey || e.altKey) zoomPrice(e.deltaY < 0 ? 1.08 : 0.93);
      else zoomTime(e.deltaY < 0 ? 0.9 : 1.1);
    }, { passive: false });
    cv.addEventListener('dblclick', resetView);

    var zin = $('mkZoomIn'), zout = $('mkZoomOut'), pup = $('mkPriceUp'), pdn = $('mkPriceDown'), live = $('mkReset');
    if (zin) zin.addEventListener('click', function () { zoomTime(0.75); });
    if (zout) zout.addEventListener('click', function () { zoomTime(1.33); });
    if (pup) pup.addEventListener('click', function () { zoomPrice(1.2); });
    if (pdn) pdn.addEventListener('click', function () { zoomPrice(0.83); });
    if (live) live.addEventListener('click', resetView);

    var brain = $('mkBrain');
    if (brain) {
      var bsp = brain.querySelector('span');
      if (bsp) bsp.textContent = T('PINDAI', 'SCAN');
      brain.addEventListener('click', function () { startScan(); });
    }
  }

  /* tombol otak → pindai chart ini (radar & bunyi jalan di chart ini) */
  function startScan() {
    var sc = window.PPKScanner;
    var symInput = $('scanSymbol');
    if (symInput) symInput.value = state.sym;
    if (!sc || !sc.scan) return;
    if (sc.allowed && !sc.allowed()) {
      var out = $('scanOut');
      if (out) {
        out.classList.remove('hidden');
        out.innerHTML = '<div class="card sc-tools"><div class="tool-title">' + T('PINDAI CHART · KHUSUS VVIP', 'CHART SCAN · VVIP ONLY') + '</div>' +
          '<p class="tool-copy">' + T('Tombol otak memindai chart ini dengan mesin scanner (6 timeframe, zona, SL, TP 1:5). Fitur ini khusus member VVIP yang aktif.', 'The brain button scans this chart with the scanner engine (6 timeframes, zones, SL, TP 1:5). VVIP only.') + '</p></div>';
      }
      return;
    }
    sc.scan(state.sym);
  }

  function mount() {
    if (state.mounted) return;
    var card = $('mkCard');
    if (!card) return;
    state.mounted = true;
    var symRow = $('mkSyms'), tfRow = $('mkTfs');
    if (symRow) {
      symRow.innerHTML = SYMS.map(function (s) {
        return '<button type="button" class="mk-sym" data-sym="' + s.id + '">' + s.label + '<i>' + s.tag + '</i></button>';
      }).join('');
      symRow.querySelectorAll('[data-sym]').forEach(function (b) {
        b.addEventListener('click', function () { setSym(b.getAttribute('data-sym')); });
      });
    }
    if (tfRow) {
      tfRow.innerHTML = TFS.map(function (t) {
        return '<button type="button" class="mk-tf" data-mtf="' + t.id + '">' + t.id + '</button>';
      }).join('');
      tfRow.querySelectorAll('[data-mtf]').forEach(function (b) {
        b.addEventListener('click', function () { setTf(b.getAttribute('data-mtf')); });
      });
    }
    bindChart();
    startTick();
    paintChips();
    draw();
    load(false);
    clearInterval(state.timer);
    state.timer = setInterval(function () {
      if (document.hidden) return;
      if (!$('viewChart') || $('viewChart').classList.contains('hidden')) return;
      load(true);
    }, 6000);
    window.addEventListener('resize', function () { if ($('mkCard')) draw(); });
  }

  window.PPKMarket = {
    mount: mount,
    refresh: function () { return load(true); },
    setSymbol: setSym,
    setTf: setTf,
    zoomTime: function (f) { zoomTime(f); },
    zoomPrice: function (f) { zoomPrice(f); },
    scanHere: function () { startScan(); },
    candleScanStart: function (ms) {
      if (!state.scan) state.scan = { on: false, prog: 0, dir: 1, raf: 0 };
      var sc = state.scan;
      sc.on = true; sc.prog = 0; sc.dir = 1;
      var dur = Math.max(1200, Number(ms) || 9000);
      var t0 = performance.now();
      if (sc.raf) cancelAnimationFrame(sc.raf);
      (function step(now) {
        if (!sc.on) return;
        var k = Math.min(1, (now - t0) / dur);
        sc.prog = k < 0.5 ? k * 2 : (1 - k) * 2;   // bolak-balik: kiri → kanan → kiri
        draw();
        if (k < 1) sc.raf = requestAnimationFrame(step); else { sc.on = false; sc.raf = 0; draw(); }
      })(t0);
      return true;
    },
    candleScanStop: function () {
      if (!state.scan) return false;
      state.scan.on = false;
      if (state.scan.raf) { cancelAnimationFrame(state.scan.raf); state.scan.raf = 0; }
      draw();
      return true;
    },
    tick: function () {
      var a = tickAge();
      return { sym: state.sym, mid: state.tick && state.tick.mid, bid: state.tick && state.tick.bid,
        ask: state.tick && state.tick.ask, ageSec: a, fresh: a != null && a <= 120 };
    },
    refreshTick: pollTick,
    live: function () {
      var tk = state.tick || {}, a = tickAge();
      var fresh = isFinite(tk.mid) && a != null && a <= 120;
      return { price: fresh ? tk.mid : (state.bars.length ? state.bars[state.bars.length - 1].close : null),
        source: fresh ? 'tick' : 'candle', ageSec: a, bars: state.bars.length, series: series().length,
        lastBarTime: state.bars.length ? state.bars[state.bars.length - 1].time : null, drawn: state.drawn || null };
    },
    setTrendlines: function (list) {
      state.trends = Array.isArray(list) ? list.slice(0, 4) : [];
      state.trendProg = 0;
      var t0 = Date.now(), dur = 900;
      (function step() {
        var k = Math.min(1, (Date.now() - t0) / dur);
        state.trendProg = k;
        draw();
        if (k < 1) requestAnimationFrame(step);
      })();
      return state.trends.length;
    },
    clearTrendlines: function () { state.trends = []; state.trendProg = 1; draw(); },
    setZone: function (z) {
      state.zone = (z && isFinite(z.low) && isFinite(z.high) && z.high > z.low)
        ? { low: +z.low, high: +z.high, sl: isFinite(z.sl) ? +z.sl : null, state: z.state || 'VALID' }
        : null;
      draw();
      return !!state.zone;
    },
    clearZone: function () { state.zone = null; draw(); },
    state: function () {
      return {
        sym: state.sym, tf: state.tf, bars: state.bars.length,
        offset: state.offset, zoom: state.zoom, priceZoom: +state.priceZoom.toFixed(2), trends: (state.trends || []).length,
        zone: state.zone ? { low: +state.zone.low.toFixed(4), high: +state.zone.high.toFixed(4), sl: state.zone.sl, state: state.zone.state } : null,
        trendLines: (state.trends || []).map(function (L) { return { kind: L.kind, t1: L.t1, p1: L.p1, t2: L.t2, p2: L.p2, tf: L.tf, approx: !!L.approx }; }), scanning: !!(state.scan && state.scan.on), scanProg: +(state.scan ? state.scan.prog : 0).toFixed(2), err: state.err
      };
    },
    bars: function () { return state.bars; },
    TIMEFRAMES: TFS.map(function (t) { return t.id; }),
    SYMBOLS: SYMS.map(function (s) { return s.id; })
  };
})();
