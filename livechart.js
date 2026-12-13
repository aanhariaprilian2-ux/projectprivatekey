/* =============================================================================
   ProjectPrivateKey · CHART LIVE (VVIP) — v165
   Chart layar lebar + indikator + peta likuiditas gaya Bookmap.

   JUJUR SOAL DATA (penting, jangan dihapus):
   - Candle & harga datang dari feed aplikasi (BiQuote/ScoreCM) — sama seperti tab Chart.
   - Feed itu TIDAK mengirim volume, depth, atau tick per transaksi.
   - Jadi peta likuiditas (HEAT), volume, dan CVD untuk XAUUSD / US100 adalah
     ESTIMASI dari bentuk candle (panjang badan, ekor, dan waktu harga bertahan di
     satu level). Di layar selalu diberi label "estimasi".
   - KHUSUS BTCUSD: order book (depth) + delta taker + volume diambil dari API
     publik Binance BTCUSDT — itu data ASLI, dan diberi label "Binance".
   - Bukan order flow asli untuk gold/indeks. Tidak ada klaim win, tidak ada order.
   ============================================================================= */
(function () {
  'use strict';

  var SYMS = [
    { id: 'XAUUSD', label: 'XAU', digits: 2, pip: 0.1, binance: null, name: 'GOLD' },
    { id: 'BTCUSD', label: 'BTC', digits: 2, pip: 1, binance: 'BTCUSDT', name: 'BITCOIN' },
    { id: 'USTEC', label: 'US100', digits: 1, pip: 1, binance: null, name: 'NAS100' }
  ];
  /* base = nama interval yang BENAR-BENAR diterima Edge Function (5m, 15m, 1h, ...).
     Dulu sempat dikirim 'M5' dan server menjawab HTTP 400. */
  var TFS = [
    { id: 'M5', ms: 3e5, base: '5m', bin: '5m' }, { id: 'M15', ms: 9e5, base: '15m', bin: '15m' },
    { id: 'M30', ms: 1.8e6, base: '30m', bin: '30m' }, { id: 'H1', ms: 3.6e6, base: '1h', bin: '1h' },
    { id: 'H4', ms: 1.44e7, base: '4h', bin: '4h' }, { id: 'D1', ms: 8.64e7, base: '1d', bin: '1d' }
  ];

  var S = {
    sym: 'XAUUSD', tf: 'M5', bars: [], offset: 0, zoom: 110,
    ind: { ema: true, vwap: true, heat: true, cvd: true, vol: true, foot: true },
    loading: false, err: '', mounted: false, raf: 0,
    real: null,            /* data asli bursa untuk BTC: {vol, delta, bids, asks, trades} */
    realAt: 0, realErr: '',
    cross: null, gateOn: null
  };

  function $(id) { return document.getElementById(id); }
  function T(id, en) { try { return (window.PPKLang && window.PPKLang.isEN && window.PPKLang.isEN()) ? en : id; } catch (e) { return id; } }
  function symDef(id) { for (var i = 0; i < SYMS.length; i++) if (SYMS[i].id === id) return SYMS[i]; return SYMS[0]; }
  function tfDef(id) { for (var i = 0; i < TFS.length; i++) if (TFS[i].id === id) return TFS[i]; return TFS[0]; }

  /* ---------- akses: VVIP saja (admin selalu boleh), sama aturannya dengan Scanner ---------- */
  function profile() { try { return (window.memberApp && window.memberApp.profile) || null; } catch (e) { return null; } }
  function allowed() {
    var p = profile();
    if (!p) return false;
    if (p.role === 'admin') return true;
    var plan = String(p.plan || '').toLowerCase();
    return plan === 'vvip' && p.active !== false && p.justmarkets_id_status === 'approved' && !!p.justmarkets_id;
  }

  /* ---------- data candle (sama seperti tab Chart) ---------- */
  function cfg() { return window.APP_CONFIG || {}; }
  function fnUrl() {
    var c = cfg();
    return c.scannerFunctionUrl || (c.supabaseUrl ? c.supabaseUrl.replace(/\/$/, '') + '/functions/v1/scanner-data' : '');
  }
  function authHeaders() {
    var c = cfg(), h = { apikey: c.supabaseAnonKey || '', 'Content-Type': 'application/json' };
    try {
      var s = window.memberApp && window.memberApp.session;
      if (s && s.access_token) h.Authorization = 'Bearer ' + s.access_token;
    } catch (e) { }
    return h;
  }
  /* ---------- candle BURSA untuk BTCUSD ----------
     Feed aplikasi (ScoreCM) beku saat pasar tutup, sementara BTC jalan 24 jam.
     Kalau dibiarkan, order book & transaksi bursa tidak pernah sejajar dengan candle.
     Jadi khusus BTC: candle diambil dari bursa (OKX → Coinbase → Kraken).
     Chart ini chart tampilan; sinyal otomatis tetap memakai feed resmi aplikasi. */
  var BAR_TRIES = [
    { id: 'OKX', url: function (tf) { return 'https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=' + (OKX_BAR[S.tf] || '5m') + '&limit=300'; },
      parse: function (j) {
        return (j.data || []).map(function (k) {
          return { time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], isOpen: k[8] === '0' };
        }).reverse();
      } },
    { id: 'Coinbase', url: function (tf) { return 'https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=' + (CB_SEC[S.tf] || 300); },
      parse: function (arr) {
        return (arr || []).map(function (k) {
          return { time: k[0] * 1000, low: +k[1], high: +k[2], open: +k[3], close: +k[4], isOpen: false };
        }).reverse();
      } },
    { id: 'Kraken', url: function () { return 'https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=' + (KRAKEN_MIN[S.tf] || 5); },
      parse: function (j) {
        var r = (j.result || {}).XXBTZUSD || [];
        return r.map(function (k) {
          return { time: k[0] * 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], isOpen: false };
        });
      } }
  ];
  var KRAKEN_MIN = { M5: 5, M15: 15, M30: 30, H1: 60, H4: 240, D1: 1440 };

  function loadExchangeBars() {
    return tryEach(BAR_TRIES, function (p) {
      return fetch(p.url(S.tf), { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        var arr = p.parse(j).filter(function (b) {
          return isFinite(b.time) && [b.open, b.high, b.low, b.close].every(isFinite) && b.high >= b.low;
        });
        if (arr.length < 20) throw new Error('kurang');
        S.bars = arr;
        S.barsSrc = p.id;
      });
    }).catch(function () { S.barsSrc = ''; });
  }

  function loadBars() {
    var url = fnUrl();
    if (!url) { S.err = T('Konfigurasi server tidak ada', 'Server config missing'); draw(); return Promise.resolve(); }
    S.loading = true; S.err = ''; paintStatus();
    var d = symDef(S.sym);
    if (d.binance) {
      /* BTC: coba candle bursa dulu supaya sejajar dengan order book & transaksi */
      return loadExchangeBars().then(function () {
        S.loading = false;
        if (S.barsSrc && S.bars.length) { draw(); paintStatus(); return loadReal(); }
        return fetchFeed(url, d);
      });
    }
    return fetchFeed(url, d);
  }

  function fetchFeed(url, d) {
    return fetch(url + '?symbol=' + encodeURIComponent(d.id) + '&interval=' + encodeURIComponent(tfDef(S.tf).base) + '&limit=400',
      { headers: authHeaders(), cache: 'no-store' })
      .then(function (r) {
        if (r.status === 401) throw new Error(T('Sesi habis — buka ulang aplikasi', 'Session expired — reopen the app'));
        if (r.status === 403) throw new Error(T('Paket tidak memberi akses data', 'Plan has no data access'));
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) {
        S.bars = (j.bars || []).map(function (b) {
          return { time: Date.parse(b.openTime), open: +b.open, high: +b.high, low: +b.low, close: +b.close, isOpen: !!b.isOpen };
        }).filter(function (b) { return isFinite(b.time) && [b.open, b.high, b.low, b.close].every(isFinite); });
        S.barsSrc = '';   /* candle dari feed aplikasi */
        S.loading = false;
        if (!S.bars.length) S.err = T('Belum ada candle', 'No candles yet');
        draw(); paintStatus();
        if (d.binance) loadReal();
      })
      .catch(function (e) {
        S.loading = false; S.err = (e && e.message) || 'ERROR'; draw(); paintStatus();
      });
  }

  /* ---------- data ASLI order book (khusus BTCUSD) ----------
     Rantai penyedia: Binance → OKX → Coinbase → Kraken.
     Kalau semua diam (mis. jaringan kantor memblokir), chart tetap jalan
     dengan label "estimasi" — tidak pernah mengarang angka. */
  var DEPTH_TRIES = [
    { id: 'Binance', url: function (tf) { return 'https://api.binance.com/api/v3/depth?symbol=BTCUSDT&limit=200'; },
      parse: function (j) { return { bids: (j.bids || []).map(function (r) { return { p: +r[0], q: +r[1] }; }), asks: (j.asks || []).map(function (r) { return { p: +r[0], q: +r[1] }; }) }; } },
    { id: 'OKX', url: function () { return 'https://www.okx.com/api/v5/market/books?instId=BTC-USDT&sz=100'; },
      parse: function (j) { var d = (j.data || [])[0] || {}; return { bids: (d.bids || []).map(function (r) { return { p: +r[0], q: +r[1] }; }), asks: (d.asks || []).map(function (r) { return { p: +r[0], q: +r[1] }; }) }; } },
    { id: 'Coinbase', url: function () { return 'https://api.exchange.coinbase.com/products/BTC-USD/book?level=2'; },
      parse: function (j) { return { bids: (j.bids || []).map(function (r) { return { p: +r[0], q: +r[1] }; }), asks: (j.asks || []).map(function (r) { return { p: +r[0], q: +r[1] }; }) }; } },
    { id: 'Kraken', url: function () { return 'https://api.kraken.com/0/public/Depth?pair=XBTUSD&count=100'; },
      parse: function (j) { var r = (j.result || {}).XXBTZUSD || {}; return { bids: (r.bids || []).map(function (x) { return { p: +x[0], q: +x[1] }; }), asks: (r.asks || []).map(function (x) { return { p: +x[0], q: +x[1] }; }) }; } }
  ];
  var OKX_BAR = { M5: '5m', M15: '15m', M30: '30m', H1: '1H', H4: '4H', D1: '1D' };
  var CB_SEC = { M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 21600, D1: 86400 };

  function tryEach(list, fn) {
    var i = 0;
    function next() {
      if (i >= list.length) return Promise.reject(new Error('SEMUA_GAGAL'));
      var it = list[i++];
      return fn(it).catch(function () { return next(); });
    }
    return next();
  }

  /* ---------- transaksi asli (untuk footprint) — khusus BTCUSD ----------
     Sumber: OKX → Coinbase → Kraken (yang menjawab duluan dipakai).
     Yang didapat hanya transaksi TERAKHIR dari bursa, jadi footprint hanya
     tergambar di kolom-kolom terakhir. Itu batas nyata, bukan bug. */
  var TRADE_TRIES = [
    { id: 'OKX', url: function () { return 'https://www.okx.com/api/v5/market/history-trades?instId=BTC-USDT&limit=500'; },
      parse: function (j) {
        return (j.data || []).map(function (t) {
          return { t: +t.ts, p: +t.px, q: +t.sz, side: t.side === 'buy' ? 'buy' : 'sell' };
        });
      } },
    { id: 'Coinbase', url: function () { return 'https://api.exchange.coinbase.com/products/BTC-USD/trades'; },
      parse: function (j) {
        return (j || []).map(function (t) {
          return { t: Date.parse(t.time), p: +t.price, q: +t.size, side: t.side === 'buy' ? 'buy' : 'sell' };
        });
      } },
    { id: 'Kraken', url: function () { return 'https://api.kraken.com/0/public/Trades?pair=XBTUSD&count=500'; },
      parse: function (j) {
        var r = (j.result || {}).XXBTZUSD || [];
        return r.map(function (t) {
          return { t: Math.round(+t[2] * 1000), p: +t[0], q: +t[1], side: t[3] === 'b' ? 'buy' : 'sell' };
        });
      } }
  ];

  function loadTrades() {
    var d = symDef(S.sym);
    if (!d.binance) return Promise.resolve();
    /* ambil DARI BEBERAPA BURSA sekaligus lalu gabung — satu bursa biasanya hanya
       memberi 300–1000 transaksi terakhir, kurang untuk mengisi sel footprint. */
    var tried = [];
    var jobs = TRADE_TRIES.map(function (p) {
      return fetch(p.url(), { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        var arr = p.parse(j).filter(function (x) { return isFinite(x.t) && isFinite(x.p) && isFinite(x.q) && x.q > 0; });
        if (!arr.length) throw new Error('kosong');
        tried.push(p.id);
        return arr;
      }).catch(function () { return []; });
    });
    return Promise.all(jobs).then(function (lists) {
      var all = [], seen = {};
      lists.forEach(function (arr) {
        arr.forEach(function (x) {
          var k = x.t + '|' + x.p + '|' + x.q;
          if (seen[k]) return;
          seen[k] = 1; all.push(x);
        });
      });
      if (!all.length) { S.trades = null; S.tradeSrc = ''; return; }
      all.sort(function (a, b) { return a.t - b.t; });
      S.trades = all.slice(-2500);
      S.tradeSrc = tried.join('+');
      S.tradesAt = Date.now();
    }).catch(function () { S.trades = null; S.tradeSrc = ''; });
  }

  function loadReal() {
    var d = symDef(S.sym);
    if (!d.binance) { S.real = null; S.realErr = ''; paintStatus(); return Promise.resolve(); }
    var tf = tfDef(S.tf);
    var out = { bids: [], asks: [], srcDepth: '', vol: null, delta: null, srcVol: '', at: Date.now() };

    var pDepth = tryEach(DEPTH_TRIES, function (p) {
      return fetch(p.url(tf), { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        var o = p.parse(j);
        if (!o.bids.length && !o.asks.length) throw new Error('kosong');
        out.bids = o.bids; out.asks = o.asks; out.srcDepth = p.id;
      });
    }).catch(function () { out.srcDepth = ''; });

    /* volume: Binance (punya delta taker asli) → OKX → Coinbase */
    var pVol = fetch('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=' + tf.bin + '&limit=400', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (kl) {
        var vol = {}, delta = {};
        kl.forEach(function (k) { var t = +k[0], v = +k[5], tb = +k[9]; vol[t] = v; delta[t] = 2 * tb - v; });
        out.vol = vol; out.delta = delta; out.srcVol = 'Binance';
        return true;
      })
      .catch(function () {
        return fetch('https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=' + (OKX_BAR[S.tf] || '5m') + '&limit=300', { cache: 'no-store' })
          .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .then(function (j) {
            var vol = {};
            (j.data || []).forEach(function (k) { vol[+k[0]] = +k[5]; });
            out.vol = vol; out.srcVol = 'OKX';
            return true;
          })
          .catch(function () {
            return fetch('https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=' + (CB_SEC[S.tf] || 300), { cache: 'no-store' })
              .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
              .then(function (arr) {
                var vol = {};
                (arr || []).forEach(function (k) { vol = vol; vol[k[0] * 1000] = +k[5]; });
                out.vol = vol; out.srcVol = 'Coinbase';
                return true;
              });
          });
      })
      .catch(function () { out.srcVol = ''; });

    return Promise.all([pDepth, pVol, loadTrades()]).then(function () {
      if (!out.srcDepth && !out.srcVol) {
        S.real = null;
        S.realErr = T('sumber order book tidak menjawab', 'order-book source unavailable');
      } else {
        S.real = out; S.realErr = '';
      }
      draw(); paintStatus();
    });
  }

  /* ---------- indikator ---------- */
  function ema(vals, n) {
    var k = 2 / (n + 1), out = [], prev = null, sum = 0;
    for (var i = 0; i < vals.length; i++) {
      if (prev === null) { sum += vals[i]; if (i === n - 1) { prev = sum / n; out[i] = prev; } else out[i] = null; }
      else { prev = vals[i] * k + prev * (1 - k); out[i] = prev; }
    }
    return out;
  }
  function atrAt(bars, i, n) {
    n = n || 14; if (i < n + 1) return null;
    var s = 0;
    for (var j = i - n + 1; j <= i; j++) {
      var b = bars[j], p = bars[j - 1];
      s += Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close));
    }
    return s / n;
  }
  /* bobot aktivitas per candle: 0..1 — estimasi, bukan volume asli */
  function activity(bars, i) {
    var a = atrAt(bars, i, 14); if (!a) return 0.5;
    var body = Math.abs(bars[i].close - bars[i].open), range = bars[i].high - bars[i].low;
    var wick = Math.max(0, range - body);
    return Math.min(1, (0.35 * body + 0.65 * wick) / a + 0.15);
  }
  /* volume per bar: ASLI kalau BTC & Binance menjawab, selain itu estimasi dari aktivitas */
  function volAt(i) {
    var b = S.bars[i];
    if (S.real && S.real.vol) {
      var v = S.real.vol[b.time];
      if (v != null) return { v: v, real: true };
    }
    return { v: activity(S.bars, i) , real: false };
  }
  /* delta taker per bar: ASLI untuk BTC, selain itu estimasi dari posisi close di range */
  function deltaAt(i) {
    var b = S.bars[i];
    if (S.real && S.real.delta) {
      var d = S.real.delta[b.time];
      if (d != null) return { d: d, real: true };
    }
    var range = b.high - b.low || 1;
    var pos = ((b.close - b.low) / range) * 2 - 1;      /* -1..1 */
    return { d: pos * activity(S.bars, i), real: false };
  }
  function vwapSeries(bars, from) {
    var out = [], pv = 0, vv = 0;
    for (var i = 0; i < bars.length; i++) {
      if (i < from) { out[i] = null; continue; }
      var b = bars[i], tp = (b.high + b.low + b.close) / 3;
      var w = S.real && S.real.vol && S.real.vol[b.time] != null ? S.real.vol[b.time] : Math.max(1e-6, activity(bars, i));
      pv+= tp * w; vv += w;
      out[i] = pv / vv;
    }
    return out;
  }

  /* ---------- gambar ---------- */
  function px(n, dg) { return Number(n).toFixed(dg == null ? 2 : dg); }
  function el(id) { return $(id); }

  function draw() {
    var cv = el('lvcChart');
    if (!cv) return;
    var box = cv.parentNode.getBoundingClientRect();
    var dpr = Math.min(2.5, window.devicePixelRatio || 1);
    var W = Math.max(240, Math.round(box.width)), H = Math.max(220, Math.round(box.height));
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    var g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);

    var bars = S.bars;
    if (!bars.length) { drawEmpty(g, W, H); return; }

    /* v167 — sumbu harga dikembalikan: Bang minta angka harga terbaca lengkap.
       Ladder di kanan tetap ada, tapi isinya keterangan sisi (bid/ask), bukan satu-satunya harga. */
    var padR = 60, padL = 8, padT = 8, padB = 18;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var end = Math.max(20, bars.length - Math.max(0, S.offset));
    var start = Math.max(0, end - Math.max(8, S.zoom));
    var vis = bars.slice(start, end);
    if (!vis.length) { drawEmpty(g, W, H); return; }

    var hi = -Infinity, lo = Infinity;
    for (var i = 0; i < vis.length; i++) { if (vis[i].high > hi) hi = vis[i].high; if (vis[i].low < lo) lo = vis[i].low; }
    var pad = (hi - lo) * 0.08 || 1; hi += pad; lo -= pad;
    var yOf = function (p) { return padT + (hi - p) / (hi - lo) * plotH; };
    var xOf = function (k) { return padL + (k + 0.5) * (plotW / vis.length); };
    var bw = Math.max(1.5, (plotW / vis.length) * 0.62);

    /* ---- 1. HEAT: sel zona jual / zona beli ----
       Aturan sisi mengikuti Bookmap: SEMUA level DI ATAS harga terakhir = zona JUAL (ask,
       oranye-merah), SEMUA level DI BAWAH harga terakhir = zona BELI (bid, hijau-biru).
       Makin pekat = makin banyak/besar order yang menunggu di level itu. */
    var lastCloseForZones = vis[vis.length - 1].close;
    if (S.ind.heat) {
      var ROWS = 56;
      var grid = [];
      for (var r = 0; r < ROWS; r++) grid.push(new Float32Array(vis.length));
      var maxW = 0;
      for (var c = 0; c < vis.length; c++) {
        var b = vis[c], w0 = activity(bars, start + c);
        var bLow = Math.floor((b.low - lo) / (hi - lo) * ROWS), bHigh = Math.ceil((b.high - lo) / (hi - lo) * ROWS);
        if (bHigh < bLow) { var t2 = bLow; bLow = bHigh; bHigh = t2; }
        var span = Math.max(1, bHigh - bLow);
        var age = (vis.length - 1 - c) / vis.length;                 /* 0 baru → 1 lama */
        var decay = 1 - 0.55 * age;
        /* halo ±2 baris: meniru "glow" bookmap supaya band likuiditas terbaca,
           bukan cuma garis tipis setinggi satu candle */
        for (var r2 = bLow - 2; r2 <= bHigh + 2; r2++) {
          if (r2 < 0 || r2 >= ROWS) continue;
          var halo = (r2 < bLow || r2 > bHigh) ? (Math.min(Math.abs(r2 - bLow), Math.abs(r2 - bHigh)) === 1 ? 0.45 : 0.2) : 1;
          var val = w0 * decay * halo / span;
          if (val > grid[r2][c]) grid[r2][c] = val;
          if (grid[r2][c] > maxW) maxW = grid[r2][c];
        }
      }
      var rowH = plotH / ROWS;
      /* normalisasi per kolom (per candle) + akar pangkat supaya sel "hangat" tetap kelihatan
         walau satu candle punya level yang jauh lebih padat — ini yang membuat band bookmap
         terbaca tebal di level tempat harga berhenti. */
      var colMax = new Float32Array(vis.length);
      for (var cm = 0; cm < vis.length; cm++) {
        var mx = 0;
        for (var rm = 0; rm < ROWS; rm++) if (grid[rm][cm] > mx) mx = grid[rm][cm];
        colMax[cm] = mx || 1;
      }
      for (var c2 = 0; c2 < vis.length; c2++) {
        for (var r3 = 0; r3 < ROWS; r3++) {
          var w = grid[r3][c2];
          if (!w) continue;
          var rel = w / colMax[c2];
          var a = Math.min(0.94, 0.16 + Math.pow(rel, 0.5) * 0.82);
          if (a < 0.05) continue;
          /* sisi = posisi harga level ini terhadap harga terakhir → zona jual / zona beli */
          var levelPrice = lo + (hi - lo) * ((r3 + 0.5) / ROWS);
          var col = levelPrice > lastCloseForZones ? '235,96,52' : '24,160,132';
          g.fillStyle = 'rgba(' + col + ',' + a.toFixed(3) + ')';
          g.fillRect(padL + c2 * (plotW / vis.length), padT + (ROWS - 1 - r3) * rowH, plotW / vis.length + 0.6, rowH + 0.4);
        }
      }
    }

    if (S.ind.heat) {
      var yZone = yOf(lastCloseForZones);
      var tagJ = T('ZONA JUAL (ask)', 'SELL ZONE (ask)'), tagB = T('ZONA BELI (bid)', 'BUY ZONE (bid)');
      g.font = '800 8.5px system-ui,Arial';
      var wJ = g.measureText(tagJ).width + 8, wB = g.measureText(tagB).width + 8;
      if (yZone - 22 > padT) {
        g.fillStyle = 'rgba(235,96,52,.16)'; g.fillRect(padL, padT, wJ, 13);
        g.fillStyle = '#a8391a'; g.fillText(tagJ, padL + 4, padT + 10);
      }
      if (yZone + 18 < padT + plotH) {
        g.fillStyle = 'rgba(24,160,132,.16)'; g.fillRect(padL, padT + plotH - 13, wB, 13);
        g.fillStyle = '#0b6b57'; g.fillText(tagB, padL + 4, padT + plotH - 3.5);
      }
    }

    /* ---- 2. candle ---- */
    for (var k = 0; k < vis.length; k++) {
      var bb = vis[k], up = bb.close >= bb.open;
      var x = xOf(k);
      g.strokeStyle = up ? '#0f9d63' : '#d93a3a';
      g.fillStyle = up ? '#17b877' : '#e04b4b';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(Math.round(x) + 0.5, yOf(bb.high)); g.lineTo(Math.round(x) + 0.5, yOf(bb.low)); g.stroke();
      var y1 = yOf(Math.max(bb.open, bb.close)), y2 = yOf(Math.min(bb.open, bb.close));
      g.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    }

    /* ---- 2b. FOOTPRINT: angka transaksi per sel (khusus BTC, data transaksi bursa asli) ---- */
    if (S.ind.foot) {
      var colWf = plotW / vis.length;
      var ROWF = 22;                                  /* grid kasar untuk angka, biar tidak bertumpuk */
      if (!S.trades || !S.trades.length) {
        /* tidak ada data transaksi (XAU/US100) → jangan mengarang angka */
      } else if (colWf < 16) {
        /* kolom terlalu sempit untuk angka → beri petunjuk, jangan dipaksa (biar tidak jadi noda) */
        g.font = '700 9px system-ui,Arial';
        var hint = T('cubit untuk lihat angka footprint', 'pinch in for footprint numbers');
        var hw = g.measureText(hint).width + 10;
        g.fillStyle = 'rgba(255,255,255,.85)';
        g.fillRect(padL + plotW - hw - 4, padT + plotH - 17, hw, 13);
        g.fillStyle = 'rgba(18,56,95,.75)';
        g.fillText(hint, padL + plotW - hw + 1, padT + plotH - 7.5);
      } else {
        var cellMap = {};
        var tcols = {};
        for (var ti = 0; ti < S.trades.length; ti++) {
          var tr = S.trades[ti];
          if (tr.t < vis[0].time || tr.t > vis[vis.length - 1].time + tfDef(S.tf).ms) continue;
          /* cari kolom (candle) yang memuat waktu transaksi */
          var colIdx = -1;
          for (var ci = 0; ci < vis.length; ci++) {
            if (tr.t >= vis[ci].time && tr.t < vis[ci].time + tfDef(S.tf).ms) { colIdx = ci; break; }
          }
          if (colIdx < 0) continue;
          if (tr.p < lo || tr.p > hi) continue;
          var row = Math.floor((tr.p - lo) / (hi - lo) * ROWF);
          if (row < 0 || row >= ROWF) continue;
          var key = colIdx + ':' + row;
          if (!cellMap[key]) cellMap[key] = { b: 0, s: 0 };
          if (tr.side === 'buy') cellMap[key].b += tr.q; else cellMap[key].s += tr.q;
          tcols[colIdx] = (tcols[colIdx] || 0) + tr.q;
        }
        S.footCells = Object.keys(cellMap).length;   /* untuk diagnosa/uji */
        g.font = '800 7px ui-monospace,SFMono-Regular,Menlo,monospace';
        g.textAlign = 'center';
        var colW2 = plotW / vis.length, rowHf = plotH / ROWF;
        Object.keys(cellMap).forEach(function (key2) {
          var parts = key2.split(':'), ci2 = +parts[0], row2 = +parts[1];
          var v = cellMap[key2];
          var vol = v.b + v.s;
          if (vol <= 0) return;
          /* format ringkas supaya muat di sel sempit: 1.2k / 340 / 12 / 1.4 / .42 */
          var txt = vol >= 1000 ? (vol / 1000).toFixed(1) + 'k'
            : vol >= 100 ? String(Math.round(vol))
            : vol >= 10 ? String(Math.round(vol))
            : vol >= 1 ? vol.toFixed(1)
            : vol.toFixed(2).replace(/^0/, '');
          var x2 = padL + ci2 * colW2 + colW2 / 2;
          var y2 = padT + (ROWF - 1 - row2) * rowHf + rowHf / 2 + 3;
          /* latar tipis supaya angka tetap terbaca di atas heat/candle */
          var tw = g.measureText(txt).width;
          g.fillStyle = 'rgba(255,255,255,.92)';
          g.fillRect(x2 - tw / 2 - 1, y2 - 6.5, tw + 2, 9);
          g.fillStyle = v.b > v.s ? '#0b6b4f' : '#a33018';
          g.fillText(txt, x2, y2);
        });
        g.textAlign = 'start';
        g.font = '700 8px system-ui,Arial';
        var fcap = 'FOOT · ' + (S.tradeSrc || '') + ' · ' + S.trades.length;
        var fw = g.measureText(fcap).width + 8;
        g.fillStyle = 'rgba(255,255,255,.86)';
        g.fillRect(W - padR - fw - 2, padT + 15, fw, 12);
        g.fillStyle = 'rgba(18,56,95,.7)';
        g.fillText(fcap, W - padR - fw + 2, padT + 24);
      }
    }

    /* ---- 3. EMA + VWAP ---- */
    if (S.ind.ema) {
      var closes = bars.map(function (b) { return b.close; });
      [[20, '#111418'], [50, '#8A919B'], [200, '#B45309']].forEach(function (pair) {
        var arr = ema(closes, pair[0]);
        g.strokeStyle = pair[1]; g.lineWidth = 1.4; g.beginPath();
        var started = false;
        for (var k2 = 0; k2 < vis.length; k2++) {
          var v = arr[start + k2]; if (v == null) continue;
          var xx = xOf(k2), yy = yOf(v);
          if (!started) { g.moveTo(xx, yy); started = true; } else g.lineTo(xx, yy);
        }
        g.stroke();
      });
    }
    if (S.ind.vwap) {
      var vw = vwapSeries(bars, start);
      g.strokeStyle = '#0A0B0D'; g.lineWidth = 1.4; g.setLineDash([5, 3]); g.beginPath();
      var st = false;
      for (var k3 = 0; k3 < vis.length; k3++) {
        var v2 = vw[start + k3]; if (v2 == null) continue;
        var x3 = xOf(k3), y3 = yOf(v2);
        if (!st) { g.moveTo(x3, y3); st = true; } else g.lineTo(x3, y3);
      }
      g.stroke();
      var lastVw = vw[bars.length - 1];
      if (lastVw != null) {
        g.fillStyle = '#3F4753'; g.font = '600 10px system-ui,Arial';
        g.fillText('VWAP ' + px(lastVw, symDef(S.sym).digits), padL + 4, Math.max(10, yOf(lastVw) - 3));
      }
      g.setLineDash([]);
    }

    /* ---- 4. kolom kanan: tebal order per level, dibagi zona jual / zona beli ---- */
    var prof = new Float32Array(64);
    for (var c4 = 0; c4 < vis.length; c4++) {
      var b4 = vis[c4];
      var rl = Math.floor((b4.low - lo) / (hi - lo) * 64), rh = Math.ceil((b4.high - lo) / (hi - lo) * 64);
      for (var rr = Math.max(0, rl); rr <= Math.min(63, rh); rr++) prof[rr] += activity(bars, start + c4);
    }
    /* BTC: kalau ada order book asli, tebal bar = jumlah order nyata (bukan estimasi) */
    var depthQty = null;
    if (S.real && (S.real.bids.length || S.real.asks.length)) {
      depthQty = new Float32Array(64);
      var all0 = S.real.bids.concat(S.real.asks);
      var gapCheck = S.real.bids.reduce(function (m, o) { return Math.max(m, o.p); }, 0);
      var px0 = S.bars.length ? S.bars[S.bars.length - 1].close : 0;
      var dekat = gapCheck && px0 ? Math.abs(gapCheck - px0) / gapCheck <= 0.01 : false;
      if (dekat) {
        all0.forEach(function (o) {
          if (o.p < lo || o.p > hi) return;
          var idx = Math.floor((o.p - lo) / (hi - lo) * 64);
          if (idx >= 0 && idx < 64) depthQty[idx] += o.q;
        });
      } else { depthQty = null; }   /* harga feed beda jauh → jangan digambar (bisa menyesatkan) */
    }
    var srcArr = depthQty || prof;
    depthQtyNow = depthQty;
    var pmax = 0; for (var q = 0; q < 64; q++) if (srcArr[q] > pmax) pmax = srcArr[q];
    var profW = 46, rowH2 = plotH / 64;
    for (var q2 = 0; q2 < 64; q2++) {
      var wv = srcArr[q2]; if (!wv || !pmax) continue;
      var len = (wv / pmax) * profW;
      var yy2 = padT + (64 - 1 - q2) * rowH2;
      var lvl = lo + (hi - lo) * ((q2 + 0.5) / 64);
      g.fillStyle = lvl > lastCloseForZones ? 'rgba(235,96,52,.42)' : 'rgba(24,160,132,.42)';
      g.fillRect(W - padR - len, yy2, len, rowH2 + 0.4);
    }

    /* ---- 4b. WALL: level dengan order terbesar di kolom kanan ---- */
    if (S.ind.heat && pmax > 0) {
      var wallRow = 0, wallVal = 0;
      for (var wr = 0; wr < 64; wr++) { if (srcArr[wr] > wallVal) { wallVal = srcArr[wr]; wallRow = wr; } }
      var wallPrice = lo + (hi - lo) * ((wallRow + 0.5) / 64);
      var wallY = yOf(wallPrice);
      if (wallVal > 0 && wallY > padT + 8 && wallY < padT + plotH - 8) {
        var wallIsAsk = wallPrice > lastCloseForZones;
        g.strokeStyle = wallIsAsk ? 'rgba(200,60,20,.85)' : 'rgba(10,120,95,.85)';
        g.setLineDash([2, 3]); g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(padL + plotW * 0.55, wallY); g.lineTo(W - padR, wallY); g.stroke();
        g.setLineDash([]);
        var lbl = 'WALL ' + px(wallPrice, symDef(S.sym).digits) + (depthQty ? '' : ' *');
        g.font = '800 8.5px system-ui,Arial';
        var lw = g.measureText(lbl).width + 8;
        g.fillStyle = wallIsAsk ? 'rgba(200,60,20,.92)' : 'rgba(10,120,95,.92)';
        g.fillRect(padL + 2, wallY - 7, lw, 13);
        g.fillStyle = '#fff'; g.fillText(lbl, padL + 6, wallY + 2.5);
      }
    }

    /* ---- 4c. RENCANA ENTRY: zona, entry, SL, TP1 ---- */
    var plan = computePlan(srcArr, 64, lo, hi);
    if (plan) {
      var bandTop = yOf(Math.min(plan.zone.top, hi)), bandBot = yOf(Math.max(plan.zone.bottom, lo));
      if (bandBot > bandTop) {
        g.fillStyle = plan.side === 'BUY' ? 'rgba(15,157,99,.14)' : 'rgba(217,58,58,.14)';
        g.fillRect(padL, bandTop, plotW, bandBot - bandTop);
        g.strokeStyle = plan.side === 'BUY' ? 'rgba(15,157,99,.55)' : 'rgba(217,58,58,.55)';
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(padL, bandTop); g.lineTo(padL + plotW, bandTop); g.stroke();
        g.beginPath(); g.moveTo(padL, bandBot); g.lineTo(padL + plotW, bandBot); g.stroke();
      }
      var drawLvl = function (price, color, label, dashed) {
        if (price < lo || price > hi) return;
        var y = yOf(price);
        g.strokeStyle = color; g.lineWidth = 1.4;
        if (dashed) g.setLineDash([5, 4]);
        g.beginPath(); g.moveTo(padL, y); g.lineTo(padL + plotW, y); g.stroke();
        g.setLineDash([]);
        g.font = '800 8px system-ui,Arial';
        var tw = g.measureText(label).width + 8;
        g.fillStyle = color;
        g.fillRect(padL + plotW - tw - 2, y - 6.5, tw, 12);
        g.fillStyle = '#fff';
        g.fillText(label, padL + plotW - tw + 2, y + 2.5);
      };
      drawLvl(plan.entry, plan.side === 'BUY' ? '#0f9d63' : '#d93a3a',
        (plan.side === 'BUY' ? T('ENTRY BELI ', 'BUY ENTRY ') : T('ENTRY JUAL ', 'SELL ENTRY ')) + px(plan.entry, symDef(S.sym).digits), false);
      drawLvl(plan.sl, '#b32020', 'SL ' + px(plan.sl, symDef(S.sym).digits), true);
      drawLvl(plan.tp1, '#0b6b57', 'TP1 ' + px(plan.tp1, symDef(S.sym).digits), true);
    }
    S.plan = plan;
    renderPlan(plan);

    /* ---- 5. sumbu harga + harga terakhir ---- */
    var lastBar = vis[vis.length - 1];
    var yLastBar = yOf(lastBar.close);
    g.font = '600 9.5px ui-monospace,SFMono-Regular,Menlo,monospace';
    var steps = 5;
    for (var s2 = 0; s2 <= steps; s2++) {
      var p2 = lo + (hi - lo) * (s2 / steps), y4 = yOf(p2);
      g.strokeStyle = 'rgba(10,11,13,.07)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(padL, y4); g.lineTo(W - padR, y4); g.stroke();
      /* jangan tulis label yang bertabrakan dengan badge harga terakhir */
      if (Math.abs(y4 - yLastBar) > 9 && y4 < padT + plotH - 10) {
        g.fillStyle = '#6B7280';
        g.fillText(px(p2, symDef(S.sym).digits), W - padR + 4, y4 + 3.5);
      }
    }
    g.strokeStyle = 'rgba(10,11,13,.45)'; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(padL, yLastBar); g.lineTo(W - padR, yLastBar); g.stroke(); g.setLineDash([]);
    g.fillStyle = lastBar.close >= lastBar.open ? '#0f9d63' : '#d93a3a';
    g.fillRect(W - padR + 1, yLastBar - 8, padR - 3, 16);
    g.fillStyle = '#fff'; g.font = '700 10px ui-monospace,SFMono-Regular,Menlo,monospace';
    g.fillText(px(lastBar.close, symDef(S.sym).digits), W - padR + 4, yLastBar + 4);

    /* ---- 6. label waktu ---- */
    g.fillStyle = '#8A919B'; g.font = '500 9px system-ui,Arial';
    var perCol = plotW / vis.length;
    var minGap = 52;                                  /* jangan sampai label saling menimpa */
    var tickEvery = Math.max(1, Math.ceil(minGap / Math.max(0.001, perCol)));
    var lastTx = -999;
    for (var k5 = 0; k5 < vis.length; k5 += tickEvery) {
      var t3 = new Date(vis[k5].time);
      var hh = ('0' + t3.getHours()).slice(-2), mm = ('0' + t3.getMinutes()).slice(-2);
      var tx = Math.min(W - padR - 26, xOf(k5) - 10);
      if (tx > padL - 2 && tx - lastTx >= minGap) { g.fillText(hh + ':' + mm, tx, H - 5); lastTx = tx; }
    }

    drawPanels();
    drawLadder();
  }

  /* ===========================================================================
     RENCANA ENTRY — menerjemahkan peta likuiditas jadi area acuan entry.
     Aturan yang dipakai (sama dengan mesin sinyal aplikasi):
       - Entry di tepi zona likuiditas (wall), bukan mengejar harga.
       - SL di balik tepi jauh zona + buffer 0,6 × ATR(M5), maksimum 100 pip.
       - TP1 = 5 × jarak SL (R:R 1:5).
       - Batal kalau candle tutup melewati zona.
     Ini ACUAN, bukan jaminan. Tidak ada order otomatis.
     ======================================================================== */
  function atrNow() {
    var i = S.bars.length - 1;
    var a = atrAt(S.bars, i, 14);
    return a || 0;
  }

  function computePlan(profArr, rows, lo, hi) {
    var bars = S.bars;
    if (!bars.length) return null;
    var price = bars[bars.length - 1].close;
    var d = symDef(S.sym), pip = d.pip;
    var cap = 100;                                     /* batas SL aplikasi (pip) */
    var atr = atrNow();
    var step = (hi - lo) / rows;

    /* cari puncak likuiditas terkuat di bawah & di atas harga */
    var bestBelow = -1, bestBelowVal = 0, bestAbove = -1, bestAboveVal = 0;
    for (var r = 0; r < rows; r++) {
      var lvl = lo + step * (r + 0.5);
      var v = profArr[r] || 0;
      if (!v) continue;
      if (lvl < price && v > bestBelowVal) { bestBelowVal = v; bestBelow = r; }
      if (lvl > price && v > bestAboveVal) { bestAboveVal = v; bestAbove = r; }
    }
    if (bestBelow < 0 && bestAbove < 0) return null;

    var zoneOf = function (row) {
      var top = lo + step * (row + 1), bot = lo + step * row;
      return { top: top, bottom: bot, mid: (top + bot) / 2 };
    };

    /* arah: EMA20 vs EMA200 + posisi terhadap VWAP */
    var closes = bars.map(function (b) { return b.close; });
    var e20 = ema(closes, 20), e200 = ema(closes, 200);
    var vwapArr = vwapSeries(bars, Math.max(0, bars.length - 200));
    var last = bars.length - 1;
    var upTrend = e20[last] != null && e200[last] != null ? e20[last] > e200[last] : null;
    var aboveVwap = vwapArr[last] != null ? price > vwapArr[last] : null;
    var bias = upTrend === null ? 'NETRAL' : (upTrend && aboveVwap !== false) ? 'NAIK' : (!upTrend && aboveVwap !== true) ? 'TURUN' : 'CAMPUR';

    /* sisi yang diutamakan: tren naik → beli di zona bawah; tren turun → jual di zona atas */
    var side = bias === 'NAIK' ? 'BUY' : bias === 'TURUN' ? 'SELL' : (bestBelow >= 0 && bestAbove >= 0
      ? (Math.abs(zoneOf(bestBelow).mid - price) <= Math.abs(zoneOf(bestAbove).mid - price) ? 'BUY' : 'SELL')
      : (bestBelow >= 0 ? 'BUY' : 'SELL'));

    var row = side === 'BUY' ? bestBelow : bestAbove;
    if (row < 0) { side = side === 'BUY' ? 'SELL' : 'BUY'; row = side === 'BUY' ? bestBelow : bestAbove; }
    if (row < 0) return null;

    var z = zoneOf(row);
    var entry = side === 'BUY' ? z.top : z.bottom;     /* masuk dari tepi zona yang lebih dekat harga */
    var buffer = Math.max(2 * pip, 0.6 * atr);
    var sl = side === 'BUY' ? z.bottom - buffer : z.top + buffer;
    var slPips = Math.abs(entry - sl) / pip;
    var capped = slPips > cap;
    if (capped) slPips = cap;
    var tp1 = side === 'BUY' ? entry + 5 * Math.abs(entry - sl) : entry - 5 * Math.abs(entry - sl);
    var distPips = Math.abs(price - entry) / pip;

    return {
      side: side, bias: bias, price: price,
      zone: { top: z.top, bottom: z.bottom },
      entry: entry, sl: sl, tp1: tp1,
      slPips: Math.round(slPips), capped: capped,
      distPips: Math.round(distPips),
      atr: atr, pip: pip,
      otherSide: side === 'BUY'
        ? (bestAbove >= 0 ? zoneOf(bestAbove) : null)
        : (bestBelow >= 0 ? zoneOf(bestBelow) : null)
    };
  }

  var planSig = '';
  var depthQtyNow = null;
  function renderPlan(plan) {
    var box = el('lvcPlan');
    if (!box) return;
    if (!plan) { box.innerHTML = '<div class="lvc-plan-empty">' + T('Belum ada data untuk rencana entry', 'No data for an entry plan yet') + '</div>'; return; }
    var sig = [plan.side, plan.entry.toFixed(2), plan.sl.toFixed(2), plan.tp1.toFixed(2), plan.distPips, plan.bias, plan.capped, !!depthQtyNow].join('|');
    if (sig === planSig) return;
    planSig = sig;
    var d = symDef(S.sym);
    var buy = plan.side === 'BUY';
    var rows = [
      ['Entry', px(plan.entry, d.digits)],
      ['SL', px(plan.sl, d.digits) + ' (' + plan.slPips + ' pip)'],
      ['TP1', px(plan.tp1, d.digits) + ' (1:5)'],
      [T('Jarak dari harga', 'Distance from price'), plan.distPips + ' pip']
    ];
    box.className = 'lvc-plan ' + (buy ? 'buy' : 'sell');
    box.innerHTML =
      '<div class="lvc-plan-head">' +
        '<b>' + (buy ? T('RENCANA BELI', 'BUY PLAN') : T('RENCANA JUAL', 'SELL PLAN')) + '</b>' +
        '<span>' + T('struktur ', 'structure ') + plan.bias + '</span>' +
      '</div>' +
      '<div class="lvc-plan-zone">' + T('Zona acuan', 'Reference zone') + ': <b>' + px(plan.zone.bottom, d.digits) + ' – ' + px(plan.zone.top, d.digits) + '</b>'
        + (depthQtyNow ? '' : ' <i style="color:#8a5a00">(' + T('estimasi candle', 'candle estimate') + ')</i>') + '</div>' +
      '<div class="lvc-plan-grid">' + rows.map(function (r) {
        return '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>';
      }).join('') + '</div>' +
      (plan.distPips > 60 ? '<div class="lvc-plan-wait">' + T('Harga masih ' + plan.distPips + ' pip dari zona — tunggu harga masuk, jangan mengejar.', 'Price is still ' + plan.distPips + ' pips away — wait for it, do not chase.') + '</div>' : '') +
      '<div class="lvc-plan-note">' +
        (plan.capped
          ? T('SL melewati batas 100 pip — rencana ini TIDAK diambil, tunggu setup lain.', 'SL exceeds the 100-pip cap — skip this plan, wait for another setup.')
          : (buy
            ? T('Berlaku kalau harga turun masuk zona lalu ada candle menolak naik. Batal kalau candle M5 tutup di bawah SL.', 'Valid if price drops into the zone and a candle rejects upward. Cancel if an M5 candle closes below SL.')
            : T('Berlaku kalau harga naik masuk zona lalu ada candle menolak turun. Batal kalau candle M5 tutup di atas SL.', 'Valid if price rises into the zone and a candle rejects downward. Cancel if an M5 candle closes above SL.'))) +
        ' ' + T('Acuan saja, bukan jaminan.', 'Reference only, not a guarantee.') +
      '</div>' +
      (plan.otherSide ? '<div class="lvc-plan-other">' + T('Zona lawan terdekat', 'Nearest opposite zone') + ': ' + px(plan.otherSide.bottom, d.digits) + ' – ' + px(plan.otherSide.top, d.digits) + '</div>' : '');
  }

  function drawEmpty(g, W, H) {
    g.fillStyle = '#9AA1AB'; g.font = '600 12px system-ui,Arial';
    var msg = S.loading ? T('Memuat candle…', 'Loading candles…') : (S.err || T('Belum ada data', 'No data yet'));
    g.fillText(msg, 14, H / 2);
  }

  /* ---- panel bawah: volume + CVD ---- */
  function drawPanels() {
    var cv = el('lvcPanels');
    if (!cv) return;
    var box = cv.parentNode.getBoundingClientRect();
    var dpr = Math.min(2.5, window.devicePixelRatio || 1);
    var W = Math.max(240, Math.round(box.width)), H = Math.max(50, Math.round(box.height));
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    var g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
    var bars = S.bars;
    if (!bars.length) return;

    var padR = 40, padL = 8;
    var plotW = W - padL - padR;
    var end = Math.max(20, bars.length - Math.max(0, S.offset));
    var start = Math.max(0, end - Math.max(20, S.zoom));
    var n = end - start;
    if (n <= 0) return;
    var colW = plotW / n;
    var showCvd = S.ind.cvd, showVol = S.ind.vol;
    var volH = showVol ? (showCvd ? H * 0.42 : H - 14) : 0;
    var cvdTop = volH + 2, cvdH = H - cvdTop - 12;

    if (showVol) {
      var vmax = 0, vv = [];
      for (var i = start; i < end; i++) { var o = volAt(i); vv.push(o); if (o.v > vmax) vmax = o.v; }
      for (var k = 0; k < vv.length; k++) {
        var b = bars[start + k];
        var hgt = vmax ? (vv[k].v / vmax) * (volH - 2) : 0;
        g.fillStyle = vv[k].real ? (b.close >= b.open ? 'rgba(15,157,99,.85)' : 'rgba(217,58,58,.85)')
                                 : (b.close >= b.open ? 'rgba(15,157,99,.42)' : 'rgba(217,58,58,.42)');
        g.fillRect(padL + k * colW, volH - hgt, Math.max(1, colW * 0.7), hgt);
      }
      g.fillStyle = '#6B7280'; g.font = '600 9px system-ui,Arial';
      g.fillText(S.real && S.real.vol ? ('VOLUME · ' + (S.real.srcVol || '') + ' ASLI') : T('VOLUME · estimasi candle', 'VOLUME · candle estimate'), padL + 2, 10);
    }

    if (showCvd) {
      var cum = 0, series = [], dmax = 1;
      for (var j = start; j < end; j++) { cum += deltaAt(j).d; series.push(cum); if (Math.abs(cum) > dmax) dmax = Math.abs(cum); }
      var zeroY = cvdTop + cvdH / 2;
      g.strokeStyle = 'rgba(10,11,13,.12)'; g.beginPath(); g.moveTo(padL, zeroY); g.lineTo(W - padR, zeroY); g.stroke();
      g.strokeStyle = '#3F4753'; g.lineWidth = 1.6; g.beginPath();
      for (var m = 0; m < series.length; m++) {
        var xx = padL + m * colW + colW / 2, yy = zeroY - (series[m] / dmax) * (cvdH / 2 - 2);
        if (m === 0) g.moveTo(xx, yy); else g.lineTo(xx, yy);
      }
      g.stroke();
      g.fillStyle = '#6B7280'; g.font = '600 9px system-ui,Arial';
      g.fillText(S.real && S.real.delta ? ('CVD · delta taker ' + (S.real.srcVol || '') + ' ASLI')
                                        : T('CVD · estimasi dari candle', 'CVD · candle estimate'), padL + 2, cvdTop + 9);
    }
  }

  /* ---- ladder kanan (HTML) ----
     BTC: baris = order book ASLI (bid hijau / ask merah, tebal = jumlah kontrak).
     Selain BTC: baris = estimasi dari sebaran candle, label di status menjelaskan. */
  function drawLadder() {
    var host = el('lvcLadder');
    if (!host) return;
    var d = symDef(S.sym);
    var real = S.real && S.real.bids.length && S.real.asks.length ? S.real : null;

    if (real) {
      /* v167 — kalau harga feed tertinggal jauh dari harga bursa (mis. pasar tutup),
         ladder bursa TETAP ditampilkan karena itu data asli, tapi diberi catatan
         selisih di atasnya supaya angka 48.xxx tidak disangka nyambung ke candle 46.xxx. */
      var lastClose0 = S.bars.length ? S.bars[S.bars.length - 1].close : 0;
      var bestBid0 = real.bids.reduce(function (m, o) { return Math.max(m, o.p); }, 0);
      var gapPct = bestBid0 && lastClose0 ? Math.abs(lastClose0 - bestBid0) / bestBid0 * 100 : 0;
      var head = gapPct > 1
        ? '<div class="lvc-lad-head">' + T('BURSA', 'EXCHANGE') + ' −' + gapPct.toFixed(1) + '%</div>'
        : '<div class="lvc-lad-head">' + T('BURSA', 'EXCHANGE') + '</div>';
      var asks = real.asks.slice().sort(function (x, y) { return x.p - y.p; }).slice(0, 7);   /* terdekat dulu */
      var bids = real.bids.slice().sort(function (x, y) { return y.p - x.p; }).slice(0, 7);
      var rows = asks.slice().reverse().concat(bids);   /* harga tinggi di atas */
      var qmax = 0;
      rows.forEach(function (r) { if (r.q > qmax) qmax = r.q; });
      host.innerHTML = head + rows.map(function (r, i) {
        var isBid = i >= asks.length;
        var w = qmax ? Math.max(3, Math.round((r.q / qmax) * 100)) : 0;
        return '<div class="lvc-lad-row ' + (isBid ? 'bid' : 'ask') + '">' +
          '<span class="lvc-lad-p">' + px(r.p, d.digits) + '</span>' +
          '<span class="lvc-lad-bar"><i style="width:' + w + '%"></i></span></div>';
      }).join('');
      return;
    }

    var bars = S.bars;
    if (!bars.length) { host.innerHTML = '<div class="lvc-lad-empty">—</div>'; return; }
    var last = bars[bars.length - 1].close;
    var step = Math.max(d.pip * 4, last * 0.0006);
    var prof = [];
    for (var k = 6; k >= -6; k--) prof.push({ p: last + k * step, q: 0 });
    var start = Math.max(0, bars.length - 120);
    for (var i = start; i < bars.length; i++) {
      var b = bars[i], w2 = activity(bars, i);
      for (var j = 0; j < prof.length; j++) {
        if (b.low - step <= prof[j].p && prof[j].p <= b.high + step) prof[j].q += w2;
      }
    }
    var pmax = 0; prof.forEach(function (r) { if (r.q > pmax) pmax = r.q; });
    /* mode estimasi: angka harga sudah terbaca di skala chart, jadi kolom ini cukup
       menampilkan tebal bar saja — tidak menduplikasi angka. */
    host.innerHTML = '<div class="lvc-lad-head">' + T('ESTIMASI', 'ESTIMATE') + '</div>' + prof.map(function (r) {
      var w3 = pmax ? Math.round((r.q / pmax) * 100) : 0;
      return '<div class="lvc-lad-row"><span class="lvc-lad-bar"><i style="width:' + w3 + '%"></i></span></div>';
    }).join('');
  }

  function paintStatus() {
    var st = el('lvcStatus');
    if (!st) return;
    var d = symDef(S.sym), tf = tfDef(S.tf);
    var src;
    if (S.real && (S.real.srcDepth || S.real.vol)) {
      var bits = [];
      if (S.real.srcDepth) bits.push('order book ASLI (' + S.real.srcDepth + ')');
      if (S.real.vol) bits.push('volume ASLI (' + S.real.srcVol + ')');
      if (S.real.delta) bits.push('delta taker ASLI');
      src = bits.join(' + ');
    } else {
      src = T('peta likuiditas = estimasi dari candle (feed tidak kirim order book)', 'liquidity map = candle estimate (feed has no order book)');
    }
    /* kalau harga feed (ScoreCM, kadang tertinggal) jauh dari harga bursa, sebutkan —
       member jangan sampai mengira dua angka itu sama. */
    var gapTxt = '';
    try {
      if (S.real && S.real.bids.length && S.bars.length) {
        var bestBid = S.real.bids.reduce(function (m, o) { return Math.max(m, o.p); }, 0);
        var lastClose = S.bars[S.bars.length - 1].close;
        var gap = bestBid ? Math.abs(lastClose - bestBid) / bestBid * 100 : 0;
        if (gap >= 0.5) gapTxt = T(' · harga feed beda ' + gap.toFixed(1) + '% dari bursa (feed tertinggal)', ' · feed price differs ' + gap.toFixed(1) + '% from exchange (feed behind)');
      }
    } catch (e) { }
    var cdlSrc = S.barsSrc ? T('candle BURSA (' + S.barsSrc + ')', 'exchange candles (' + S.barsSrc + ')') : T('candle feed aplikasi', 'app feed candles');
    st.textContent = d.id + ' · ' + tf.id + ' · ' + S.bars.length + ' ' + cdlSrc + ' · ' + src + gapTxt + (S.realErr ? ' · ' + S.realErr : '');
    st.classList.toggle('warn', !(S.real && S.real.vol));
  }

  /* ---------- interaksi: geser, cubit, ketuk-dua ---------- */
  function bindGestures(cv) {
    var pts = {}, startX = 0, startOffset = 0, startDist = 0, startZoom = 0, moved = 0, t0 = 0;
    function dist() {
      var k = Object.keys(pts); if (k.length < 2) return 0;
      var a = pts[k[0]], b = pts[k[1]];
      return Math.hypot(a.x - b.x, a.y - b.y);
    }
    cv.addEventListener('pointerdown', function (e) {
      cv.setPointerCapture(e.pointerId);
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var k = Object.keys(pts);
      if (k.length === 1) { startX = e.clientX; startOffset = S.offset; moved = 0; t0 = Date.now(); }
      else { startDist = dist(); startZoom = S.zoom; }
    });
    cv.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var k = Object.keys(pts);
      if (k.length === 1) {
        var dx = e.clientX - startX;
        moved = Math.max(moved, Math.abs(dx));
        var perBar = (cv.clientWidth - 70) / Math.max(20, S.zoom);
        var shift = Math.round(dx / perBar);
        S.offset = Math.max(0, Math.min(Math.max(0, S.bars.length - 30), startOffset + shift));
        scheduleDraw();
      } else if (k.length === 2 && startDist > 0) {
        var f = dist() / startDist;
        S.zoom = Math.max(8, Math.min(320, Math.round(startZoom / f)));
        scheduleDraw();
      }
    });
    function up(e) {
      var wasOne = Object.keys(pts).length === 1;
      delete pts[e.pointerId];
      if (wasOne && moved < 9 && Date.now() - t0 < 600) {
        S.offset = 0; scheduleDraw();          /* ketuk = tengahkan lagi */
      }
      startDist = 0;
    }
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', function (e) {
      e.preventDefault();
      S.zoom = Math.max(8, Math.min(320, Math.round(S.zoom * (e.deltaY > 0 ? 1.12 : 0.9))));
      scheduleDraw();
    }, { passive: false });
  }
  function scheduleDraw() {
    if (S.raf) return;
    S.raf = requestAnimationFrame(function () { S.raf = 0; draw(); });
  }

  /* ---------- UI: tombol simbol / timeframe / indikator ---------- */
  function paintControls() {
    document.querySelectorAll('#lvcSyms [data-sym]').forEach(function (b) {
      b.classList.toggle('active', b.dataset.sym === S.sym);
    });
    document.querySelectorAll('#lvcTfs [data-tf]').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tf === S.tf);
    });
    document.querySelectorAll('#lvcInds [data-ind]').forEach(function (b) {
      b.classList.toggle('active', !!S.ind[b.dataset.ind]);
    });
  }

  function renderGate() {
    var on = allowed();
    var body = el('lvcBody'), lock = el('lvcLock'), host = el('viewLive');
    if (body) body.classList.toggle('hidden', !on);
    if (lock) lock.classList.toggle('hidden', on);
    if (host) host.classList.toggle('locked', !on);   /* sembunyikan tombol simbol/TF saat terkunci */
    var tab = document.querySelector('#tabBar .tab[data-view="live"]');
    if (tab) { tab.classList.remove('hidden'); tab.classList.toggle('locked', !on); }
    if (on && !S.mounted) mountChart();
    S.gateOn = on;
    return on;
  }

  function mountChart() {
    var cv = el('lvcChart');
    if (!cv) return;
    S.mounted = true;
    bindGestures(cv);
    paintControls();
    loadBars();
  }

  function mount() {
    var host = el('viewLive');
    if (!host) return;
    if (!S.gateOn && !allowed()) { renderGate(); return; }
    renderGate();
    if (allowed() && !S.mounted) mountChart();
    else { draw(); paintControls(); }
  }

  function init() {
    var host = el('viewLive');
    if (!host) return;

    document.querySelectorAll('#lvcSyms [data-sym]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!allowed()) return;
        S.sym = b.dataset.sym; S.offset = 0; S.real = null; S.realErr = '';
        paintControls(); loadBars();
      });
    });
    document.querySelectorAll('#lvcTfs [data-tf]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!allowed()) return;
        S.tf = b.dataset.tf; S.offset = 0; S.real = null;
        paintControls(); loadBars();
      });
    });
    document.querySelectorAll('#lvcInds [data-ind]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.dataset.ind; S.ind[k] = !S.ind[k]; paintControls(); draw();
      });
    });
    var zin = el('lvcZoomIn'), zout = el('lvcZoomOut');
    if (zin) zin.addEventListener('click', function () { S.zoom = Math.max(8, Math.round(S.zoom * 0.75)); draw(); });
    if (zout) zout.addEventListener('click', function () { S.zoom = Math.min(320, Math.round(S.zoom * 1.35)); draw(); });
    var rf = el('lvcRefresh');
    if (rf) rf.addEventListener('click', function () { if (allowed()) loadBars(); });
    var cta = el('lvcVvipBtn');
    if (cta) cta.addEventListener('click', function () {
      try { document.querySelector('[data-menu="vvip"]') && document.querySelector('[data-menu="vvip"]').click(); } catch (e) { }
    });

    window.addEventListener('resize', function () { if (S.mounted) scheduleDraw(); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && S.mounted && allowed()) draw(); });
    ['login', 'logout', 'ppk-profile', 'ppk-access'].forEach(function (ev) {
      window.addEventListener(ev, function () { renderGate(); });
    });
    setInterval(function () { try { renderGate(); } catch (e) { } }, 4000);
    setInterval(function () {
      if (!document.hidden && S.mounted && allowed()) loadBars();
    }, 60000);
    renderGate();
  }

  window.PPKLiveChart = {
    mount: mount, refresh: loadBars, allowed: allowed, gate: renderGate,
    state: function () {
      return { sym: S.sym, tf: S.tf, bars: S.bars.length, mounted: S.mounted, ind: S.ind,
        trades: (S.trades || []).length, tradeSrc: S.tradeSrc || '', zoom: S.zoom, barsSrc: S.barsSrc || '', footCells: S.footCells || 0,
        real: !!(S.real && S.real.vol), realErr: S.realErr, err: S.err,
        last: S.bars.length ? S.bars[S.bars.length - 1].close : null,
        ladder: document.querySelectorAll('#lvcLadder .lvc-lad-row').length };
    },
    setSym: function (s) { S.sym = s; S.offset = 0; S.real = null; paintControls(); return loadBars(); },
    setTf: function (t) { S.tf = t; S.offset = 0; S.real = null; paintControls(); return loadBars(); },
    toggle: function (k) { S.ind[k] = !S.ind[k]; paintControls(); draw(); return S.ind[k]; },
    plan: function () { return S.plan ? { side: S.plan.side, bias: S.plan.bias, entry: S.plan.entry, sl: S.plan.sl, tp1: S.plan.tp1, slPips: S.plan.slPips, capped: S.plan.capped } : null; },
    zoom: function (n) { S.zoom = Math.max(8, Math.min(320, Math.round(n || S.zoom))); draw(); return S.zoom; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
