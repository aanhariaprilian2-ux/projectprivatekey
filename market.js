/* ProjectPrivateKey — Market Live Chart (v117)
   6 instrumen × 12 timeframe, candle langsung dari feed eksternal lewat Edge Function
   "scanner-data" (JWT + paket diperiksa di server).

   Timeframe yang tidak disediakan feed (M3, M10, M45, H3, W1) DIGABUNG sendiri
   dari timeframe dasar: M3←1m×3, M10←5m×2, M45←15m×3, H3←1h×3, W1←1d×5.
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
    { id: 'M1', base: '1m', x: 1, ms: 60e3 },
    { id: 'M3', base: '1m', x: 3, ms: 180e3 },
    { id: 'M5', base: '5m', x: 1, ms: 300e3 },
    { id: 'M10', base: '5m', x: 2, ms: 600e3 },
    { id: 'M15', base: '15m', x: 1, ms: 900e3 },
    { id: 'M30', base: '30m', x: 1, ms: 1800e3 },
    { id: 'M45', base: '15m', x: 3, ms: 2700e3 },
    { id: 'H1', base: '1h', x: 1, ms: 3600e3 },
    { id: 'H3', base: '1h', x: 3, ms: 10800e3 },
    { id: 'H4', base: '4h', x: 1, ms: 14400e3 },
    { id: 'D1', base: '1d', x: 1, ms: 86400e3 },
    { id: 'W1', base: '1d', x: 5, ms: 604800e3 }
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

  var state = { sym: 'XAUUSD', tf: 'M5', bars: [], offset: 0, zoom: 70, busy: false, timer: null, mounted: false, err: '' };
  var reqSeq = 0;   // penjaga: jawaban lama tidak boleh menimpa pilihan terbaru
  var cache = {};   // 'SYM|TF' -> { at, bars }

  function tfOf(id) {
    for (var i = 0; i < TFS.length; i++) if (TFS[i].id === id) return TFS[i];
    return TFS[2];
  }
  function symOf(id) {
    for (var i = 0; i < SYMS.length; i++) if (SYMS[i].id === id) return SYMS[i];
    return SYMS[0];
  }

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
    var out = [], i;
    for (i = 0; i < bars.length; i += x) {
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
    var fresh = hit && !force && Date.now() - hit.at < 4000;
    setState(T('memuat candle…', 'loading candles…'));
    if (fresh) { state.bars = hit.bars; draw(); return Promise.resolve(); }
    state.busy = true;
    var mySeq = ++reqSeq;
    var need = tf.x > 1 ? Math.min(2000, 300 * tf.x) : 300;
    return fetchBase(sym.id, tf.base, need).then(function (base) {
      if (mySeq !== reqSeq) return;   // sudah ganti simbol/TF — buang jawaban basi
      var bars = aggregate(base, tf.x);
      var closed = bars.filter(function (b) { return !b.isOpen; });
      if (closed.length >= 20) bars = closed;
      else bars = bars.slice(0, -1);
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

    var bars = state.bars;
    var left = 6, right = W - 58, top = 12, bottom = H - 20;
    if (!bars.length) {
      g.fillStyle = 'rgba(107,127,153,.85)';
      g.font = '700 10px ui-monospace,monospace';
      g.textAlign = 'center';
      g.fillText(T('menunggu data feed…', 'waiting for feed data…'), W / 2, H / 2);
      paintHead();
      return;
    }

    var n = Math.min(state.zoom, bars.length);
    var end = bars.length - Math.max(0, state.offset);
    var start = Math.max(0, end - n);
    var view = bars.slice(start, end);
    if (!view.length) view = bars.slice(-n);

    var hi = -Infinity, lo = Infinity;
    view.forEach(function (b) { if (b.high > hi) hi = b.high; if (b.low < lo) lo = b.low; });
    var pad = (hi - lo) * 0.08 || 0.5;
    hi += pad; lo -= pad;
    var y = function (p) { return bottom - (p - lo) / (hi - lo) * (bottom - top); };

    // grid + label harga
    g.strokeStyle = 'rgba(13,99,201,0.10)'; g.lineWidth = 1;
    g.font = '700 8px ui-monospace,monospace'; g.fillStyle = 'rgba(107,127,153,0.95)'; g.textAlign = 'left';
    var digits = digitsOf();
    for (var i = 0; i <= 4; i++) {
      var gy = top + (bottom - top) * i / 4;
      g.beginPath(); g.moveTo(left, gy); g.lineTo(right, gy); g.stroke();
      g.fillText(fmt(hi - (hi - lo) * i / 4, digits), right + 5, gy + 3);
    }

    // candle
    var step = (right - left) / view.length;
    var bw = Math.max(1.2, Math.min(9, step * 0.62));
    view.forEach(function (b, i2) {
      var x = left + step * (i2 + 0.5);
      var up = b.close >= b.open;
      var col = up ? '#0f9d58' : '#d93025';
      g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y(b.high)); g.lineTo(x, y(b.low)); g.stroke();
      var yo = y(b.open), yc = y(b.close);
      var y0 = Math.min(yo, yc), hh = Math.max(1.2, Math.abs(yc - yo));
      g.fillRect(x - bw / 2, y0, bw, hh);
    });

    // garis harga terakhir + label
    var last = view[view.length - 1].close, ly = y(last);
    var chg = view[0].open ? (last - view[0].open) / view[0].open * 100 : 0;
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
    var price = isFinite(last) ? last : (bars.length ? bars[bars.length - 1].close : NaN);
    if (p) p.textContent = fmt(price, digitsOf());
    if (c) {
      var v = isFinite(chg) ? chg : 0;
      c.textContent = (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
      c.className = 'mk-change ' + (v >= 0 ? 'up' : 'down');
    }
    if (s) s.textContent = symOf(state.sym).label;
    if (t) t.textContent = state.tf;
    if (m) {
      m.textContent = bars.length
        ? T(bars.length + ' candle tertutup · ' + tfOf(state.tf).base + (tfOf(state.tf).x > 1 ? ' ×' + tfOf(state.tf).x : '') + ' · feed eksternal',
          bars.length + ' closed candles · ' + tfOf(state.tf).base + (tfOf(state.tf).x > 1 ? ' ×' + tfOf(state.tf).x : '') + ' · external feed')
        : T('menunggu feed…', 'waiting for feed…');
    }
    var live = $('mkLive');
    if (live) live.classList.toggle('stale', !!state.err);
    var sub = $('chartViewSub');
    if (sub) sub.textContent = symOf(state.sym).label + ' · ' + state.tf + ' · candle tertutup';
  }

  /* ---------- kendali ---------- */
  function setSym(id) {
    if (state.sym === id) return;
    state.sym = id;
    state.offset = 0;
    paintChips();
    load(true);
  }
  function setTf(id) {
    if (state.tf === id) return;
    state.tf = id;
    state.offset = 0;
    state.zoom = id === 'M1' || id === 'M3' ? 90 : 70;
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

  function bindDrag(cv) {
    var dragging = false, lastX = 0, startOffset = 0;
    var down = function (e) {
      dragging = true; lastX = (e.touches ? e.touches[0].clientX : e.clientX); startOffset = state.offset;
      cv.classList.add('chart-dragging');
    };
    var move = function (e) {
      if (!dragging) return;
      var x = (e.touches ? e.touches[0].clientX : e.clientX);
      var dx = x - lastX;
      var perBar = (cv.clientWidth - 64) / Math.min(state.zoom, state.bars.length || 1);
      var shift = Math.round(-dx / Math.max(2, perBar));
      if (shift) {
        state.offset = Math.max(0, Math.min(Math.max(0, state.bars.length - 20), startOffset + shift));
        draw();
      }
      if (e.cancelable && e.touches) e.preventDefault();
    };
    var up = function () { dragging = false; cv.classList.remove('chart-dragging'); };
    cv.addEventListener('mousedown', down);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    cv.addEventListener('touchstart', down, { passive: true });
    cv.addEventListener('touchmove', move, { passive: false });
    cv.addEventListener('touchend', up);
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
    var cv = $('mktChart');
    if (cv) bindDrag(cv);
    var zin = $('mkZoomIn'), zout = $('mkZoomOut'), live = $('mkReset');
    if (zin) zin.addEventListener('click', function () { state.zoom = Math.max(20, Math.round(state.zoom * 0.7)); state.offset = 0; draw(); });
    if (zout) zout.addEventListener('click', function () { state.zoom = Math.min(240, Math.round(state.zoom * 1.4)); draw(); });
    if (live) live.addEventListener('click', function () { state.offset = 0; state.zoom = 70; load(true); });
    paintChips();
    draw();
    load(false);
    clearInterval(state.timer);
    state.timer = setInterval(function () {
      if (document.hidden) return;
      if (!$('viewChart') || $('viewChart').classList.contains('hidden')) return;
      load(true);
    }, 6000);
    window.addEventListener('resize', function () { if (!$('mkCard')) return; draw(); });
  }

  window.PPKMarket = {
    mount: mount,
    refresh: function () { return load(true); },
    setSymbol: setSym,
    setTf: setTf,
    state: function () { return { sym: state.sym, tf: state.tf, bars: state.bars.length, err: state.err }; },
    TIMEFRAMES: TFS.map(function (t) { return t.id; }),
    SYMBOLS: SYMS.map(function (s) { return s.id; })
  };
})();
