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
  /* v151: token bisa kedaluwarsa saat aplikasi lama terbuka. Dulu chart langsung
     menampilkan "Sign in to see the live chart" dan berhenti di situ. Sekarang:
     satu kali perbarui sesi → ulangi permintaan → kalau tetap gagal, coba lagi berkala. */
  function refreshSession() {
    try {
      var c = window.memberApp && window.memberApp.client;
      if (!c || !c.auth || !c.auth.refreshSession) return Promise.resolve(false);
      return c.auth.refreshSession().then(function (r) {
        return !!(r && r.data && r.data.session && r.data.session.access_token);
      })['catch'](function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  var $ = function (id) { return document.getElementById(id); };
  function isEN() { try { return localStorage.getItem('ppk-locale') === 'en'; } catch (e) { return false; } }
  function T(id, en) { return isEN() ? en : id; }

  /* ---------- v135: INDIKATOR ----------
     Pilihan indikator disimpan di perangkat (localStorage) supaya tidak hilang saat app ditutup.
     Semua perhitungan memakai deret yang sama dengan yang digambar (termasuk candle live),
     jadi angka legenda = angka di layar. */
  var IND_KEY = 'ppk.chart.ind.v1';
  var IND_DEFS = [
    { k: 'ema', label: 'EMA 20/50' },
    { k: 'bb', label: 'BB 20·2' },
    { k: 'rsi', label: 'RSI 14' },
    { k: 'macd', label: 'MACD' }
  ];
  function loadInd() {
    var out = { ema: false, bb: false, rsi: false, macd: false };
    try {
      var raw = localStorage.getItem(IND_KEY);
      if (raw) { var o = JSON.parse(raw) || {}; IND_DEFS.forEach(function (d) { out[d.k] = !!o[d.k]; }); }
    } catch (e) { }
    return out;
  }
  var state = {
    sym: 'XAUUSD', tf: 'M5', bars: [], offset: 0, zoom: 70, priceZoom: 1, priceShift: 0, cross: null, trends: [], trendProg: 1, zone: null, scan: { on: false, prog: 0, dir: 1, raf: 0 }, tick: { mid: null, bid: null, ask: null, at: 0, age: null },
    busy: false, timer: null, mounted: false, err: '', ind: loadInd(),
    type: (function () { try { var v = localStorage.getItem('ppk.chart.type.v1'); return v === 'bar' || v === 'line' || v === 'area' ? v : 'candle'; } catch (e) { return 'candle'; } })(),
    meta: null, tickOff: false, symList: null, symCat: 'all', symQ: '', favs: (function () { try { return JSON.parse(localStorage.getItem('ppk.chart.favs.v1') || '[]') || []; } catch (e) { return []; } })()
  };
  /* feed tick hanya untuk 6 instrumen utama; instrumen lain memakai candle tertutup
     (jujur di kepala chart, bukan menampilkan tick palsu). */
  var TICK_SYMS = { XAUUSD: 1, BTCUSD: 1, USDJPY: 1, EURUSD: 1, US500: 1, USTEC: 1, US30: 1 };
  var reqSeq = 0;
  var cache = {};

  function tfOf(id) { for (var i = 0; i < TFS.length; i++) if (TFS[i].id === id) return TFS[i]; return TFS[2]; }
  function symOf(id) {
    for (var i = 0; i < SYMS.length; i++) if (SYMS[i].id === id) return SYMS[i];
    var m = state.meta || {};
    return { id: id, label: id, tag: (m.type || '').toUpperCase() };
  }

  /* ---------- data ---------- */
  function fetchBase(feed, iv, limit, tried) {
    var url = fnUrl();
    if (!url) return Promise.reject(new Error('NO_CONFIG'));
    return authHeaders().then(function (h) {
      return fetch(url + '?symbol=' + encodeURIComponent(feed) + '&interval=' + encodeURIComponent(iv) + '&limit=' + limit, { headers: h, cache: 'no-store' });
    }).then(function (r) {
      // v144: chart bukan barang VVIP — bedakan "belum masuk", "akun dinonaktifkan", dan galat lain
      if (r.status === 401) {
        if (tried) throw new Error('NO_SESSION');
        return refreshSession().then(function (ok) {
          if (!ok) throw new Error('NO_SESSION');
          return fetchBase(feed, iv, limit, true);      // v151: ulangi setelah token baru
        });
      }
      if (r.status === 403) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          throw new Error(j && j.code ? j.code : 'DENIED');
        });
      }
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

  /* v176: simpan candle terakhir per simbol+TF di perangkat.
     Tujuan: chart TIDAK kosong menunggu jaringan — candle tersimpan digambar dulu,
     lalu diam-diam diperbarui dari feed. Angka lama ditandai "tersimpan". */
  var LSK = 'ppk.bars176.';
  function cachedBars(sym, tf) {
    try {
      var raw = localStorage.getItem(LSK + sym + '.' + tf);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || !o.bars || !o.bars.length || !o.at) return null;
      if (Date.now() - o.at > 1000 * 60 * 60 * 72) return null;   // lebih tua dari 3 hari = buang
      return o;
    } catch (e) { return null; }
  }
  function saveBars(sym, tf, bars) {
    try { localStorage.setItem(LSK + sym + '.' + tf, JSON.stringify({ at: Date.now(), bars: bars.slice(-400) })); } catch (e) {}
  }

  function load(force) {
    var tf = tfOf(state.tf), sym = symOf(state.sym);
    var key = state.sym + '|' + state.tf;
    var hit = cache[key];
    if (hit && !force && Date.now() - hit.at < 4000) { state.bars = hit.bars; state.barsKey = key; draw(); return Promise.resolve(); }
    /* v176: kalau layar masih milik simbol/TF lain (atau kosong), gambar candle tersimpan dulu */
    if (state.barsKey !== key) {
      var saved = cachedBars(state.sym, state.tf);
      if (saved) {
        state.bars = saved.bars; state.barsKey = key;
        draw();
        setState(T('candle tersimpan (' + agoText(saved.at) + ') — memperbarui…',
          'saved candles (' + agoText(saved.at) + ') — updating…'));
      }
    }
    state.busy = true;
    var mySeq = ++reqSeq;
    var need = tf.x > 1 ? Math.min(1500, 300 * tf.x) : 300;
    if (!state.bars.length) setState(T('memuat candle…', 'loading candles…'));
    /* v176: kalau feed tidak menjawab >7 detik, beri tahu jujur (jangan diam saja) */
    var slowTimer = setTimeout(function () {
      if (mySeq !== reqSeq || !state.busy) return;
      setState(T('feed lambat — masih mencoba… (bisa tekan Muat ulang)', 'feed is slow — still trying… (you can press Reload)'));
    }, 7000);
    return fetchBase(sym.id, tf.base, need).then(function (base) {
      clearTimeout(slowTimer);
      if (mySeq !== reqSeq) return;                      // sudah ganti simbol/TF — buang jawaban basi
      var bars = aggregate(base, tf.x);
      var closed = bars.filter(function (b) { return !b.isOpen; });
      bars = closed.length >= 20 ? closed : bars.slice(0, -1);
      if (!bars.length) throw new Error('NO_DATA');
      state.bars = bars;
      state.barsKey = key;                    // v151: penanda candle ini milik simbol/TF apa
      state.err = '';
      cache[key] = { at: Date.now(), bars: bars };
      saveBars(state.sym, state.tf, bars);          // v176: untuk pembukaan berikutnya
      state.busy = false;
      setState('');
      draw();
    }).catch(function (err) {
      clearTimeout(slowTimer);
      if (mySeq !== reqSeq) return;
      state.busy = false;
      var msg = String(err && err.message || '');
      state.err = msg;
      // v151: jangan kosongkan chart kalau candle yang sudah ada memang milik simbol/TF ini
      if (state.barsKey !== key) state.bars = [];
      draw();
      if (msg === 'NO_SESSION') retryWhenSignedIn();
      var keepBars = !!(state.bars.length && state.barsKey === key);
      setState(keepBars && msg !== 'NO_SESSION' && msg !== 'NOT_ACTIVE' && msg !== 'NO_PROFILE'
        ? T('Feed lambat — data terakhir tetap ditahan di layar.', 'Feed is slow — keeping the last data on screen.')
        : msg === 'NO_DATA' ? T('Feed tidak punya ' + state.tf + ' untuk ' + sym.label + ' — pilih timeframe lain (M5 ke atas biasanya ada).',
        'The feed has no ' + state.tf + ' for ' + sym.label + ' — pick another timeframe (M5 and up usually exist).')
        : msg === 'NO_SESSION' ? T('Sesi habis — memperbarui otomatis… (kalau tetap begini, masuk ulang)', 'Session expired — refreshing automatically… (if it stays like this, sign in again)')
          : msg === 'NOT_ACTIVE' ? T('Akun ini dinonaktifkan admin — hubungi admin untuk mengaktifkan.', 'This account is disabled by the admin — contact the admin.')
            : msg === 'NO_PROFILE' ? T('Profil member belum ada — daftar ulang lewat tab Daftar.', 'No member profile yet — register again from the Sign-up tab.')
              : T('Feed sedang tidak menjawab. Coba lagi.', 'Feed is not answering. Try again.'), true);
    });
  }

  function agoText(at) {
    var d = Math.max(0, Math.round((Date.now() - at) / 60000));
    if (d < 1) return T('baru saja', 'just now');
    if (d < 60) return d + T(' menit lalu', ' min ago');
    var h = Math.round(d / 60);
    return h + T(' jam lalu', ' h ago');
  }
  function setState(msg, bad) {
    var el = $('mkState');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('bad', !!bad);
    el.onclick = null;
    el.style.cursor = '';
    el.style.textDecoration = '';
  }
  /* v151: jalan keluar terakhir — sesi benar-benar tidak bisa diperbarui */
  function offerRelogin() {
    var el = $('mkState');
    if (!el) return;
    el.textContent = T('Sesi habis — ketuk di sini untuk masuk ulang', 'Session expired — tap here to sign in again');
    el.classList.add('bad');
    el.style.cursor = 'pointer';
    el.style.textDecoration = 'underline';
    el.onclick = function () {
      try {
        var c = window.memberApp && window.memberApp.client;
        if (c && c.auth && c.auth.signOut) c.auth.signOut();
      } catch (e) { }
      try { localStorage.removeItem('ppk.session.hint'); } catch (e) { }
      setTimeout(function () { location.reload(); }, 250);
    };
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
    // v148: geser naik/turun bebas (gaya MT5). 1 = satu tinggi layar penuh.
    mid += (state.priceShift || 0) * half * 2.12;
    return { hi: mid + half * 1.06, lo: mid - half * 1.06, mid: mid };
  }

  /* ---------- v135: hitung indikator (EMA, Bollinger, RSI Wilder, MACD) ---------- */
  function closes(bars) { return bars.map(function (b) { return b.close; }); }
  function emaVec(vals, n) {
    var out = [], k = 2 / (n + 1), prev = null, sum = 0;
    for (var i = 0; i < vals.length; i++) {
      if (prev === null) {
        sum += vals[i];
        if (i === n - 1) { prev = sum / n; out[i] = prev; } else out[i] = null;
      } else { prev = vals[i] * k + prev * (1 - k); out[i] = prev; }
    }
    return out;
  }
  function bollVec(vals, n, mult) {
    var up = [], mid = [], lo = [], from = -1;
    for (var i = n - 1; i < vals.length; i++) {
      var sum = 0, j;
      for (j = i - n + 1; j <= i; j++) sum += vals[j];
      var m = sum / n, v = 0;
      for (j = i - n + 1; j <= i; j++) v += (vals[j] - m) * (vals[j] - m);
      var sd = Math.sqrt(v / n);
      up[i] = m + mult * sd; mid[i] = m; lo[i] = m - mult * sd;
      if (from < 0) from = i;
    }
    return { up: up, mid: mid, lo: lo, from: from };
  }
  function rsiVec(vals, n) {
    var out = [], gain = 0, loss = 0, i;
    for (i = 0; i < vals.length; i++) out[i] = null;
    if (vals.length <= n) return out;
    for (i = 1; i <= n; i++) {
      var d = vals[i] - vals[i - 1];
      if (d >= 0) gain += d; else loss -= d;
    }
    gain /= n; loss /= n;
    out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    for (i = n + 1; i < vals.length; i++) {
      var dd = vals[i] - vals[i - 1];
      gain = (gain * (n - 1) + (dd > 0 ? dd : 0)) / n;
      loss = (loss * (n - 1) + (dd < 0 ? -dd : 0)) / n;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
    return out;
  }
  function macdVec(vals) {
    var e12 = emaVec(vals, 12), e26 = emaVec(vals, 26), dif = [], i;
    for (i = 0; i < vals.length; i++) dif[i] = (e12[i] == null || e26[i] == null) ? null : e12[i] - e26[i];
    var valid = dif.filter(function (x) { return x != null; });
    var deaValid = emaVec(valid, 9), dea = [], p = 0;
    for (i = 0; i < dif.length; i++) dea[i] = dif[i] == null ? null : (deaValid[p++] == null ? null : deaValid[p - 1]);
    var hist = [];
    for (i = 0; i < dif.length; i++) hist[i] = (dif[i] == null || dea[i] == null) ? null : dif[i] - dea[i];
    return { dif: dif, dea: dea, hist: hist };
  }
  function indSeries(bars) {
    if (!bars || !bars.length) return null;
    var c = closes(bars);
    return {
      c: c,
      e20: emaVec(c, 20), e50: emaVec(c, 50),
      bb: bollVec(c, 20, 2),
      rsi: rsiVec(c, 14),
      macd: macdVec(c)
    };
  }
  function indLast(IND) {
    if (!IND || !IND.c.length) return null;
    var i = IND.c.length - 1, r2 = function (v) { return v == null || !isFinite(v) ? null : Math.round(v * 10000) / 10000; };
    return {
      ema20: r2(IND.e20[i]), ema50: r2(IND.e50[i]),
      bbUp: r2(IND.bb.up[i]), bbMid: r2(IND.bb.mid[i]), bbLo: r2(IND.bb.lo[i]),
      rsi: r2(IND.rsi[i]), dif: r2(IND.macd.dif[i]), dea: r2(IND.macd.dea[i]), hist: r2(IND.macd.hist[i])
    };
  }

  /* ---------- gambar ---------- */
  /* ============================================================
     v175 — MESIN PINDAI SATU GARIS (pengganti scanner lama)
     - alur: garis dari dua swing terakhir (pivot high/low)
     - BOS  : harga tutup menembus swing sebelumnya
     - Sweep: sumbu melewati swing lalu tutup balik ke dalam
     - rencana: entry = harga terakhir, SL di luar swing (maks 100 pip),
                target berjalan (trailing) mengikuti harga terbaik
     Semua dihitung dari candle yang benar-benar ada. Tidak ada angka karangan.
     ============================================================ */
  function pipSizeV175() {
    var s2 = state.sym;
    if (s2 === 'XAUUSD') return 0.1;
    if (s2 === 'USDJPY') return 0.01;
    if (s2 === 'BTCUSD') return 1;
    if (s2 === 'USTEC' || s2 === 'US500') return 1;
    return 0.0001;
  }
  function atrV175(bars, n) {
    if (!bars || bars.length < 3) return 0;
    var k = Math.min(n || 14, bars.length - 1), sum = 0;
    for (var i = bars.length - k; i < bars.length; i++) {
      var b = bars[i], p = bars[i - 1];
      var tr = Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close));
      sum += tr;
    }
    return sum / k;
  }
  function scanV175(bars) {
    if (!bars || bars.length < 30) return null;
    var n = bars.length, L = 2, R = 2, hs = [], ls = [];
    for (var i = L; i < n - R; i++) {
      var b = bars[i], ih = true, il = true;
      for (var j = i - L; j <= i + R; j++) {
        if (j === i || j < 0 || j >= n) continue;
        if (bars[j].high >= b.high) ih = false;
        if (bars[j].low <= b.low) il = false;
      }
      if (ih) hs.push({ i: i, p: b.high, t: b.time });
      if (il) ls.push({ i: i, p: b.low, t: b.time });
    }
    if (!hs.length || !ls.length) return null;
    var last = bars[n - 1], hiRef = null, loRef = null, k;
    for (k = hs.length - 1; k >= 0; k--) { if (hs[k].i < n - 3) { hiRef = hs[k]; break; } }
    for (k = ls.length - 1; k >= 0; k--) { if (ls[k].i < n - 3) { loRef = ls[k]; break; } }

    /* BOS: pernah menembus swing dalam 12 candle terakhir */
    var side = null, bos = null, i2, c;
    for (i2 = n - 1; i2 >= Math.max(1, n - 12) && !bos; i2--) {
      c = bars[i2];
      if (hiRef && c.close > hiRef.p) { side = 'BUY'; bos = { i: i2, p: hiRef.p, t: c.time, kind: 'BOS' }; }
      else if (loRef && c.close < loRef.p) { side = 'SELL'; bos = { i: i2, p: loRef.p, t: c.time, kind: 'BOS' }; }
    }
    /* SWEEP: sumbu menembus swing, tutup balik */
    var sweep = null, i3;
    for (i3 = n - 1; i3 >= Math.max(1, n - 10) && !sweep; i3--) {
      c = bars[i3];
      if (hiRef && c.high > hiRef.p && c.close < hiRef.p) sweep = { i: i3, p: hiRef.p, t: c.time, kind: 'Sweep' };
      else if (loRef && c.low < loRef.p && c.close > loRef.p) sweep = { i: i3, p: loRef.p, t: c.time, kind: 'Sweep' };
    }
    /* kalau belum ada BOS, pakai arah struktur: posisi harga terhadap dua swing */
    var bias = side;
    if (!bias) {
      var mid = (hiRef.p + loRef.p) / 2;
      bias = last.close >= mid ? 'BUY' : 'SELL';
    }
    /* ALUR: dua swing sejenis terakhir */
    var alur = null;
    if (bias === 'SELL' && hs.length >= 2) {
      var a1 = hs[hs.length - 2], b1 = hs[hs.length - 1];
      alur = { t1: a1.t, p1: a1.p, t2: b1.t, p2: b1.p, up: false };
    } else if (ls.length >= 2) {
      var a2 = ls[ls.length - 2], b2 = ls[ls.length - 1];
      alur = { t1: a2.t, p1: a2.p, t2: b2.t, p2: b2.p, up: true };
    }
    if (alur && alur.t2 === alur.t1) alur = null;

    /* RENCANA: SL di luar swing, maksimal 100 pip */
    var pip = pipSizeV175(), atr = atrV175(bars, 14), plan = null;
    if (atr > 0) {
      if (bias === 'BUY') {
        var swingLo = loRef ? loRef.p : last.close - atr * 1.5;
        var slAtr = last.close - Math.max(atr * 1.2, 2 * pip);
        var sl = Math.min(swingLo, slAtr);
        if ((last.close - sl) / pip > 100) sl = slAtr;              /* swing terlalu jauh → pakai ATR */
        if ((last.close - sl) / pip > 100) sl = last.close - 100 * pip;
        var risk = last.close - sl;
        if (risk > 0) plan = { side: 'BUY', entry: last.close, sl: sl, tp1: last.close + 5 * risk, risk: risk };
      } else {
        var swingHi = hiRef ? hiRef.p : last.close + atr * 1.5;
        var slAtr2 = last.close + Math.max(atr * 1.2, 2 * pip);
        var sl2 = Math.max(swingHi, slAtr2);
        if ((sl2 - last.close) / pip > 100) sl2 = slAtr2;
        if ((sl2 - last.close) / pip > 100) sl2 = last.close + 100 * pip;
        var risk2 = sl2 - last.close;
        if (risk2 > 0) plan = { side: 'SELL', entry: last.close, sl: sl2, tp1: last.close - 5 * risk2, risk: risk2 };
      }
    }
    /* TRAILING: target berjalan mengikuti harga terbaik sejak rencana lahir */
    if (plan) {
      var key = plan.side + '|' + plan.entry.toFixed(5) + '|' + plan.sl.toFixed(5);
      var tr = state.trail175;
      if (!tr || tr.key !== key || tr.sym !== state.sym) {
        tr = { key: key, sym: state.sym, best: plan.entry, side: plan.side };
        state.trail175 = tr;
      }
      if (plan.side === 'BUY' && last.close > tr.best) tr.best = last.close;
      if (plan.side === 'SELL' && last.close < tr.best) tr.best = last.close;
      plan.best = tr.best;
      plan.pips = Math.round(plan.risk / pip);
      plan.runPips = Math.round((plan.side === 'BUY' ? tr.best - plan.entry : plan.entry - tr.best) / pip);
    } else {
      state.trail175 = null;
    }
    return { bias: bias, alur: alur, bos: bos, sweep: sweep, plan: plan, atr: atr, pip: pip, lastI: n - 1,
      ready: Math.max(0, Math.min(100, Math.round(n / 120 * 100))) };
  }

  /* gambar kotak + garis alur + label BOS/Sweep */
  function drawScanV175(g, geo, sc) {
    if (!sc) return;
    var left = geo.left, right = geo.right, top = geo.top, bottom = geo.bottom, step = geo.step;
    var X = function (i) { return left + step * (i + 0.5); };
    var y = geo.y, pb = geo.pb, digits = geo.digits;

    /* --- kotak target (biru) lalu kotak SL (merah) --- */
    if (sc.plan) {
      var p = sc.plan;
      var entryY = y(p.entry), slY = y(p.sl), bestY = y(p.best == null ? p.entry : p.best);
      var xL = X(Math.max(0, sc.lastI - 34)), xR = right - 2;
      g.save();
      /* SL: merah, dari entry ke SL */
      g.fillStyle = 'rgba(255,95,95,.16)';
      g.fillRect(xL, Math.min(entryY, slY), xR - xL, Math.abs(slY - entryY));
      g.strokeStyle = 'rgba(255,95,95,.65)'; g.lineWidth = 1;
      g.strokeRect(xL + .5, Math.min(entryY, slY) + .5, xR - xL, Math.max(1, Math.abs(slY - entryY)));
      /* TARGET: biru, dari entry ke harga terbaik (berjalan) */
      g.fillStyle = 'rgba(96,165,250,.16)';
      g.fillRect(xL, Math.min(entryY, bestY), xR - xL, Math.max(4, Math.abs(bestY - entryY)));
      g.strokeStyle = 'rgba(96,165,250,.7)';
      g.strokeRect(xL + .5, Math.min(entryY, bestY) + .5, xR - xL, Math.max(4, Math.abs(bestY - entryY)));
      /* TP1 (acuan 1:5) putus-putus */
      var tpY = y(p.tp1);
      if (tpY > top - 2 && tpY < bottom + 2) {
        g.strokeStyle = 'rgba(96,165,250,.55)'; g.setLineDash([4, 3]);
        g.beginPath(); g.moveTo(xL, tpY); g.lineTo(right, tpY); g.stroke(); g.setLineDash([]);
        g.font = '800 7.5px ui-monospace,monospace'; g.textAlign = 'right';
        g.fillStyle = 'rgba(96,165,250,.9)';
        g.fillText('TP1 ' + (p.side === 'BUY' ? '+' : '-') + (p.pips * 5) + 'p', right - 3, tpY - 3);
        g.textAlign = 'left';
      }
      /* garis entry */
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.setLineDash([2, 3]);
      g.beginPath(); g.moveTo(xL, entryY); g.lineTo(right, entryY); g.stroke(); g.setLineDash([]);
      /* label */
      g.font = '800 8px ui-monospace,monospace'; g.textAlign = 'left';
      var lSl = 'SL ' + p.pips + 'p';
      var xl2 = left + 4;            /* label di tepi kiri: tidak pernah menimpa harga di kanan */
      g.fillStyle = 'rgba(255,95,95,.95)';
      if (g.roundRect) { g.beginPath(); g.roundRect(xl2, Math.min(entryY, slY) + 3, g.measureText(lSl).width + 8, 11, 3); g.fill(); }
      else g.fillRect(xl2, Math.min(entryY, slY) + 3, g.measureText(lSl).width + 8, 11);
      g.fillStyle = '#0B0E13'; g.fillText(lSl, xl2 + 4, Math.min(entryY, slY) + 11.5);
      var lTg = 'TARGET ' + (p.runPips >= 0 ? '+' : '') + p.runPips + 'p';
      var ty2 = Math.max(top + 4, Math.min(bottom - 14, Math.min(entryY, bestY) - 13));
      g.fillStyle = 'rgba(96,165,250,.95)';
      if (g.roundRect) { g.beginPath(); g.roundRect(xl2, ty2, g.measureText(lTg).width + 8, 11, 3); g.fill(); }
      else g.fillRect(xl2, ty2, g.measureText(lTg).width + 8, 11);
      g.fillStyle = '#0B0E13'; g.fillText(lTg, xl2 + 4, ty2 + 8.5);
      g.restore();
    }

    /* --- garis alur (teal) --- */
    if (sc.alur) {
      var t00 = geo.t00, dt = geo.dt;
      var tx = function (t) { return left + step * ((t - t00) / dt + 0.5); };
      var ax = tx(sc.alur.t1), bx = tx(sc.alur.t2);
      var ay = y(sc.alur.p1), by = y(sc.alur.p2);
      if (bx > ax) {
        var kk = (by - ay) / (bx - ax);
        var ex = right - 2, ey = by + kk * (ex - bx);
        g.save();
        g.strokeStyle = sc.alur.up ? 'rgba(45,212,160,.95)' : 'rgba(255,95,95,.9)';
        g.lineWidth = 2; g.lineCap = 'round';
        g.beginPath(); g.moveTo(Math.max(left, ax), ay); g.lineTo(ex, Math.max(top - 20, Math.min(bottom + 20, ey))); g.stroke();
        g.fillStyle = sc.alur.up ? 'rgba(45,212,160,.95)' : 'rgba(255,95,95,.9)';
        g.beginPath(); g.arc(ax, ay, 2.6, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(bx, by, 2.6, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    }

    /* --- label BOS / Sweep --- */
    var tags = [];
    if (sc.bos) tags.push({ t: sc.bos.t, p: sc.bos.p, txt: sc.bos.kind, col: sc.bias === 'BUY' ? '#2ED3A0' : '#FF5F5F' });
    if (sc.sweep) tags.push({ t: sc.sweep.t, p: sc.sweep.p, txt: sc.sweep.kind, col: '#F5C542' });
    tags.forEach(function (tg) {
      var t00b = geo.t00, dtb = geo.dt;
      var tx2 = left + step * ((tg.t - t00b) / dtb + 0.5);
      if (tx2 < left || tx2 > right) return;
      var ty3 = y(tg.p);
      if (ty3 < top || ty3 > bottom) return;
      g.save();
      g.font = '800 8px ui-monospace,monospace'; g.textAlign = 'center';
      var w = g.measureText(tg.txt).width + 10;
      var yy = ty3 - 14;
      if (yy < top + 8) yy = ty3 + 8;
      g.fillStyle = tg.col;
      if (g.roundRect) { g.beginPath(); g.roundRect(tx2 - w / 2, yy - 8.5, w, 11, 3); g.fill(); }
      else g.fillRect(tx2 - w / 2, yy - 8.5, w, 11);
      g.fillStyle = '#0B0E13';
      g.fillText(tg.txt, tx2, yy);
      g.restore();
    });
  }

  /* tulis status ke satu baris di bawah chart */
  function paintScanV175(sc) {
    var line = $('mkScanTxt'), pct = $('mkScanPct'), strip = $('planStrip');
    if (!line) return;
    if (!sc) { line.textContent = T('menunggu candle…', 'waiting for candles…'); if (pct) pct.textContent = '0%'; if (strip) strip.classList.add('hidden'); return; }
    if (pct) pct.textContent = sc.ready + '%';
    var bits = [];
    bits.push(T('ALUR ', 'FLOW ') + (sc.bias === 'BUY' ? T('NAIK', 'UP') : T('TURUN', 'DOWN')));
    if (sc.bos) bits.push('BOS ' + timeLabel(sc.bos.t, state.tf));
    if (sc.sweep) bits.push('Sweep ' + timeLabel(sc.sweep.t, state.tf));
    line.textContent = bits.join(' · ');
    if (strip) {
      if (sc.plan) {
        strip.classList.remove('hidden');
        var sideEl = $('psSide');
        sideEl.textContent = sc.plan.side === 'BUY' ? T('BELI', 'BUY') : T('JUAL', 'SELL');
        sideEl.classList.toggle('sell', sc.plan.side === 'SELL');
        $('psEntry').textContent = fmt(sc.plan.entry, digitsOf());
        $('psSl').textContent = fmt(sc.plan.sl, digitsOf()) + ' (' + sc.plan.pips + 'p)';
        $('psTp').textContent = fmt(sc.plan.tp1, digitsOf());
        var run = $('psRun');
        run.textContent = (sc.plan.runPips >= 0 ? '+' : '') + sc.plan.runPips + ' pip';
        run.classList.toggle('minus', sc.plan.runPips < 0);
      } else strip.classList.add('hidden');
    }
  }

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

    var left = 6, right = W - PAD_R, top = 12, axisY = H - 20;
    /* v135: panel indikator di bawah chart (RSI / MACD). Area harga menyusut, tidak menimpa
       candle atau label harga. Kalau layar terlalu pendek, hanya satu panel yang dipakai. */
    var subs = [];
    if (state.ind.rsi) subs.push({ k: 'rsi', h: 38 });
    if (state.ind.macd) subs.push({ k: 'macd', h: 38 });
    var subGap = 6;
    var subTotal = 0;
    subs.forEach(function (p2) { subTotal += p2.h + subGap; });
    if (subTotal && (axisY - subTotal - top) < 120) { subs = subs.slice(0, 1); subTotal = subs.length ? subs[0].h + subGap : 0; }
    var bottom = axisY - subTotal;

    /* v148: panel sumbu harga kanan ala MT5 (latar terpisah + garis pemisah) */
    g.fillStyle = '#0B0E13';
    g.fillRect(right, 0, W - right, H);
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(right + .5, 0); g.lineTo(right + .5, H); g.stroke();

    var bars = state.bars;
    if (!bars.length) {
      g.fillStyle = 'rgba(139,149,161,.9)';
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
    g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1;
    g.font = '700 8px ui-monospace,monospace'; g.fillStyle = 'rgba(154,163,175,.95)'; g.textAlign = 'left';
    for (var i = 0; i <= 4; i++) {
      var gy = top + (bottom - top) * i / 4;
      g.beginPath(); g.moveTo(left, gy); g.lineTo(right, gy); g.stroke();
      g.fillText(fmt(pb.hi - (pb.hi - pb.lo) * i / 4, digits), right + 5, gy + 3);
    }
    /* v148: grid waktu vertikal (MT5 punya kisi dua arah) */
    var stepG = (right - left) / Math.max(1, view.length);
    g.strokeStyle = 'rgba(255,255,255,.035)';
    [Math.floor(view.length * 0.25), Math.floor(view.length * 0.5), Math.floor(view.length * 0.75)].forEach(function (gi2) {
      if (!view[gi2]) return;
      var gx2 = left + stepG * (gi2 + 0.5);
      g.beginPath(); g.moveTo(gx2, top); g.lineTo(gx2, bottom); g.stroke();
    });

    // candle
    var step = (right - left) / view.length;
    var bw = Math.max(1.2, Math.min(11, step * 0.62));
    if (state.type === 'line' || state.type === 'area') {
      // v136: garis / area — harga penutupan
      var firstX = left + step * 0.5, lastX = left + step * (view.length - 0.5);
      g.save();
      g.beginPath(); g.rect(left, top, right - left, bottom - top); g.clip();
      var grad = null;
      if (state.type === 'area') {
        grad = g.createLinearGradient(0, top, 0, bottom);
        var upTrend = view[view.length - 1].close >= view[0].close;
        grad.addColorStop(0, upTrend ? 'rgba(46,211,160,.26)' : 'rgba(255,95,95,.24)');
        grad.addColorStop(1, 'rgba(15,157,88,0)');
      }
      g.beginPath();
      view.forEach(function (b, i2) { var x = left + step * (i2 + 0.5); if (i2 === 0) g.moveTo(x, y(b.close)); else g.lineTo(x, y(b.close)); });
      if (state.type === 'area') {
        g.lineTo(lastX, bottom); g.lineTo(firstX, bottom); g.closePath();
        g.fillStyle = grad; g.fill();
      }
      g.beginPath();
      view.forEach(function (b, i2) { var x = left + step * (i2 + 0.5); if (i2 === 0) g.moveTo(x, y(b.close)); else g.lineTo(x, y(b.close)); });
      g.strokeStyle = view[view.length - 1].close >= view[0].close ? '#2ED3A0' : '#FF5F5F';
      g.lineWidth = 1.8; g.lineJoin = 'round'; g.stroke();
      // titik harga berjalan
      var liv = view[view.length - 1];
      if (liv.live) {
        g.fillStyle = '#0A0B0D';
        g.beginPath(); g.arc(lastX, y(liv.close), 2.4, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke();
      }
      g.restore();
    } else if (state.type === 'bar') {
      // v136: batang OHLC (open kiri, close kanan)
      view.forEach(function (b, i2) {
        var x = left + step * (i2 + 0.5), w2 = Math.max(1.6, Math.min(6, step * 0.42));
        var up = b.close >= b.open, col = up ? '#2ED3A0' : '#FF5F5F';
        g.save();
        if (b.live) g.globalAlpha = 0.72;
        g.strokeStyle = col; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(x, y(b.high)); g.lineTo(x, y(b.low));
        g.moveTo(x - w2, y(b.open)); g.lineTo(x, y(b.open));
        g.moveTo(x, y(b.close)); g.lineTo(x + w2, y(b.close));
        g.stroke();
        g.restore();
      });
    } else view.forEach(function (b, i2) {
      var x = left + step * (i2 + 0.5);
      var up = b.close >= b.open;
      var col = up ? '#2ED3A0' : '#FF5F5F';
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
        g.strokeStyle = 'rgba(11,14,19,.9)'; g.lineWidth = 1;
        g.beginPath(); g.arc(x, y(b.close), 2.1, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    });

    /* ---------- v135: indikator di atas candle (EMA 20/50 + Bollinger) ---------- */
    var IND = null;
    if (state.ind.ema || state.ind.bb || state.ind.rsi || state.ind.macd) IND = indSeries(src);
    if (IND) {
      var ix = function (gi) { return left + step * (gi - r.start + 0.5); };
      var first = Math.max(r.start, 0);
      g.save();
      g.beginPath(); g.rect(left, top, right - left, bottom - top); g.clip();
      var lineVec = function (vec, color, width, dash, from) {
        g.strokeStyle = color; g.lineWidth = width || 1.4; g.setLineDash(dash || []);
        g.beginPath();
        var started = false;
        for (var i = from != null ? Math.max(first, from) : first; i < r.end; i++) {
          var v = vec[i];
          if (v == null || !isFinite(v)) { started = false; continue; }
          var X = ix(i), Y = y(v);
          if (!started) { g.moveTo(X, Y); started = true; } else g.lineTo(X, Y);
        }
        g.stroke(); g.setLineDash([]);
      };
      if (state.ind.bb && IND.bb && IND.bb.from >= 0) {
        var bf = Math.max(first, IND.bb.from), ok = false, i2;
        g.fillStyle = 'rgba(10,11,13,.05)';
        g.beginPath();
        for (i2 = bf; i2 < r.end; i2++) {
          var u = IND.bb.up[i2]; if (u == null) continue;
          var X2 = ix(i2), Y2 = y(u); if (!ok) { g.moveTo(X2, Y2); ok = true; } else g.lineTo(X2, Y2);
        }
        for (i2 = r.end - 1; i2 >= bf; i2--) {
          var l2 = IND.bb.lo[i2]; if (l2 == null) continue;
          g.lineTo(ix(i2), y(l2));
        }
        g.closePath(); g.fill();
        lineVec(IND.bb.up, 'rgba(99,102,241,.55)', 1, [3, 3], IND.bb.from);
        lineVec(IND.bb.lo, 'rgba(99,102,241,.55)', 1, [3, 3], IND.bb.from);
        lineVec(IND.bb.mid, 'rgba(99,102,241,.32)', 1, [1, 2], IND.bb.from);
      }
      if (state.ind.ema) {
        lineVec(IND.e50, 'rgba(37,99,235,.75)', 1.6, []);
        lineVec(IND.e20, 'rgba(245,158,11,.9)', 1.6, []);
      }
      g.restore();
    }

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
        g.fillStyle = 'rgba(23,28,35,.96)';
        g.strokeStyle = 'rgba(232,163,61,.55)'; g.lineWidth = 1;
        if (g.roundRect) { g.beginPath(); g.roundRect(lx, ly, lw, lh, 5); g.fill(); g.stroke(); }
        else { g.fillRect(lx, ly, lw, lh); g.strokeRect(lx, ly, lw, lh); }
        g.fillStyle = 'rgba(245,197,66,.98)';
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
      /* v136: candle BARU yang menutup setelah pemindaian bisa menyentuh garis sedikit.
         Garis digeser keluar seperlunya (maks 1,2% tinggi jendela) supaya tetap tidak menembus
         candle — tanpa mengubah kemiringannya. Geseran besar = struktur berubah, garis dibiarkan. */
      var padRange = (pb.hi - pb.lo) * 0.012;
      var nudge = function (L) {
        if (!L || !isFinite(L.p1) || !isFinite(L.p2) || !isFinite(L.t1) || !isFinite(L.t2) || L.t2 === L.t1) return L;
        var kk = (L.p2 - L.p1) / (L.t2 - L.t1);
        var sup2 = L.kind === 'support', worst = 0, firstBrk = null;
        for (var c2 = 0; c2 < state.bars.length - 1; c2++) {
          var bb2 = state.bars[c2];
          if (bb2.time < L.t1) continue;
          var lv = L.p1 + kk * (bb2.time - L.t1);
          var gp = sup2 ? bb2.low - lv : lv - bb2.high;
          if (gp < 0) { if (firstBrk == null) firstBrk = bb2.time; if (gp < worst) worst = gp; }
        }
        if (firstBrk == null) return L;
        if (-worst <= padRange) {
          var d2 = worst * 1.12;
          return { kind: L.kind, t1: L.t1, p1: L.p1 + d2, t2: L.t2, p2: L.p2 + d2, tf: L.tf, approx: L.approx, nudged: true };
        }
        /* candle benar-benar menembus garis (bukan sekadar gesekan) → garis berhenti di titik
           tembusnya. Tidak ada candle yang "ditembus" garis, dan member melihat garisnya patah. */
        return { kind: L.kind, t1: L.t1, p1: L.p1, t2: L.t2, p2: L.p2, tf: L.tf, approx: L.approx, cutT: firstBrk };
      };
      state.drawnTrends = state.trends.map(nudge);
      (state.drawnTrends || []).forEach(function (L) {
        if (!L || !isFinite(L.p1) || !isFinite(L.p2) || !isFinite(L.t1) || !isFinite(L.t2) || L.t2 === L.t1) return;
        var k = (L.p2 - L.p1) / (L.t2 - L.t1);              // harga per milidetik
        var priceAtX = function (x) { var t = t00 + ((x - left) / step - 0.5) * dtv; return L.p2 + k * (t - L.t2); };
        var sup = L.kind === 'support';
        var xa = Math.max(left + 1, Math.min(right, tx(L.t1)));
        var xEnd = xa + (right - xa) * prog;
        if (L.cutT && isFinite(L.cutT)) xEnd = Math.min(xEnd, Math.max(xa + 2, tx(L.cutT) - 2));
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
        g.strokeStyle = sup ? 'rgba(45,212,160,' + (L.approx ? 0.55 : 0.95) + ')' : 'rgba(255,95,95,' + (L.approx ? 0.5 : 0.85) + ')';
        g.lineWidth = L.approx ? 1.4 : 1.8; g.lineCap = 'round';
        if (L.approx) g.setLineDash([6, 4]);                 // garis perkiraan = putus-putus
        g.beginPath(); g.moveTo(xa, yA); g.lineTo(xClip, yB); g.stroke();
        g.setLineDash([]);
        // titik jangkar di KEDUA swing yang dipakai garis — biar kelihatan garisnya
        // memang lewat dua titik struktur, bukan garis karangan
        if (prog > 0.05) {
          g.fillStyle = sup ? 'rgba(45,212,160,.95)' : 'rgba(255,95,95,.92)';
          g.strokeStyle = 'rgba(11,14,19,.9)'; g.lineWidth = 1;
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
          g.fillStyle = sup ? 'rgba(45,212,160,.92)' : 'rgba(255,95,95,.9)';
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
      var zCol = zBad ? '255,95,95' : zWarn ? '245,165,36' : '96,165,250';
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

    /* v175: pindai satu garis — alur + BOS/Sweep + kotak SL & target berjalan */
    var sc175 = scanV175(state.bars);
    drawScanV175(g, {
      left: left, right: right, top: top, bottom: bottom, step: step, y: y, pb: pb, digits: digits,
      t00: view[0].time,
      dt: view.length > 1 ? (view[view.length - 1].time - view[0].time) / (view.length - 1) : 300000
    }, sc175);
    paintScanV175(sc175);

    // garis harga terakhir + label  (v130: = harga tick live, dijepit di dalam chart)
    var last = lastPx;
    state.drawn = { price: last, live: !!lastBar.live, at: Date.now(), hi: pb.hi, lo: pb.lo, plotTop: top, plotBottom: bottom, y: ly };
    g.strokeStyle = 'rgba(255,255,255,.45)'; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(left, ly); g.lineTo(right, ly); g.stroke(); g.setLineDash([]);
    var tag = fmt(last, digits);
    g.font = '800 9px ui-monospace,monospace';
    var tw = g.measureText(tag).width + 10;
    /* v135: kalau harga terakhir berada di puncak jendela, labelnya bisa menimpa tombol
       toolbar (Live / PINDAI). Label ditahan di bawah baris tombol, garis putus-putusnya
       tetap di harga asli. */
    var tagY = Math.max(ly, top + 34);
    g.fillStyle = chg >= 0 ? '#2ED3A0' : '#FF5F5F';
    g.fillRect(W - tw - 2, tagY - 8, tw, 16);
    if (tagY !== ly) { g.strokeStyle = chg >= 0 ? 'rgba(15,157,88,.5)' : 'rgba(217,48,37,.5)'; g.lineWidth = 1; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(W - tw - 2, tagY + 8); g.lineTo(W - tw - 2, ly); g.stroke(); g.setLineDash([]); }
    g.fillStyle = '#fff'; g.textAlign = 'center';
    g.fillText(tag, W - tw / 2 - 2, tagY + 3);

    // label waktu
    g.textAlign = 'left'; g.fillStyle = 'rgba(139,149,161,.9)'; g.font = '700 8px ui-monospace,monospace';
    [0, Math.floor(view.length / 2), view.length - 1].forEach(function (idx) {
      var b = view[idx];
      if (!b) return;
      var lbl = timeLabel(b.time, state.tf);
      var x = left + step * (idx + 0.5);
      g.textAlign = idx === 0 ? 'left' : idx === view.length - 1 ? 'right' : 'center';
      g.fillText(lbl, idx === 0 ? left + 1 : idx === view.length - 1 ? right : x, H - 6);
    });

    /* ---------- v135: panel indikator di bawah harga (RSI / MACD) ---------- */
    if (subs.length && IND) {
      var ix2 = function (gi) { return left + step * (gi - r.start + 0.5); };
      var pBot = axisY;
      subs.forEach(function (p2) {
        var pTop = pBot - p2.h;
        g.save();
        g.beginPath(); g.rect(left, pTop, right - left, pBot - pTop); g.clip();
        // latar panel
        g.fillStyle = 'rgba(255,255,255,.03)';
        g.fillRect(left, pTop, right - left, pBot - pTop);
        var val = function (v) { return v == null || !isFinite(v) ? null : v; };
        if (p2.k === 'rsi') {
          var mapR = function (v) { return pBot - (Math.max(0, Math.min(100, v)) / 100) * (pBot - pTop); };
          // pita 30–70
          g.fillStyle = 'rgba(125,211,252,.07)';
          g.fillRect(left, mapR(70), right - left, mapR(30) - mapR(70));
          g.strokeStyle = 'rgba(125,211,252,.35)'; g.lineWidth = 1; g.setLineDash([2, 3]);
          [30, 50, 70].forEach(function (lv) {
            g.beginPath(); g.moveTo(left, mapR(lv)); g.lineTo(right, mapR(lv)); g.stroke();
          });
          g.setLineDash([]);
          g.strokeStyle = 'rgba(125,211,252,.95)'; g.lineWidth = 1.5;
          g.beginPath(); var st2 = false;
          for (var i3 = first; i3 < r.end; i3++) {
            var v3 = val(IND.rsi[i3]); if (v3 == null) { st2 = false; continue; }
            var X3 = ix2(i3), Y3 = mapR(v3);
            if (!st2) { g.moveTo(X3, Y3); st2 = true; } else g.lineTo(X3, Y3);
          }
          g.stroke();
          g.font = '700 7px ui-monospace,monospace'; g.fillStyle = 'rgba(125,211,252,.9)'; g.textAlign = 'left';
          var rv = val(IND.rsi[r.end - 1]);
          g.fillText('RSI 14 ' + (rv == null ? '—' : rv.toFixed(1)) + ' · zona 30/70', left + 3, pTop + 8);
        } else {
          var lo4 = Infinity, hi4 = -Infinity;
          for (var i4 = Math.max(first, 26); i4 < r.end; i4++) {
            [IND.macd.dif[i4], IND.macd.dea[i4], IND.macd.hist[i4]].forEach(function (v) {
              if (v != null && isFinite(v)) { if (v < lo4) lo4 = v; if (v > hi4) hi4 = v; }
            });
          }
          if (!isFinite(lo4) ) { lo4 = 0; hi4 = 0; }
          if (hi4 <= lo4) { hi4 = lo4 + 1; lo4 -= 1; }
          var pad4 = (hi4 - lo4) * 0.12; lo4 -= pad4; hi4 += pad4;
          var mapM = function (v) { return pBot - (v - lo4) / (hi4 - lo4) * (pBot - pTop); };
          g.strokeStyle = 'rgba(107,127,153,.35)'; g.lineWidth = 1; g.setLineDash([2, 3]);
          g.beginPath(); g.moveTo(left, mapM(0)); g.lineTo(right, mapM(0)); g.stroke(); g.setLineDash([]);
          var bw2 = Math.max(1, Math.min(4, step * 0.5)), zero = mapM(0);
          for (var i5 = first; i5 < r.end; i5++) {
            var hv = val(IND.macd.hist[i5]); if (hv == null) continue;
            var X5 = ix2(i5), Y5 = mapM(hv);
            g.fillStyle = hv >= 0 ? 'rgba(15,157,88,.55)' : 'rgba(217,48,37,.5)';
            g.fillRect(X5 - bw2 / 2, Math.min(Y5, zero), bw2, Math.max(1, Math.abs(Y5 - zero)));
          }
          var strokeM = function (vec, color) {
            g.strokeStyle = color; g.lineWidth = 1.3; g.beginPath(); var s5 = false;
            for (var i6 = first; i6 < r.end; i6++) {
              var v6 = val(vec[i6]); if (v6 == null) { s5 = false; continue; }
              var X6 = ix2(i6), Y6 = mapM(v6);
              if (!s5) { g.moveTo(X6, Y6); s5 = true; } else g.lineTo(X6, Y6);
            }
            g.stroke();
          };
          strokeM(IND.macd.dif, 'rgba(37,99,235,.9)');
          strokeM(IND.macd.dea, 'rgba(245,158,11,.85)');
          g.font = '700 7px ui-monospace,monospace'; g.fillStyle = 'rgba(37,99,235,.9)'; g.textAlign = 'left';
          var dv = val(IND.macd.dif[r.end - 1]), sv2 = val(IND.macd.dea[r.end - 1]);
          g.fillText('MACD ' + (dv == null ? '—' : dv.toFixed(2)) + ' · signal ' + (sv2 == null ? '—' : sv2.toFixed(2)), left + 3, pTop + 8);
        }
        g.restore();
        pBot = pTop - subGap;
      });
    }

    /* ---------- v148: garis silang (crosshair) ala MT5 ---------- */
    if (state.cross) {
      var ci = Math.max(0, Math.min(view.length - 1, state.cross.idx | 0));
      var cbar = view[ci];
      if (cbar) {
        var cx2 = left + step * (ci + 0.5);
        var cy2 = Math.max(top + 2, Math.min(bottom - 2, state.cross.y || y(cbar.close)));
        var cprice = pb.hi - (cy2 - top) / Math.max(1, bottom - top) * (pb.hi - pb.lo);
        g.save();
        g.strokeStyle = 'rgba(15,42,74,.5)'; g.lineWidth = 1; g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(cx2, top); g.lineTo(cx2, axisY); g.stroke();
        g.beginPath(); g.moveTo(left, cy2); g.lineTo(right, cy2); g.stroke();
        g.setLineDash([]);
        // label harga di sumbu kanan
        var ptxt = fmt(cprice, digits);
        g.font = '800 8.5px ui-monospace,monospace';
        var pw = Math.max(PAD_R - 4, g.measureText(ptxt).width + 8);
        g.fillStyle = '#0f2a4a';
        g.fillRect(right + 1, cy2 - 8, Math.min(W - right - 1, pw), 16);
        g.fillStyle = '#fff'; g.textAlign = 'left';
        g.fillText(ptxt, right + 5, cy2 + 3);
        // label waktu di bawah
        var ttxt = timeLabel(cbar.time, state.tf);
        g.font = '700 8px ui-monospace,monospace';
        var tw2 = g.measureText(ttxt).width + 10;
        var tx2 = Math.max(left, Math.min(W - tw2 - 2, cx2 - tw2 / 2));
        g.fillStyle = '#0f2a4a';
        if (g.roundRect) { g.beginPath(); g.roundRect(tx2, H - 17, tw2, 14, 4); g.fill(); }
        else g.fillRect(tx2, H - 17, tw2, 14);
        g.fillStyle = '#fff'; g.textAlign = 'center';
        g.fillText(ttxt, tx2 + tw2 / 2, H - 7);
        // OHLC candle yang ditunjuk
        var oh = 'O ' + fmt(cbar.open, digits) + '   H ' + fmt(cbar.high, digits) +
          '   L ' + fmt(cbar.low, digits) + '   C ' + fmt(cbar.close, digits);
        g.font = '700 8px ui-monospace,monospace'; g.textAlign = 'left';
        var ow = Math.min(right - left - 6, g.measureText(oh).width + 10);
        var oy2 = Math.max(top + 2, bottom - 17);        // di bawah kiri, tidak tertutup tombol alat
        g.fillStyle = '#0B0E13';
        g.strokeStyle = 'rgba(13,99,201,.22)'; g.lineWidth = 1;
        if (g.roundRect) { g.beginPath(); g.roundRect(left + 2, oy2, ow, 14, 4); g.fill(); g.stroke(); }
        else { g.fillRect(left + 2, oy2, ow, 14); g.strokeRect(left + 2, oy2, ow, 14); }
        g.fillStyle = 'rgba(15,42,74,.92)';
        g.fillText(oh, left + 7, oy2 + 10);
        g.restore();
      }
    }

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
    if (!TICK_SYMS[String(sym).toUpperCase()]) { state.tickOff = true; state.tick = { mid: null, bid: null, ask: null, at: 0, age0: 0, day: null }; return; }
    state.tickOff = false;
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
    if (tk.mid == null || !isFinite(tk.mid) || tk.mid <= 0 || a == null || a > 120) return null;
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
    if (state.meta && state.meta.digits != null && !TICK_SYMS[s]) return Math.max(0, Math.min(8, Number(state.meta.digits)));
    if (state.meta && state.meta.digits != null) return Math.max(0, Math.min(8, Number(state.meta.digits)));
    if (s === 'XAUUSD') return 2;
    if (s === 'USDJPY') return 3;
    if (s === 'BTCUSD') return 1;
    if (s === 'USTEC' || s === 'US500') return 2;
    return 5;
  }
  function fmt(p, d) {
    if (p == null || !isFinite(p)) return '—';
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
    var liveOk = tk.mid != null && isFinite(tk.mid) && tk.mid > 0 && ageNow != null && ageNow <= 120;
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
    var im = $('mkIndMeta');
    if (im) {
      var any = state.ind.ema || state.ind.bb || state.ind.rsi || state.ind.macd;
      if (!any) im.textContent = '';
      else {
        var series0 = series();
        var vals0 = indLast(indSeries(series0));
        var bits = [];
        if (state.ind.ema && vals0) {
          if (vals0.ema20 != null) bits.push('EMA20 ' + fmt(vals0.ema20, digitsOf()));
          if (vals0.ema50 != null) bits.push('EMA50 ' + fmt(vals0.ema50, digitsOf()));
        }
        if (state.ind.bb && vals0 && vals0.bbUp != null) bits.push('BB ' + fmt(vals0.bbLo, digitsOf()) + '–' + fmt(vals0.bbUp, digitsOf()));
        if (state.ind.rsi && vals0 && vals0.rsi != null) bits.push('RSI ' + vals0.rsi.toFixed(1));
        if (state.ind.macd && vals0 && vals0.dif != null) bits.push('MACD ' + vals0.dif.toFixed(2) + ' / ' + (vals0.dea == null ? '—' : vals0.dea.toFixed(2)));
        im.textContent = bits.join(' · ');
      }
    }
    if (m) {
      var tfx = tfOf(state.tf);
      var head = bars.length
        ? T(bars.length + ' candle tertutup + 1 live · ' + tfx.base + (tfx.x > 1 ? ' ×' + tfx.x : ''),
          bars.length + ' closed candles + 1 live · ' + tfx.base + (tfx.x > 1 ? ' ×' + tfx.x : ''))
        : T('menunggu feed…', 'waiting for feed…');
      m.textContent = head + (liveOk ? T(' · harga tick', ' · tick price')
        : state.tickOff ? T(' · harga candle (tick hanya untuk 6 instrumen utama)', ' · candle price (live tick only for the 6 main instruments)')
          : T(' · feed lambat', ' · feed slow'));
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
  function setSym(id, meta) {
    id = String(id || '').toUpperCase();
    if (!id) return;
    if (state.sym === id && !meta) return;
    state.sym = id;
    state.meta = meta || (state.symList || []).filter(function (x) { return x.name === id; })[0] || null;
    state.offset = 0; state.priceZoom = 1; state.priceShift = 0; state.cross = null; state.trends = []; state.trendProg = 1;
    state.tick = { mid: null, bid: null, ask: null, at: 0, age0: 0, day: null };
    state.tickOff = !TICK_SYMS[id];
    paintChips(); cache = {};
    /* v136: kartu keputusan milik simbol yang dipindai — kalau chart pindah instrumen,
       kartu tidak boleh menampilkan harga/level instrumen lain. Direset sampai dipindai ulang. */
    try {
      if (window.PPKMarket) window.PPKMarket.clearTrendlines();
      var lr = window.PPKScanner && window.PPKScanner.last && window.PPKScanner.last();
      if (!lr || String(lr.res || '').toUpperCase() !== id) {
        if (window.PPKDecision && window.PPKDecision.reset) {
          window.PPKDecision.reset(T('Chart ' + id + ' — tekan tombol otak untuk memindai instrumen ini.', 'Chart ' + id + ' — press the brain button to scan this instrument.'), true);
        }
      }
    } catch (e) { }
    load(true);
    if (typeof paintHead === 'function') paintHead(undefined, 0);
  }
  function setType(t) {
    if (t !== 'candle' && t !== 'bar' && t !== 'line' && t !== 'area') return;
    state.type = t;
    try { localStorage.setItem('ppk.chart.type.v1', t); } catch (e) { }
    paintMenu(); draw();
  }
  function setRange(key) {
    var now = Date.now(), ms = { '5D': 5, '1M': 30, '3M': 90, '6M': 180, YTD: 0, ALL: 1e9 }[key];
    var avail = Math.max(16, state.bars.length || 16);
    if (ms === 0) ms = (now - Date.UTC(new Date(now).getUTCFullYear(), 0, 1)) / 86400000;
    var bars = 0;
    if (key === 'ALL') bars = avail;
    else bars = Math.max(16, Math.round((ms * 86400000) / tfMs(state.tf)));
    state.offset = 0;
    /* feed dibatasi (sekitar 300 candle per TF), jadi rentang dipotong ke candle yang ada.
       Tidak menampilkan rentang yang datanya tidak ada. */
    state.zoom = Math.max(16, Math.min(400, Math.min(bars, avail)));
    paintMenu(); draw();
  }
  function setTf(id) {
    if (state.tf === id) return;
    state.tf = id;
    state.offset = 0; state.priceZoom = 1; state.priceShift = 0; state.cross = null; state.trends = []; state.trendProg = 1;
    state.zoom = (id === 'M1' || id === 'M3') ? 90 : 70;
    paintChips();
    load(true);
  }
  /* ---------- v136: menu chart, pemilih instrumen, preset indikator ---------- */
  var PRESET_KEY = 'ppk.chart.presets.v1';
  function loadPresets() { try { return JSON.parse(localStorage.getItem(PRESET_KEY) || '[]') || []; } catch (e) { return []; } }
  function savePresets(list) { try { localStorage.setItem(PRESET_KEY, JSON.stringify(list.slice(0, 12))); } catch (e) { } }
  function savePreset(name) {
    var list = loadPresets();
    var on = {};
    IND_DEFS.forEach(function (d) { if (state.ind[d.k]) on[d.k] = 1; });
    var label = String(name || '').trim() || ('Setup ' + (list.length + 1));
    list.unshift({ name: label.slice(0, 24), on: on, type: state.type, at: Date.now() });
    savePresets(list);
    paintMenu();
    return label;
  }
  function applyPreset(i) {
    var list = loadPresets(), p = list[i];
    if (!p) return false;
    IND_DEFS.forEach(function (d) { state.ind[d.k] = !!(p.on && p.on[d.k]); });
    try { localStorage.setItem(IND_KEY, JSON.stringify(state.ind)); } catch (e) { }
    if (p.type) setType(p.type);
    paintInds(); draw();
    return true;
  }
  function dropPreset(i) { var list = loadPresets(); list.splice(i, 1); savePresets(list); paintMenu(); }
  function shot() {
    var cv = $('mktChart');
    if (!cv) return false;
    try {
      var a = document.createElement('a');
      a.href = cv.toDataURL('image/png');
      a.download = (state.sym || 'chart') + '-' + state.tf + '.png';
      document.body.appendChild(a); a.click(); a.remove();
      return true;
    } catch (e) { return false; }
  }
  function toggleFav(name) {
    var i = state.favs.indexOf(name);
    if (i >= 0) state.favs.splice(i, 1); else state.favs.push(name);
    try { localStorage.setItem('ppk.chart.favs.v1', JSON.stringify(state.favs)); } catch (e) { }
    paintPicker();
  }
  function ensureSymbols() {
    if (state.symList) return Promise.resolve(state.symList);
    if (!window.PPKScanner || !window.PPKScanner.symbols) return Promise.resolve([]);
    return window.PPKScanner.symbols().then(function (list) {
      state.symList = (list || []).slice();
      return state.symList;
    }).catch(function () {
      // v151: sekali lagi setelah sesi diperbarui — dulu daftar instrumen langsung menyerah
      return refreshSession().then(function (ok) {
        if (!ok || !window.PPKScanner || !window.PPKScanner.symbols) return [];
        return window.PPKScanner.symbols().then(function (list2) {
          state.symList = (list2 || []).slice();
          return state.symList;
        })['catch'](function () { return []; });
      });
    });
  }
  var TYPE_LABEL = { candle: T('Candlestick', 'Candlestick'), bar: T('Bar OHLC', 'OHLC bar'), line: T('Garis', 'Line'), area: T('Area', 'Area') };
  function paintPicker() {
    var box = $('mkPickList');
    if (!box) return;
    var q = String(state.symQ || '').trim().toUpperCase();
    var list = state.symList || [];
    var cats = [{ k: 'all', l: T('Semua', 'All') }, { k: 'Forex', l: 'Forex' }, { k: 'Crypto', l: 'Crypto' }, { k: 'Commodity', l: T('Komoditas', 'Commodity') },
      { k: 'Index', l: 'Index' }, { k: 'Stock', l: 'Stock' }, { k: 'Future', l: 'Future' }];
    var catBox = $('mkPickCats');
    if (catBox) {
      catBox.innerHTML = cats.map(function (c) {
        var n = c.k === 'all' ? list.length : list.filter(function (x) { return x.type === c.k; }).length;
        return '<button type="button" class="mk-cat' + (state.symCat === c.k ? ' active' : '') + '" data-cat="' + c.k + '">' + c.l + '<i>' + n + '</i></button>';
      }).join('');
      catBox.querySelectorAll('[data-cat]').forEach(function (b) {
        b.addEventListener('click', function () { state.symCat = b.getAttribute('data-cat'); paintPicker(); });
      });
    }
    var rows = list.filter(function (x) {
      if (state.symCat !== 'all' && x.type !== state.symCat) return false;
      if (!q) return true;
      return x.name.indexOf(q) >= 0 || String(x.description || '').toUpperCase().indexOf(q) >= 0;
    });
    rows.sort(function (a, b) {
      var fa = state.favs.indexOf(a.name) >= 0 ? 0 : 1, fb = state.favs.indexOf(b.name) >= 0 ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return a.name.localeCompare(b.name);
    });
    var shown = rows.slice(0, 80);
    box.innerHTML = shown.map(function (x) {
      var fav = state.favs.indexOf(x.name) >= 0;
      return '<div class="mk-row' + (x.name === state.sym ? ' cur' : '') + '">' +
        '<button type="button" class="mk-star' + (fav ? ' on' : '') + '" data-fav="' + x.name + '" aria-label="favorit">★</button>' +
        '<button type="button" class="mk-pick" data-pick="' + x.name + '"><b>' + x.name + '</b><i>' + (x.type || '') + '</i></button>' +
        '</div>';
    }).join('') || '<p class="mk-empty">' + T('Tidak ada instrumen yang cocok.', 'No matching instrument.') + '</p>';
    if (rows.length > shown.length) box.innerHTML += '<p class="mk-more">' + T('+' + (rows.length - shown.length) + ' instrumen lagi — persempit pencarian', '+' + (rows.length - shown.length) + ' more — narrow your search') + '</p>';
    box.querySelectorAll('[data-pick]').forEach(function (b) {
      b.addEventListener('click', function () {
        var name = b.getAttribute('data-pick');
        var meta = (state.symList || []).filter(function (x) { return x.name === name; })[0] || null;
        setSym(name, meta);
        closeSheets();
      });
    });
    box.querySelectorAll('[data-fav]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); toggleFav(b.getAttribute('data-fav')); });
    });
  }
  function paintMenu() {
    var typeBox = $('mkTypeList');
    if (typeBox) {
      typeBox.innerHTML = ['candle', 'bar', 'line', 'area'].map(function (t) {
        return '<button type="button" class="mk-mitem' + (state.type === t ? ' on' : '') + '" data-type="' + t + '">' + TYPE_LABEL[t] + (state.type === t ? '<span>✓</span>' : '') + '</button>';
      }).join('');
      typeBox.querySelectorAll('[data-type]').forEach(function (b) { b.addEventListener('click', function () { setType(b.getAttribute('data-type')); }); });
    }
    var rangeBox = $('mkRangeList');
    if (rangeBox) {
      var bnow = state.bars.length || 0;
      rangeBox.innerHTML = ['5D', '1M', '3M', '6M', 'YTD', 'ALL'].filter(function (k) { return k !== 'ALL' || bnow > 0; }).map(function (k) {
        return '<button type="button" class="mk-rchip" data-range="' + k + '">' + k + '</button>';
      }).join('');
      rangeBox.querySelectorAll('[data-range]').forEach(function (b) { b.addEventListener('click', function () { setRange(b.getAttribute('data-range')); }); });
    }
    var presetBox = $('mkPresetList');
    if (presetBox) {
      var list = loadPresets();
      presetBox.innerHTML = list.length ? list.map(function (p, i) {
        var txt = IND_DEFS.filter(function (d) { return p.on && p.on[d.k]; }).map(function (d) { return d.label; }).join(' + ') || T('tanpa indikator', 'no indicator');
        return '<div class="mk-row"><button type="button" class="mk-pick" data-preset="' + i + '"><b>' + escHtml(p.name) + '</b><i>' + escHtml(txt) + '</i></button>' +
          '<button type="button" class="mk-del" data-del="' + i + '" aria-label="hapus">✕</button></div>';
      }).join('') : '<p class="mk-empty">' + T('Belum ada setup tersimpan.', 'No saved setups yet.') + '</p>';
      presetBox.querySelectorAll('[data-preset]').forEach(function (b) { b.addEventListener('click', function () { applyPreset(+b.getAttribute('data-preset')); }); });
      presetBox.querySelectorAll('[data-del]').forEach(function (b) { b.addEventListener('click', function () { dropPreset(+b.getAttribute('data-del')); }); });
    }
  }
  function escHtml(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function openSheet(id) {
    closeSheets();
    var el = $(id);
    if (!el) return;
    el.classList.add('open');
    document.body.classList.add('mk-sheet-open');
    if (id === 'mkPick') {
      paintPicker();
      ensureSymbols().then(function () { paintPicker(); });
      var s1 = $('mkPickSearch'); if (s1) { s1.value = state.symQ; setTimeout(function () { s1.focus(); }, 60); }
    }
    if (id === 'mkMenu') paintMenu();
    if (id === 'mkInds2') paintIndSheet();
  }
  function closeSheets() {
    document.querySelectorAll('.mk-sheet.open').forEach(function (e) { e.classList.remove('open'); });
    document.body.classList.remove('mk-sheet-open');
  }
  function paintIndSheet() {
    var box = $('mkIndSheetList');
    if (!box) return;
    box.innerHTML = IND_DEFS.map(function (d) {
      var on = !!state.ind[d.k];
      var note = { ema: T('EMA 20 & EMA 50 di atas candle', 'EMA 20 & 50 over price'), bb: T('Bollinger 20 periode, 2σ', 'Bollinger 20, 2σ'), rsi: T('RSI 14 — panel bawah', 'RSI 14 — lower panel'), macd: T('MACD 12/26/9 — panel bawah', 'MACD 12/26/9 — lower panel') }[d.k];
      return '<div class="mk-row"><button type="button" class="mk-pick" data-ind2="' + d.k + '"><b>' + d.label + '</b><i>' + note + '</i></button>' +
        '<button type="button" class="mk-toggle' + (on ? ' on' : '') + '" data-ind2t="' + d.k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + (on ? 'ON' : 'OFF') + '</button></div>';
    }).join('');
    box.querySelectorAll('[data-ind2]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-ind2'); setIndicator(k, !state.ind[k]); paintIndSheet(); }); });
    box.querySelectorAll('[data-ind2t]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-ind2t'); setIndicator(k, !state.ind[k]); paintIndSheet(); }); });
  }
  function paintInds() {
    var row = $('mkInds');
    if (!row) return;
    row.innerHTML = IND_DEFS.map(function (d) {
      var on = !!state.ind[d.k];
      return '<button type="button" class="mk-ind' + (on ? ' active' : '') + '" data-ind="' + d.k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + T(d.label, d.label) + '</button>';
    }).join('');
    row.querySelectorAll('[data-ind]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-ind');
        setIndicator(k, !state.ind[k]);
      });
    });
  }
  function setIndicator(k, on) {
    if (!state.ind.hasOwnProperty(k)) return false;
    state.ind[k] = !!on;
    try { localStorage.setItem(IND_KEY, JSON.stringify(state.ind)); } catch (e) { }
    paintInds();
    draw();
    return state.ind[k];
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
  var authRetry = 0, authTimer = 0;
  function retryWhenSignedIn() {
    if (authTimer) return;                                   // sudah dijadwalkan
    if (authRetry >= 6) { offerRelogin(); return; }           // jangan mengulang selamanya
    var wait = [1500, 3000, 6000, 10000, 15000, 20000][Math.min(authRetry, 5)];
    authRetry++;
    authTimer = setTimeout(function () {
      authTimer = 0;
      refreshSession().then(function (ok) {
        if (ok) { authRetry = 0; load(true); }
        else retryWhenSignedIn();
      });
    }, wait);
  }
  function resetView() {
    state.offset = 0; state.zoom = 70; state.priceZoom = 1; state.priceShift = 0; state.cross = null;
    load(true);
  }
  /* v148: "tengahkan" — tampilkan candle terbaru di tengah harga, tanpa mengubah zoom */
  function centerView() {
    state.offset = 0; state.priceShift = 0; state.cross = null;
    draw();
    var el = $('mkState');
    if (el) {
      el.textContent = T('tampilan ditengahkan', 'view centered');
      el.classList.remove('bad');
      clearTimeout(centerView._t);
      centerView._t = setTimeout(function () { if (el.textContent === T('tampilan ditengahkan', 'view centered')) el.textContent = ''; }, 1600);
    }
  }

  /* ---------- v148: interaksi ala MT5 ----------
     - seret satu jari: candle ikut jari ke KIRI/KANAN dan ATAS/BAWAH (dua arah, bebas)
     - cubit dua jari: zoom waktu
     - seret di sumbu harga kanan: regangkan/rapatkan skala harga
     - KETUK: garis silang (crosshair) + harga & waktu di titik itu
     - KETUK 2x: tengahkan tampilan
     - roda mouse: zoom waktu (Shift/Alt: zoom harga) */
  function bindChart() {
    var cv = $('mktChart');
    if (!cv) return;
    cv.style.touchAction = 'none';
    var pts = {}, np = 0, mode = null;
    var startX = 0, startY = 0, startOffset = 0, startShift = 0, startDist = 0, startZoom = 70, startPz = 1;
    var moved = 0, downAt = 0, lastTapAt = 0, lastTapX = 0, lastTapY = 0;

    var dist = function () {
      var ids = Object.keys(pts);
      if (ids.length < 2) return 0;
      var a = pts[ids[0]], b = pts[ids[1]];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    var geom = function () {
      var rect = cv.getBoundingClientRect();
      var H = rect.height || 280, W = rect.width || 320;
      var left = 6, right = W - PAD_R, top = 12, bottom = H - 20;
      return { rect: rect, W: W, H: H, left: left, right: right, top: top, bottom: bottom };
    };
    /* posisi sentuhan → indeks candle & harga */
    function atPoint(clientX, clientY) {
      var G = geom(), src = series();
      var r = viewRange(src), view = r.view.length ? r.view : src.slice(-Math.min(state.zoom, src.length));
      if (!view.length) return null;
      var pb = priceBounds(view);
      var px = clientX - G.rect.left, py = clientY - G.rect.top;
      if (px < G.left || px > G.right || py < G.top || py > G.bottom) return null;
      var step = (G.right - G.left) / view.length;
      var idx = Math.max(0, Math.min(view.length - 1, Math.floor((px - G.left) / Math.max(0.001, step))));
      var price = pb.lo + (G.bottom - py) / Math.max(1, G.bottom - G.top) * (pb.hi - pb.lo);
      return { view: view, idx: idx, bar: view[idx], price: price, x: G.left + step * (idx + 0.5), y: py, pb: pb, G: G };
    }

    var down = function (e) {
      try { if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId); } catch (err) { }
      pts[e.pointerId] = { x: e.clientX, y: e.clientY }; np = Object.keys(pts).length;
      var rect = cv.getBoundingClientRect();
      if (np >= 2) {
        mode = 'pinch'; startDist = dist() || 1; startZoom = state.zoom; startPz = state.priceZoom;
      } else {
        var onAxis = (e.clientX - rect.left) > (rect.width - PAD_R);
        mode = onAxis ? 'price' : 'pan';
        startX = e.clientX; startY = e.clientY;
        startOffset = state.offset; startShift = state.priceShift || 0; startPz = state.priceZoom;
        moved = 0; downAt = Date.now();
        cv.style.cursor = 'grabbing';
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
        if (e.cancelable) e.preventDefault();
        return;
      }
      var G = geom();
      if (mode === 'pan') {
        moved = Math.max(moved, Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY));
        var plotW = Math.max(40, G.right - G.left);
        var perBar = plotW / Math.max(10, Math.min(state.zoom, state.bars.length || 10));
        var plotH = Math.max(60, G.bottom - G.top);
        // geser ke kiri/kanan
        state.offset = startOffset + Math.round((e.clientX - startX) / Math.max(1, perBar));
        clampOffset();
        // geser ke atas/bawah (candle ikut jari), dibatasi supaya chart tidak hilang
        state.priceShift = Math.max(-4, Math.min(4, startShift + (e.clientY - startY) / plotH));
        draw();
        if (e.cancelable) e.preventDefault();
      } else if (mode === 'price') {
        moved = Math.max(moved, Math.abs(e.clientY - startY));
        var f2 = 1 + (-(e.clientY - startY) / 200);
        state.priceZoom = Math.max(0.3, Math.min(6, startPz * f2));
        draw();
        if (e.cancelable) e.preventDefault();
      }
    };
    var up = function (e) {
      var wasMode = mode;
      delete pts[e.pointerId]; np = Object.keys(pts).length;
      if (np < 2 && mode === 'pinch') mode = np === 1 ? 'pan' : null;
      if (!np) {
        mode = null; cv.style.cursor = 'grab';
        // ketukan (bukan seret) → crosshair / tengahkan
        if (wasMode === 'pan' && moved < 9 && Date.now() - downAt < 600) {
          var now = Date.now();
          if (now - lastTapAt < 340 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 34) {
            lastTapAt = 0; centerView(); return;               // ketuk 2×
          }
          lastTapAt = now; lastTapX = e.clientX; lastTapY = e.clientY;
          var hit = atPoint(e.clientX, e.clientY);
          state.cross = (state.cross && hit && state.cross.idx === hit.idx) ? null : (hit ? { idx: hit.idx, y: hit.y } : null);
          draw();
        }
      }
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
    cv.addEventListener('dblclick', centerView);

    var zin = $('mkZoomIn'), zout = $('mkZoomOut'), pup = $('mkPriceUp'), pdn = $('mkPriceDown'), live = $('mkReset'), ctr = $('mkCenter');
    if (zin) zin.addEventListener('click', function () { zoomTime(0.75); });
    if (zout) zout.addEventListener('click', function () { zoomTime(1.33); });
    if (pup) pup.addEventListener('click', function () { zoomPrice(1.2); });
    if (pdn) pdn.addEventListener('click', function () { zoomPrice(0.83); });
    if (ctr) ctr.addEventListener('click', centerView);
    if (live) live.addEventListener('click', function () { resetView(); });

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
          '<p class="tool-copy">' + T('Tombol otak memindai chart ini dengan mesin scanner (6 timeframe, zona, SL, TP 1:5). Fitur ini khusus member VVIP yang aktif.', 'The brain button scans this chart with the scanner engine (6 timeframes, zones, SL, TP 1:5). VVIP only.') + '</p>' +
          // v143: dulu member biasa cuma dapat teks tanpa jalan keluar. Sekarang ada tombolnya.
          '<div class="sc-tease-cta"><button class="mini-primary" type="button" id="mkVvipAsk">' + T('Langganan VVIP', 'Get VVIP') + '</button></div>' +
          ((window.PPKVvipPayHTML && window.PPKVvipPayHTML()) || '') + '</div>';
        try { if (window.PPKVvipPayBind) window.PPKVvipPayBind(out); } catch (e) { }
        // v145: layar langsung turun ke info langganan, jangan cuma muncul di bawah lipatan
        try { out.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { }
        var ask = document.getElementById('mkVvipAsk');
        if (ask) ask.onclick = function () {
          var item = document.querySelector('#acctMenu [data-menu="vvip"]');
          if (item && item.click) { item.click(); return; }
          var btn = document.getElementById('acctBtn') || document.getElementById('profileBtn');
          if (btn && btn.click) { btn.click(); return; }
          try { window.PPKMenu && window.PPKMenu.open && window.PPKMenu.open(); } catch (e) { }
        };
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
    paintInds();
    // v136 — tombol menu chart, pemilih instrumen, sheet indikator
    var btnMenu = $('mkMenuBtn'), btnPick = $('mkPickBtn');
    if (btnMenu) btnMenu.addEventListener('click', function () { openSheet('mkMenu'); });
    if (btnPick) btnPick.addEventListener('click', function () { openSheet('mkPick'); });
    document.querySelectorAll('[data-sheet-close]').forEach(function (b) { b.addEventListener('click', closeSheets); });
    document.querySelectorAll('.mk-sheet').forEach(function (sh) {
      sh.addEventListener('click', function (e) { if (e.target === sh) closeSheets(); });
    });
    var q1 = $('mkPickSearch');
    if (q1) q1.addEventListener('input', function () { state.symQ = q1.value; paintPicker(); });
    var bInd = $('mkMenuInd'); if (bInd) bInd.addEventListener('click', function () { openSheet('mkInds2'); });
    var bShot = $('mkMenuShot'); if (bShot) bShot.addEventListener('click', function () { shot(); closeSheets(); });
    var bSave = $('mkMenuSave'); if (bSave) bSave.addEventListener('click', function () {
      var nm = window.prompt(T('Nama setup (indikator + tipe chart)', 'Setup name (indicators + chart type)'), 'Setup ' + (loadPresets().length + 1));
      if (nm !== null) { savePreset(nm); paintMenu(); }
    });
    paintMenu();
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
    /* v175 — untuk uji & diagnosa: keadaan chart dan hasil pindai satu garis */
    view: function () { return { sym: state.sym, tf: state.tf, zoom: state.zoom, offset: state.offset, bars: state.bars.length }; },
    scan175: function () {
      var sc = scanV175(state.bars);
      if (!sc) return null;
      return { bias: sc.bias, ready: sc.ready, alur: !!sc.alur,
        bos: sc.bos ? sc.bos.kind : null, sweep: sc.sweep ? sc.sweep.kind : null,
        plan: sc.plan ? { side: sc.plan.side, entry: sc.plan.entry, sl: sc.plan.sl, tp1: sc.plan.tp1,
          best: sc.plan.best, pips: sc.plan.pips, runPips: sc.plan.runPips } : null };
    },
    refresh: function () { return load(true); },
    prefetch: function () { try { if (!state.mounted) mount(); load(false); } catch (e) {} },   // v176: panaskan chart di latar belakang
    setSymbol: function (id) { setSym(id); },
    setTf: setTf,
    setType: setType,
    setRange: setRange,
    screenshot: shot,
    savePreset: savePreset,
    presets: loadPresets,
    openSheet: openSheet,
    closeSheets: closeSheets,
    picker: function () { return { total: (state.symList || []).length, cat: state.symCat, q: state.symQ, favs: state.favs.slice(), sym: state.sym }; },
    symbolList: ensureSymbols,
    zoomTime: function (f) { zoomTime(f); },
    setIndicator: setIndicator,
    indicators: function () {
      var src = series();
      var IND = src.length ? indSeries(src) : null;
      var v = IND ? indLast(IND) : null;
      return { on: { ema: !!state.ind.ema, bb: !!state.ind.bb, rsi: !!state.ind.rsi, macd: !!state.ind.macd },
        bars: src.length, values: v };
    },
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
      var fresh = tk.mid != null && isFinite(tk.mid) && a != null && a <= 120;
      return { price: fresh ? tk.mid : (state.bars.length ? state.bars[state.bars.length - 1].close : null),
        source: fresh ? 'tick' : 'candle', ageSec: a, bars: state.bars.length, series: series().length,
        lastBarTime: state.bars.length ? state.bars[state.bars.length - 1].time : null, drawn: state.drawn || null };
    },
    setTrendlines: function (list) {
      state.trends = Array.isArray(list) ? list.slice(0, 4) : [];
      state.drawnTrends = null;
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
        type: state.type, tickOff: !!state.tickOff, ind: { ema: !!state.ind.ema, bb: !!state.ind.bb, rsi: !!state.ind.rsi, macd: !!state.ind.macd },
        meta: state.meta ? { name: state.meta.name, type: state.meta.type, digits: state.meta.digits } : null,
        offset: state.offset, zoom: state.zoom, priceZoom: +state.priceZoom.toFixed(2), trends: (state.trends || []).length,
        priceShift: +(state.priceShift || 0).toFixed(3), cross: state.cross ? { idx: state.cross.idx, y: Math.round(state.cross.y) } : null,
        zone: state.zone ? { low: +state.zone.low.toFixed(4), high: +state.zone.high.toFixed(4), sl: state.zone.sl, state: state.zone.state } : null,
        trendLines: ((state.drawnTrends && state.drawnTrends.length ? state.drawnTrends : state.trends) || []).map(function (L) {
          return { kind: L.kind, t1: L.t1, p1: L.p1, t2: L.t2, p2: L.p2, tf: L.tf, approx: !!L.approx, cutT: L.cutT || null, nudged: !!L.nudged };
        }), scanning: !!(state.scan && state.scan.on), scanProg: +(state.scan ? state.scan.prog : 0).toFixed(2), err: state.err
      };
    },
    bars: function () { return state.bars; },
    TIMEFRAMES: TFS.map(function (t) { return t.id; }),
    SYMBOLS: SYMS.map(function (s) { return s.id; })
  };
})();
