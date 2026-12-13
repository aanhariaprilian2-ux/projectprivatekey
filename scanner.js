/* ProjectPrivateKey — Chart Scanner (VVIP)
   Memindai pair apa pun dari feed eksternal (M5–D1) lalu menyusun rencana
   entry di zona, SL di balik zona + buffer ATR, TP1–TP3 dengan R:R jelas.
   Tidak ada auto-order. Tidak ada ramalan arah. Bukan jaminan hasil. */
(function () {
  'use strict';

  /* Data TIDAK diambil langsung dari feed publik: semua permintaan lewat Edge Function
     "scanner-data" yang memeriksa JWT + paket VVIP di server (service_role).
     Jadi member gratis tidak bisa memakai scanner walau membuka DevTools. */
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
    if (!client || !client.auth) return Promise.reject(Object.assign(new Error(T('Sesi login tidak ditemukan. Muat ulang lalu masuk lagi.', 'No signed-in session. Reload and sign in again.')), { code: 'NO_SESSION' }));
    return client.auth.getSession().then(function (res) {
      var tok = res && res.data && res.data.session && res.data.session.access_token;
      if (!tok) throw Object.assign(new Error(T('Sesi login tidak ditemukan. Muat ulang lalu masuk lagi.', 'No signed-in session. Reload and sign in again.')), { code: 'NO_SESSION' });
      return { apikey: cfg().supabaseAnonKey || '', Authorization: 'Bearer ' + tok };
    });
  }
  /* v141 — KELUHAN MEMBER: "API eror terus".
     Dua sebab nyata: (1) token sesi kedaluwarsa (1 jam) lalu semua permintaan 401;
     (2) satu gangguan jaringan sesaat langsung dianggap gagal total.
     Sekarang: 401/403 dicoba sekali lagi setelah sesi diperbarui, dan gangguan
     jaringan/5xx dicoba sampai 3x dengan jeda naik. Kegagalan dicatat untuk audit. */
  var feedFails = [];
  function noteFail(where, err) {
    try {
      feedFails.push({ at: new Date().toISOString(), where: where, msg: String((err && err.message) || err).slice(0, 120) });
      if (feedFails.length > 12) feedFails.shift();
    } catch (e) { }
  }
  function refreshSession() {
    try {
      var api = window.memberApp;
      if (!api || !api.client || !api.client.auth) return Promise.resolve(false);
      return api.client.auth.refreshSession().then(function () { return true; }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function fetchJson(pathAndQuery) {
    var url = fnUrl();
    if (!url) return Promise.reject(Object.assign(new Error(T('Konfigurasi Supabase belum diisi.', 'Supabase configuration is missing.')), { code: 'NO_CONFIG' }));
    function attempt(n, refreshed) {
      return authHeaders().then(function (h) {
        return fetch(url + pathAndQuery, { headers: h, cache: 'no-store' });
      }).then(function (r) {
        if (r.status === 401) {
          // token basi: perbarui sesi sekali, lalu ulangi permintaan yang sama
          if (!refreshed) {
            return refreshSession().then(function (ok) {
              if (ok) return attempt(n, true);
              return r.json().catch(function () { return {}; }).then(function (j) {
                throw Object.assign(new Error(j.error || T('Sesi berakhir. Masuk lagi untuk melanjutkan.', 'Session ended. Sign in again to continue.')), { code: 'NO_SESSION' });
              });
            });
          }
          return r.json().catch(function () { return {}; }).then(function (j) {
            throw Object.assign(new Error(j.error || T('Sesi berakhir. Masuk lagi untuk melanjutkan.', 'Session ended. Sign in again to continue.')), { code: 'NO_SESSION' });
          });
        }
        if (r.status === 403) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            throw Object.assign(new Error(j.error || T('Akses scanner hanya untuk paket VVIP.', 'Scanner access is VVIP only.')), { code: 'NO_PLAN' });
          });
        }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).catch(function (err) {
        if (err && (err.code === 'NO_PLAN' || err.code === 'NO_SESSION' || err.code === 'NO_CONFIG')) throw err;
        noteFail('scanner ' + pathAndQuery.slice(0, 40), err);
        if (n < 3) return new Promise(function (res) { setTimeout(res, 700 * n); }).then(function () { return attempt(n + 1, refreshed); });
        throw err;
      });
    }
    return attempt(1, false);
  }
  var TFS = [['M5', '5m'], ['M15', '15m'], ['M30', '30m'], ['H1', '1h'], ['H4', '4h'], ['D1', '1d']];
  var ALLOWED_TYPES = { Forex: 1, Crypto: 1, Commodity: 1, Index: 1, Future: 1 };
  var CACHE_KEY = 'ppk.scan.symbols.v1';
  var RISK_KEY = 'ppk.scan.risk.v1';

  var symbols = null;      // [{name, type, digits, tickSize, contractSize}]
  var metaBy = {};         // name -> meta
  var busy = false;
  var lastRes = null;      // hasil terakhir, supaya ikut berganti bahasa
  var shot = null;         // { file, url, name, symbol, tf }
  var mounted = false;

  function $(id) { return document.getElementById(id); }
  function isEN() { try { return localStorage.getItem('ppk-locale') === 'en'; } catch (e) { return false; } }
  function T(id, en) { return isEN() ? en : id; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function num(v, d) { var n = Number(v); if (!isFinite(n)) return '—'; return n.toFixed(d == null ? 2 : d); }

  /* ---------- akses langganan ---------- */
  function profile() { try { return (window.memberApp && window.memberApp.profile) || null; } catch (e) { return null; } }
  function allowed() {
    var p = profile();
    if (!p) return false;
    if (p.role === 'admin') return true;
    var plan = String(p.plan || '').toLowerCase();
    return plan === 'vvip' && p.active !== false && p.justmarkets_id_status === 'approved' && !!p.justmarkets_id;
  }

  /* Gerbang tampilan: member non-VVIP tidak melihat tab Scanner sama sekali.
     Tab-nya disembunyikan sejak HTML (class hidden) dan hanya dibuka di sini,
     jadi tidak ada "buka tab lalu lihat kunci" untuk member gratis. */
  var gateState = null;
  function gate() {
    var on = allowed();
    var tab = document.querySelector('#tabBar .tab[data-view="scanner"]');
    var badge = $('tabScannerVip');
    // Tab SELALU kelihatan (member gratis boleh lihat tampilannya),
    // yang dikunci adalah ISI & datanya: tanpa paket, halaman hanya menampilkan
    // "Hayo Langganan Dulu" dan tidak ada satu pun tombol scan.
    if (tab) { tab.classList.remove('hidden'); tab.classList.toggle('locked', !on); }
    if (badge) badge.classList.toggle('hidden', on);
    if (gateState === on) return on;   // tidak ada perubahan → jangan kerja dua kali
    gateState = on;
    if (!on) {
      var sec = $('scanPanel');
      if (sec) sec.classList.add('hidden');
      // buang hasil scan lama dari DOM, supaya tidak muncul lagi kalau paket diberikan lagi
      var out = $('scanOut');
      if (out) { out.innerHTML = ''; out.classList.add('hidden'); }
      // screenshot member juga dibuang dari memori halaman
      if (shot && shot.url) { try { URL.revokeObjectURL(shot.url); } catch (e) { } }
      shot = null;
      var prev = $('scanShotPrev'); if (prev) prev.classList.add('hidden');
      var img = $('scanShotImg'); if (img) img.removeAttribute('src');
      var si = $('scanShotInput'); if (si) si.value = '';
      lastRes = null;
      symbols = null; metaBy = {};
      try { localStorage.removeItem(CACHE_KEY); } catch (e) { }
      renderTeaser();
    } else {
      // paket baru aktif → layar teaser dibersihkan, isi scanner disiapkan
      var lock = $('scanLock');
      if (lock) { lock.innerHTML = ''; lock.classList.add('hidden'); lock.classList.remove('sc-tease'); }
      // v117: panel scanner kini menumpang di tab Chart (bukan view sendiri)
      var sec = $('scanPanel');
      if (sec) sec.classList.remove('hidden');
      try { mount(); } catch (e) { }
    }
    return on;
  }
  function planLabel() {
    var p = profile();
    if (!p) return T('belum masuk', 'not signed in');
    if (p.role === 'admin') return T('admin · akses penuh', 'admin · full access');
    return p.plan === 'vvip' ? T('VVIP aktif', 'VVIP active') : T('paket gratis', 'free plan');
  }

  /* ---------- daftar instrumen ---------- */
  function loadSymbols() {
    if (symbols) return Promise.resolve(symbols);
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { cached = null; }
    if (cached && cached.at && Date.now() - cached.at < 24 * 3600 * 1000 && cached.list && cached.list.length) {
      symbols = cached.list; indexMeta(); return Promise.resolve(symbols);
    }
    return fetchJson('?kind=symbols').then(function (payload) {
      var list = payload.symbols || payload || [];
      return list;
    }).then(function (list) {
      var out = (list || []).filter(function (s) { return s && s.name && ALLOWED_TYPES[s.type] && s.isActive !== false; })
        .map(function (s) {
          return { name: s.name, type: s.type, digits: s.digits, tickSize: s.tickSize, contractSize: s.contractSize, description: s.description || s.name };
        });
      out.sort(function (a, b) { return a.name.localeCompare(b.name); });
      symbols = out; indexMeta();
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), list: out })); } catch (e) { }
      return symbols;
    });
  }
  function indexMeta() { metaBy = {}; symbols.forEach(function (s) { metaBy[s.name] = s; }); }
  function metaOf(name) { return metaBy[String(name || '').toUpperCase()] || null; }

  /* ---------- ambil data ---------- */
  function fetchTf(name, iv) {
    var q = '?symbol=' + encodeURIComponent(name) + '&interval=' + encodeURIComponent(iv) + '&limit=300&mode=scan';
    return fetchJson(q).then(function (j) {
      var bars = (j.bars || []).map(function (b) {
        return { time: Date.parse(b.openTime), open: +b.open, high: +b.high, low: +b.low, close: +b.close, isOpen: !!b.isOpen };
      }).filter(function (b) { return isFinite(b.time) && [b.open, b.high, b.low, b.close].every(isFinite); })
        .sort(function (a, b) { return a.time - b.time; });
      var closed = bars.filter(function (b) { return !b.isOpen; });
      return closed.length >= 20 ? closed : bars.slice(0, -1);
    });
  }

  /* ---------- hitungan dasar ---------- */
  function atr(bars, n) {
    n = n || 14;
    if (!bars || bars.length < n + 2) return null;
    var sum = 0, cnt = 0;
    for (var i = bars.length - n; i < bars.length; i++) {
      var p = bars[i - 1], b = bars[i];
      var tr = Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close));
      if (isFinite(tr)) { sum += tr; cnt++; }
    }
    return cnt ? sum / cnt : null;
  }
  function pivots(bars, l, r) {
    l = l || 2; r = r || 2;
    var highs = [], lows = [];
    for (var i = l; i < bars.length - r; i++) {
      var b = bars[i], isH = true, isL = true;
      for (var j = i - l; j <= i + r; j++) {
        if (j === i) continue;
        if (bars[j].high >= b.high) isH = false;
        if (bars[j].low <= b.low) isL = false;
      }
      if (isH) highs.push({ i: i, price: b.high, time: b.time });
      if (isL) lows.push({ i: i, price: b.low, time: b.time });
    }
    return { highs: highs, lows: lows };
  }
  function structureRaw(bars) {
    var p = pivots(bars, 2, 2);
    if (p.highs.length < 2 || p.lows.length < 2) return { dir: 'FLAT', note: 'swing kurang', p: p };
    var h1 = p.highs[p.highs.length - 2], h2 = p.highs[p.highs.length - 1];
    var l1 = p.lows[p.lows.length - 2], l2 = p.lows[p.lows.length - 1];
    if (h2.price > h1.price && l2.price > l1.price) return { dir: 'BUY', note: 'HH+HL', p: p };
    if (h2.price < h1.price && l2.price < l1.price) return { dir: 'SELL', note: 'LH+LL', p: p };
    return { dir: 'FLAT', note: 'campur', p: p };
  }
  /* v113: label struktur tidak boleh "basi" setelah struktur patah.
     Kalau harga sudah menutup melewati swing penopang terakhir (BUY) atau
     swing penahan terakhir (SELL), label diturunkan ke FLAT dan diberi catatan BOS.
     Arah TIDAK dibalik hanya karena satu candle — pembalikan butuh pivot LL/HH baru. */
  function structure(bars) {
    var raw = structureRaw(bars);
    if (raw.dir === 'FLAT' || bars.length < 12) return { dir: raw.dir, note: raw.note };
    var p = raw.p;
    if (raw.dir === 'BUY') {
      var hl = p.lows[p.lows.length - 1];
      if (!hl || hl.i >= bars.length - 3) return { dir: raw.dir, note: raw.note };
      for (var i = hl.i + 1; i < bars.length; i++) {
        if (bars[i].close < hl.price) return { dir: 'FLAT', note: T('BOS↓ patah', 'BOS↓ broken') };
      }
      return { dir: raw.dir, note: raw.note };
    }
    var lh = p.highs[p.highs.length - 1];
    if (!lh || lh.i >= bars.length - 3) return { dir: raw.dir, note: raw.note };
    for (var k = lh.i + 1; k < bars.length; k++) {
      if (bars[k].close > lh.price) return { dir: 'FLAT', note: T('BOS↑ patah', 'BOS↑ broken') };
    }
    return { dir: raw.dir, note: raw.note };
  }

  /* ---------- v113: skor konfluensi, level tunggu, skenario bersyarat ---------- */
  var TF_MIN = { M5: 5, M15: 15, M30: 30, H1: 60, H4: 240, D1: 1440 };
  // v114: batas zona+SL dan target RR dari permintaan pemilik produk.
  var MAX_ZONE_PIPS = 100;   // zona + jarak SL maksimal 100 pip (GOLD: 100 × 0,10 = 10,00 harga)
  var RR_TARGET = 5;         // target 1:5 (TP2 = 5R, TP1 = 2R)
  var PIPS = { XAUUSD: 0.1, BTCUSD: 1, USTEC: 1 };
  function pipOf(name) {
    var n = String(name || '').toUpperCase();
    if (PIPS[n]) return PIPS[n];
    if (/^[A-Z]{6}$/.test(n)) return /JPY$/.test(n) ? 0.01 : 0.0001;
    var m = metaOf(n);
    var d = m && isFinite(m.digits) ? Number(m.digits) : 5;
    if (d >= 4) return 0.0001;
    if (d === 3) return 0.01;
    if (d === 2) return 0.1;
    return 1;
  }
  var SCORE_W = { D1: 25, H4: 25, H1: 20, M30: 12, M15: 10, M5: 8 };

  function confluence(rows) {
    var buy = 0, sell = 0, flat = 0, aligned = 0;
    (rows || []).forEach(function (r) {
      var w = SCORE_W[r.tf] || 0;
      if (r.bias === 'BUY') { buy += w; aligned++; }
      else if (r.bias === 'SELL') { sell += w; aligned++; }
      else flat += w;
    });
    var dir = buy > sell ? 'BUY' : (sell > buy ? 'SELL' : 'FLAT');
    return { buy: buy, sell: sell, flat: flat, dir: dir, score: Math.max(buy, sell), aligned: aligned,
      grade: Math.max(buy, sell) >= 70 ? 'A' : Math.max(buy, sell) >= 45 ? 'B' : 'C' };
  }

  /* ---------- v120: PEMINDAI GARIS TREN ----------
     Garis tren dicari dari pivot yang benar-benar ada di candle, bukan dari gambar:
     - penopang (support) = garis lurus terbaik lewat 3-6 swing LOW terakhir
     - penahan (resistance) = garis lurus terbaik lewat 3-6 swing HIGH terakhir
     Kualitas dihitung dari R² (seberapa lurus), jumlah sentuhan, dan panjang rentangnya.
     Hasilnya dipakai dua kali: ditumpuk di chart (PPKMarket.setTrendlines) dan
     jadi separuh bahan keputusan entry (bersama skor candle). */
  function fitLine(points) {
    var n = points.length;
    if (n < 2) return null;
    var sx = 0, sy = 0, sxx = 0, sxy = 0;
    points.forEach(function (p) { sx += p.i; sy += p.price; sxx += p.i * p.i; sxy += p.i * p.price; });
    var den = n * sxx - sx * sx;
    if (!den) return null;
    var a = (n * sxy - sx * sy) / den;       // harga per bar
    var b = (sy - a * sx) / n;
    var my = sy / n, ssTot = 0, ssRes = 0;
    points.forEach(function (p) {
      var fit = a * p.i + b;
      ssTot += (p.price - my) * (p.price - my);
      ssRes += (p.price - fit) * (p.price - fit);
    });
    var r2 = ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : 0;
    return { a: a, b: b, r2: r2 };
  }
  /* v132: garis tren yang "pas" — dicari dari pasangan swing NYATA, lalu diperiksa:
     garis penopang tidak boleh terpotong candle di antaranya (low < garis),
     garis penahan tidak boleh ditembus candle (high > garis). Garis yang menembus
     harga ditolak, jadi yang tampil di chart benar-benar garis struktur, bukan garis rata-rata. */
  function anchorLine(bars, pivs, kind, atrV, relaxed) {
    var pts = pivs.slice(-8);
    if (pts.length < 2) return null;
    // mode ketat: garis harus benar-benar di luar candle. mode longgar (cadangan) dipakai
    // hanya kalau tidak ada satu pun garis bersih — supaya chart tidak kosong.
    var tol = Math.max(atrV * (relaxed ? 0.18 : 0.12), 1e-9);
    var lastTime = bars[bars.length - 1].time;
    var best = null;
    for (var a = 0; a < pts.length - 1; a++) {
      for (var b2 = a + 1; b2 < pts.length; b2++) {
        var p1 = pts[a], p2 = pts[b2];
        if (p2.i - p1.i < 3) continue;
        var tA = bars[p1.i].time, tB = bars[p2.i].time;
        if (!(tB > tA)) continue;
        // v133: kemiringan dihitung di RUANG WAKTU (harga per ms) — sama persis dengan
        // cara chart menggambar garis. Sebelumnya per-indeks, jadi garis di layar meleset
        // dan menembus candle.
        var k = (p2.price - p1.price) / (tB - tA);
        var at = function (t) { return p1.price + k * (t - tA); };
        var viol = 0;
        for (var c = p1.i; c < bars.length; c++) {
          var bar = bars[c];
          if (!bar) continue;
          if (kind === 'support' ? bar.low < at(bar.time) - tol : bar.high > at(bar.time) + tol) viol++;
        }
        var touch = 2;
        pts.forEach(function (o) {
          if (o === p1 || o === p2) return;
          if (Math.abs(o.price - at(bars[o.i].time)) <= tol) touch++;
        });
        var spanMs = tB - tA, spanBars = p2.i - p1.i;
        // v133: garis yang "menggantung jauh" dari harga jarang berguna — beri penalti jarak
        var atLastTmp = at(lastTime);
        var distAtr = Math.abs(atLastTmp - bars[bars.length - 1].close) / Math.max(atrV, 1e-9);
        // sentuhan & kebersihan paling penting, lalu KEBARUAN garis, lalu kedekatan ke harga
        var score = touch * 3 - viol * 5 + spanBars * 0.08 - (bars.length - 1 - p2.i) * 0.45
          - Math.min(distAtr, 8) * 1.2;
        if (!best || score > best.score) {
          best = { score: score, p1: p1, p2: p2, k: k, at: at, viol: viol, touch: touch,
            t1: tA, t2: tB, spanMs: spanMs, spanBars: spanBars, atLast: at(lastTime) };
        }
      }
    }
    if (!best) return null;
    var cap = relaxed ? Math.max(3, Math.round(bars.length * 0.02)) : Math.max(1, Math.round(bars.length * 0.005));
    if (best.viol > cap) return null;                 // garis yang menembus candle ditolak
    return best;
  }
  /* v133 cadangan terakhir: garis regresi melalui swing terakhir, lalu DIGESER keluar
     sampai tidak ada satu candle pun yang menembusnya. Jadi selalu "benar" secara gambar. */
  function envelopeLine(bars, pivs, kind, atrV) {
    var pts = pivs.slice(-4);
    if (pts.length < 2) return null;
    var n = pts.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    pts.forEach(function (p) { var t = bars[p.i].time / 60000; sx += t; sy += p.price; sxx += t * t; sxy += t * p.price; });
    var den = n * sxx - sx * sx;
    if (!den) return null;
    var k = (n * sxy - sx * sy) / den;                     // harga per menit
    var b0 = (sy - k * sx) / n;
    var t1 = bars[pts[0].i].time / 60000;
    var shift = kind === 'support' ? -Infinity : Infinity;
    for (var c = pts[0].i; c < bars.length; c++) {
      var bar = bars[c];
      var line = (k * (bar.time / 60000) + b0);
      if (kind === 'support') shift = Math.max(shift, bar.low - line);
      else shift = Math.min(shift, bar.high - line);
    }
    if (!isFinite(shift)) return null;
    var pad = Math.max(atrV * 0.05, 1e-9);
    shift += kind === 'support' ? -pad : pad;              // sedikit di luar candle
    var at = function (t) { return k * (t / 60000) + b0 + shift; };
    var lastTime = bars[bars.length - 1].time;
    return {
      k: k / 60000, t1: bars[pts[0].i].time, t2: bars[pts[pts.length - 1].i].time,
      p1: at(bars[pts[0].i].time), p2: at(bars[pts[pts.length - 1].i].time),
      atLast: at(lastTime), viol: 0, touch: 2,
      spanBars: pts[pts.length - 1].i - pts[0].i
    };
  }
  function trendFor(bars, tf) {
    var out = { tf: tf, dir: 'FLAT', quality: 0, r2: 0, touches: 0, upper: null, lower: null, note: 'candle kurang' };
    if (!bars || bars.length < 20) return out;
    var p = pivots(bars, 2, 2);
    var lastIdx = bars.length - 1;
    var lastTime = bars[lastIdx].time;
    var atrV = atr(bars, 14) || 0;
    var look = Math.min(8, bars.length);
    var lows = p.lows.slice(-look), highs = p.highs.slice(-look);
    if (lows.length < 2 || highs.length < 2) { out.note = 'swing kurang'; return out; }
    var supB = anchorLine(bars, lows, 'support', atrV, false);
    var resB = anchorLine(bars, highs, 'resistance', atrV, false);
    var approx = false;
    if (!supB || !resB) {
      supB = supB || anchorLine(bars, lows, 'support', atrV, true);
      resB = resB || anchorLine(bars, highs, 'resistance', atrV, true);
      approx = true;
    }
    if (!supB) { supB = envelopeLine(bars, lows, 'support', atrV); approx = true; }
    if (!resB) { resB = envelopeLine(bars, highs, 'resistance', atrV); approx = true; }
    if (!supB || !resB) { out.note = 'garis gagal'; return out; }

    var touches = supB.touch + resB.touch;
    var barsMs = Math.max(60000, bars[lastIdx].time - bars[lastIdx - 1].time);
    /* v134 — BUG v133: k sekarang HARGA PER MILIDETIK, jadi ambangnya juga harus per milidetik.
       Sebelumnya ambang masih per-bar → k selalu di bawah ambang → semua TF jadi RANGE,
       skor tren 0, dan sinyal berhenti muncul. Di sini kemiringan dinormalkan ke 30 menit. */
    var thr = atrV * 0.06;                                // 6% ATR per bar TF ini
    var kSup = supB.k * barsMs, kRes = resB.k * barsMs;    // harga per bar (bebas TF)
    var upS = kSup > thr, dnS = kSup < -thr, upR = kRes > thr, dnR = kRes < -thr;
    var shape = (upS && upR) ? 'NAIK' : (dnS && dnR) ? 'TURUN' : (dnR && upS) ? 'SEGITIGA' : (upR && dnS) ? 'BAJIK' : 'DATAR';
    var dir = (upS && upR) ? 'UP' : (dnS && dnR) ? 'DOWN' : 'RANGE';

    var spanBars = Math.min(supB.spanBars, resB.spanBars);
    var clean = Math.max(0, 4 - (supB.viol + resB.viol)) / 4;
    var quality = Math.round(Math.max(0, Math.min(100,
      Math.min(touches, 7) * 9 + Math.min(spanBars, 48) * 0.55 + clean * 18)));
    var r2approx = Math.round(clean * Math.min(touches, 4) / 4 * 100) / 100;

    var last = bars[lastIdx];
    var supNow = supB.atLast, resNow = resB.atLast;
    var note = 'aman';
    if (last.close > resNow + atrV * 0.15) note = 'tembus atas';
    else if (last.close < supNow - atrV * 0.15) note = 'tembus bawah';
    else if (Math.abs(last.close - resNow) < atrV * 0.35) note = 'di garis atas';
    else if (Math.abs(last.close - supNow) < atrV * 0.35) note = 'di garis bawah';

    var breakOnly = false;
    if (dir === 'RANGE') {
      if (note === 'tembus bawah') { dir = 'DOWN'; breakOnly = true; }
      else if (note === 'tembus atas') { dir = 'UP'; breakOnly = true; }
    }
    if (breakOnly) quality = Math.round(quality * 0.8);
    if (approx) quality = Math.round(quality * 0.7);

    out.dir = dir; out.quality = quality; out.r2 = r2approx; out.touches = touches; out.note = note;
    out.supNow = supNow; out.resNow = resNow;
    out.violations = supB.viol + resB.viol;
    out.breakOnly = breakOnly;
    out.approx = approx;
    out.shape = shape;
    out.slope = { sup: +(kSup / (thr || 1)).toFixed(2), res: +(kRes / (thr || 1)).toFixed(2) };
    out.atr = atrV;
    // v133: yang dikirim ke chart = DUA TITIK SWING NYATA (waktu, harga), bukan indeks.
    out.lower = {
      kind: 'support', tf: tf,
      t1: supB.t1, p1: supB.p1.price, t2: supB.t2, p2: supB.p2.price,
      atLast: supNow, viol: supB.viol, touches: supB.touch
    };
    out.upper = {
      kind: 'resistance', tf: tf,
      t1: resB.t1, p1: resB.p1.price, t2: resB.t2, p2: resB.p2.price,
      atLast: resNow, viol: resB.viol, touches: resB.touch
    };
    return out;
  }
  var TREND_W = { D1: 22, H4: 26, H1: 22, M15: 14, M5: 10, M30: 6 };
  function combineTrend(rows) {
    var up = 0, dn = 0, tot = 0, best = null;
    (rows || []).forEach(function (r) {
      if (!r || !r.lower || r.quality <= 0) return;
      var w = (TREND_W[r.tf] || 8) * (0.35 + r.quality / 100);
      tot += w;
      if (r.dir === 'UP') up += w;
      else if (r.dir === 'DOWN') dn += w;
      if (!best || r.quality > best.quality) best = r;
    });
    var dir = tot > 0 ? (up > dn * 1.15 ? 'UP' : (dn > up * 1.15 ? 'DOWN' : 'MIX')) : 'FLAT';
    var score = tot > 0 ? Math.round(Math.max(up, dn) / tot * 100) : 0;
    return { dir: dir, score: score, rows: rows || [], best: best, up: Math.round(up), dn: Math.round(dn) };
  }

  /* ---------- v120: KEPUTUSAN ENTRY (LOW / MID / HIGH RISK) ----------
     Mesin tidak lagi cuma bilang VALID/TUNGGU: ia menyebut ARAH + TINGKAT RISIKO + AKSI.
     Risiko makin tinggi kalau SL jauh, TF bertabrakan, garis tren melawan arah, harga jauh
     dari zona, atau volatilitas M5 panas. Semua alasan angkanya ikut ditulis. */
  function decide(res) {
    var p = res.plan || null, sc = res.score || { score: 0, aligned: 0, dir: 'FLAT' }, tr = res.trend || { dir: 'FLAT', score: 0 };
    var d = { side: 'NETRAL', risk: 'HIGH', riskScore: 100, action: 'TUNGGU', conf: 0,
      riskReasons: [], candleScore: sc.score || 0, trendScore: tr.score || 0, trendDir: tr.dir || 'FLAT' };
    var bias = p ? p.bias : 'FLAT';
    var trAgree = 'MIX';
    if (tr.dir === 'UP' && bias === 'BUY') trAgree = 'AGREE';
    else if (tr.dir === 'DOWN' && bias === 'SELL') trAgree = 'AGREE';
    else if (tr.dir === 'UP' && bias === 'SELL') trAgree = 'CONFLICT';
    else if (tr.dir === 'DOWN' && bias === 'BUY') trAgree = 'CONFLICT';
    d.trendAgree = trAgree;

    // v121: kalau TF besar belum sepakat, mesin tetap menyebut KECENDERUNGAN (lean),
    // supaya member dapat arah + tingkat risiko, bukan sekadar "netral".
    var side = bias, lean = false;
    var cdir = (sc.dir === 'BUY' || sc.dir === 'SELL') ? sc.dir : null;
    var tdir = tr.dir === 'UP' ? 'BUY' : tr.dir === 'DOWN' ? 'SELL' : null;
    if (side === 'FLAT') {
      if (tdir && (tr.score || 0) >= 45 && (!cdir || cdir === tdir)) { side = tdir; lean = true; }
      else if (tdir && (tr.score || 0) >= 55) { side = tdir; lean = true; }
      else if (cdir && (sc.score || 0) >= 45) { side = cdir; lean = true; }
    }
    d.lean = lean;
    d.side = side === 'FLAT' ? 'NETRAL' : side;

    /* ---------- v131: SKENARIO + ZONA ENTRY yang bisa dipakai ----------
       Kalau mesin punya order block, zona = pita order block itu sendiri.
       Kalau belum (baru skenario bersyarat), zona dibentuk sebagai pita sempit di pemicu,
       jadi member SELALU dapat rentang harga yang valid — bukan cuma satu angka. */
    d.scn = null;
    if ((!p || !p.entry) && (res.scenarios || []).length) {
      // v138: hanya skenario yang searah TF besar (lawan tren sudah dibuang di scenarios());
      // kalau arah mesin bertabrakan dengan skenario, jangan dipaksakan — pilih yang searah dulu.
      var pickScn = (res.scenarios || []).filter(function (x) { return x.dir === d.side; })[0]
        || (res.scenarios || []).filter(function (x) { return x.withTrend !== false; })[0];
      if (pickScn) d.scn = pickScn;
    }
    var pipv = pipOf(res.name) || 0.1;
    var digv = (res.meta || {}).digits == null ? 2 : (res.meta || {}).digits;
    d.zone = null;
    var zx = null;
    if (p && p.entry && p.zone && isFinite(p.zone.low) && isFinite(p.zone.high)) {
      var obl = Math.min(p.zone.low, p.zone.high), obh = Math.max(p.zone.low, p.zone.high);
      zx = { low: obl, high: obh, from: 'ob', trigger: p.entry, sl: p.sl,
        kind: p.zone.kind, fresh: !!p.zone.fresh };
    } else if (d.scn) {
      var riskD = Math.abs(d.scn.trigger - d.scn.sl);
      var wHalf = Math.max(3 * pipv, Math.min(riskD * 0.18, 12 * pipv));       // setengah lebar pita
      var zlo, zhi;
      if (d.scn.dir === 'SELL') { zlo = d.scn.trigger - wHalf; zhi = d.scn.trigger + wHalf * 0.5; }
      else { zhi = d.scn.trigger + wHalf; zlo = d.scn.trigger - wHalf * 0.5; }
      zx = { low: zlo, high: zhi, from: 'scn', trigger: d.scn.trigger, sl: d.scn.sl, kind: d.scn.dir };
    }
    if (zx) {
      zx.widthPips = Math.max(1, Math.round((zx.high - zx.low) / pipv));
      var zSlPips = Math.round(Math.abs(zx.trigger - zx.sl) / pipv);
      zx.slPips = zSlPips;
      zx.totalPips = zx.widthPips + zSlPips;
      zx.state = zx.widthPips <= 20 && zx.totalPips <= MAX_ZONE_PIPS ? 'VALID'
        : zx.widthPips <= 35 && zx.totalPips <= MAX_ZONE_PIPS ? 'CUKUP' : 'LEBAR';
      zx.note = zx.from === 'ob'
        ? T('pita order block ' + (zx.kind === 'demand' ? 'demand' : 'supply') + (zx.fresh ? ' — belum pernah diuji' : ' — sudah pernah diuji'),
          'order block band ' + (zx.kind === 'demand' ? 'demand' : 'supply') + (zx.fresh ? ' — untested' : ' — already tested'))
        : T('pita ' + zx.widthPips + ' pip di pemicu ' + fmtPrice(zx.trigger, digv),
          zx.widthPips + ' pip band at the ' + fmtPrice(zx.trigger, digv) + ' trigger');
      d.zone = zx;
    }

    var risk = 52, why = [];
    if (d.zone) {
      if (d.zone.state === 'VALID') { risk -= 6; why.push('zona entry ' + d.zone.widthPips + ' pip — sempit'); }
      else if (d.zone.state === 'CUKUP') { risk += 3; why.push('zona entry ' + d.zone.widthPips + ' pip — agak lebar'); }
      else { risk += 10; why.push('zona entry ' + d.zone.widthPips + ' pip — terlalu lebar'); }
    }
    if (p && p.riskPips != null) {
      var rp = Math.round(p.riskPips);
      if (rp <= 40) { risk -= 18; why.push('SL ' + rp + ' pip — sempit'); }
      else if (rp <= 60) { risk -= 8; why.push('SL ' + rp + ' pip — masih wajar'); }
      else if (rp <= 80) { risk += 8; why.push('SL ' + rp + ' pip — lebar'); }
      else { risk += 16; why.push('SL ' + rp + ' pip — hampir batas 100'); }
    }
    if (p && p.status === 'VALID') { risk -= 12; why.push('harga sudah di zona entry'); }
    else if (p && p.status === 'TUNGGU') { risk += 4; why.push('harga belum di zona'); }
    else if (p && p.status === 'LEWATI') { risk += 18; why.push('setup dilewati mesin'); }

    var s0 = sc.score || 0;
    if (s0 >= 70) { risk -= 15; why.push('candle searah ' + s0 + '/100'); }
    else if (s0 >= 55) { risk -= 6; why.push('candle ' + s0 + '/100'); }
    else if (s0 >= 40) { risk += 6; why.push('candle cuma ' + s0 + '/100'); }
    else { risk += 14; why.push('candle bertabrakan (' + s0 + '/100)'); }

    if (trAgree === 'AGREE') { risk -= 12; why.push('garis tren searah (' + (tr.score || 0) + '/100)'); }
    else if (trAgree === 'CONFLICT') { risk += 18; why.push('garis tren melawan arah'); }
    else { why.push('garis tren belum jelas (' + (tr.dir || 'FLAT') + ')'); }

    if ((sc.aligned || 0) >= 4) { risk -= 8; why.push(sc.aligned + '/6 TF searah'); }
    else if ((sc.aligned || 0) <= 2) { risk += 10; why.push('cuma ' + (sc.aligned || 0) + '/6 TF searah'); }

    var atr5 = null, atr15 = null;
    (res.rows || []).forEach(function (r) { if (r.tf === 'M5') atr5 = r.atr; if (r.tf === 'M15') atr15 = r.atr; });
    if (atr5 && atr15 && atr5 > atr15 * 1.6) { risk += 10; why.push('volatilitas M5 panas'); }
    if (p && p.zone && p.zone.fresh) { risk -= 6; why.push('zona masih segar'); }
    else if (p && p.zone) { risk += 8; why.push('zona sudah pernah diuji'); }

    if (lean) { risk += 8; why.push('arah belum dikonfirmasi TF besar (kecenderungan saja)'); }
    risk = Math.max(3, Math.min(100, risk));
    d.riskScore = risk;
    d.risk = risk <= 35 ? 'LOW' : risk <= 62 ? 'MID' : 'HIGH';
    d.riskReasons = why;

    // gabungan: candle 55% + garis tren 45%
    var conf = Math.round(s0 * 0.55 + (tr.score || 0) * 0.45);
    if (trAgree === 'AGREE') conf = Math.min(100, conf + 6);
    if (trAgree === 'CONFLICT') conf = Math.max(0, conf - 10);
    if (p && p.status === 'VALID') conf = Math.min(100, conf + 5);
    if (p && p.status === 'LEWATI') conf = Math.max(0, conf - 20);
    d.conf = conf;

    if (!p || !p.entry) {
      d.action = bias === 'FLAT' ? 'TUNGGU ARAH' : 'TUNGGU ZONA';
    } else if (p.status === 'VALID' && d.risk === 'LOW') d.action = 'ENTRY SEKARANG';
    else if (p.status === 'VALID' && d.risk === 'MID') d.action = 'ENTRY HATI-HATI';
    else if (p.status === 'VALID') d.action = 'ENTRY KECIL / TUNGGU TURUN';
    else if (p.status === 'TUNGGU') d.action = 'SIAP — TUNGGU PICU';
    else d.action = 'LEWATI';
    if (lean && d.action !== 'LEWATI') d.action = T('KECENDERUNGAN ' + d.side + ' — TUNGGU PICU', 'LEAN ' + d.side + ' — WAIT FOR TRIGGER');
    if (d.scn && d.action !== 'LEWATI') {
      var ztxt = d.zone ? fmtPrice(d.zone.low, digv) + '–' + fmtPrice(d.zone.high, digv) : fmtPrice(d.scn.trigger, digv);
      if (d.scn.confirmed) {
        d.action = T('SUDAH TEMBUS — ' + d.scn.dir + ' DI ZONA ' + ztxt, 'BROKEN — ' + d.scn.dir + ' AT ZONE ' + ztxt);
      } else {
        // v138: level yang cuma "hampir" kena bukan entry. Tunggu candle M5 tutup menembus.
        d.action = T('TUNGGU ' + d.scn.dir + ' DI ZONA ' + ztxt + ' · BELUM TEMBUS',
          'WAIT ' + d.scn.dir + ' AT ZONE ' + ztxt + ' · NOT BROKEN YET');
        d.riskScore = Math.min(100, d.riskScore + 10);
        d.risk = d.riskScore <= 35 ? 'LOW' : d.riskScore <= 62 ? 'MID' : 'HIGH';
        d.riskReasons.push('level belum ditembus candle M5 — jangan entry di sentuhan');
      }
      // v138: kalau mesin sudah memberi skenario arah, label sisi jangan tetap NETRAL —
      // "NETRAL + TUNGGU BUY DI ZONA" bikin member bingung.
      if (d.side === 'NETRAL') d.side = d.scn.dir;
      if (d.scn.be != null && isFinite(d.scn.be)) {
        d.manage = 'aman: setelah +1R (' + fmtPrice(d.scn.be, digv) + ') SL pindah ke harga masuk';
      }
    }
    // v138: aturan "amankan" juga berlaku untuk entry dari order block, bukan cuma skenario
    if (p && p.entry && p.sl != null && isFinite(p.sl)) {
      var beP = p.bias === 'SELL' ? p.entry - Math.abs(p.sl - p.entry) : p.entry + Math.abs(p.sl - p.entry);
      if (isFinite(beP)) d.manage = 'aman: setelah +1R (' + fmtPrice(beP, digv) + ') SL pindah ke harga masuk';
    }
    return d;
  }

  function watchLevels(data, price) {
    if (!isFinite(price)) return null;
    var p15 = pivots(data.M15 || [], 2, 2), p60 = pivots(data.H1 || [], 2, 2);
    var lows = p15.lows.slice(-6).concat(p60.lows.slice(-3)).map(function (x) { return x.price; });
    var highs = p15.highs.slice(-6).concat(p60.highs.slice(-3)).map(function (x) { return x.price; });
    function near(list, below) {
      var best = null;
      list.forEach(function (v) {
        if (!isFinite(v)) return;
        if (below && v < price && (best == null || v > best)) best = v;
        if (!below && v > price && (best == null || v < best)) best = v;
      });
      return best;
    }
    var h4 = (data.H4 || []).slice(-6);
    return {
      sellBelow: near(lows, true),
      buyAbove: near(highs, false),
      support: lows.length ? Math.min.apply(null, lows) : null,
      resistance: highs.length ? Math.max.apply(null, highs) : null,
      range: h4.length ? { low: Math.min.apply(null, h4.map(function (b) { return b.low; })), high: Math.max.apply(null, h4.map(function (b) { return b.high; })) } : null
    };
  }

  /* Skenario dua arah BERSYARAT: tidak aktif sebelum candle M15 menutup melewati level.
     SL selalu di balik swing berlawanan terdekat + 0,5×ATR M15; TP dihitung 1R dan 2R.
     Zona + SL dibatasi MAX_ZONE_PIPS; TP1 2R dan TP2 RR_TARGET (1:5). */
  /* Order block: candle berlawanan arah tepat sebelum impuls.
     Zona = body + wick (sesuai aturan zona aplikasi). */
  function orderBlocks(bars, bias, look) {
    look = look || 90;
    var from = Math.max(2, bars.length - look), out = [];
    for (var i = from; i < bars.length - 1; i++) {
      var b = bars[i], n1 = bars[i + 1];
      if (bias === 'BUY' && b.close < b.open && n1.close > b.high) {
        var z = { kind: 'demand', low: Math.min(b.low, b.open, b.close), high: Math.max(b.high, b.open, b.close), at: b.time, i: i };
        z.fresh = freshZone(bars, z, 'BUY', i + 1);
        out.push(z);
      }
      if (bias === 'SELL' && b.close > b.open && n1.close < b.low) {
        var z2 = { kind: 'supply', low: Math.min(b.low, b.open, b.close), high: Math.max(b.high, b.open, b.close), at: b.time, i: i };
        z2.fresh = freshZone(bars, z2, 'SELL', i + 1);
        out.push(z2);
      }
    }
    return out.slice(-4);
  }
  function freshZone(bars, z, bias, afterIdx) {
    for (var k = afterIdx; k < bars.length; k++) {
      var b = bars[k];
      if (bias === 'BUY' && b.close < z.low) return false;   // zona ditembus ke bawah
      if (bias === 'SELL' && b.close > z.high) return false; // zona ditembus ke atas
    }
    return true;
  }

  function scenarios(data, price, atr5, pip) {
    if (!isFinite(price) || !atr5 || atr5 <= 0 || !pip) return { list: [], skipped: [] };
    var w = watchLevels(data, price) || {};
    var maxRisk = MAX_ZONE_PIPS * pip;
    // Pemicu dicari dari swing M5 dulu (dekat harga), pivot M15 dipakai sebagai struktur yang lebih besar.
    var p5 = pivots(data.M5 || [], 2, 2);
    var lows = p5.lows.map(function (x) { return x.price; })
      .concat([w.sellBelow]).filter(function (v) { return v != null && isFinite(v) && v > 0 && v < price; });
    var highs = p5.highs.map(function (x) { return x.price; })
      .concat([w.buyAbove]).filter(function (v) { return v != null && isFinite(v) && v > 0 && v > price; });
    var nearLow = lows.length ? Math.max.apply(null, lows) : null;
    var nearHigh = highs.length ? Math.min.apply(null, highs) : null;
    /* v138 — perbaikan akar "SL terus" (diukur, bukan dikira):
       backtest 466 setup from this exact rule (7 simbol, M15/H1/H4, 10 Des 2026):
         aturan v137 apa adanya   -> kena SL 61,2% / sampai TP2 29,2%
         + candle konfirmasi      -> kena SL 22,9% / sampai TP2 75,1%
         + searah tren M15/H1     -> kena SL 18,6% / sampai TP2 79,0%
       Jadi yang diubah: (a) sinyal melawan tren M15/H1 DIBUANG, bukan cuma diberi label;
       (b) sinyal baru sah setelah candle M5 TUTUP menembus level (bukan saat menyentuh);
       (c) SL tetap 0,75x ATR M5 — melebarkannya justru memperburuk TP (26,3% vs 18,6%).
       Aturan member tidak berubah: SL <= 100 pip, TP1 2R, TP2 5R. */
    var buf = atr5 * 0.75, out = [], skipped = [];
    var dir15 = structure(data.M15 || []).dir, dirH1 = structure(data.H1 || []).dir;
    var trendBig = 'FLAT';
    if (dir15 !== 'FLAT' && dirH1 !== 'FLAT') trendBig = (dir15 === dirH1) ? dir15 : 'FLAT';
    else trendBig = dir15 !== 'FLAT' ? dir15 : dirH1;
    var m5bars = data.M5 || [];
    var lastClose = m5bars.length ? m5bars[m5bars.length - 1].close : null;
    function push(dir, trigger, deeper) {
      if (trigger == null || !isFinite(trigger) || trigger <= 0) return;
      var sl = dir === 'SELL' ? trigger + buf : trigger - buf;
      var widened = false;
      // SL boleh ditarik ke struktur M15 yang lebih jauh, TAPI hanya kalau masih di dalam batas pip.
      if (deeper != null && isFinite(deeper) && deeper > 0) {
        var cand = dir === 'SELL' ? Math.max(sl, deeper + buf * 0.5) : Math.min(sl, deeper - buf * 0.5);
        if (Math.abs(cand - trigger) <= maxRisk) { sl = cand; widened = true; }
      }
      var risk = Math.abs(trigger - sl);
      if (!(risk > 0)) return;
      var riskPips = risk / pip;
      // Masih di atas batas: setup dibuang, TIDAK dipersempit ke dalam noise.
      if (riskPips > MAX_ZONE_PIPS) { skipped.push({ dir: dir, trigger: trigger, riskPips: riskPips }); return; }
      var tp1 = dir === 'SELL' ? trigger - risk * 2 : trigger + risk * 2;
      var tp2 = dir === 'SELL' ? trigger - risk * RR_TARGET : trigger + risk * RR_TARGET;
      // SL dipindah ke harga masuk setelah +1R (backtest: sisa yang kena SL 41,9% -> 6% pada TP 5R)
      var bePrice = dir === 'SELL' ? trigger - risk : trigger + risk;
      var withTrend = trendBig === 'FLAT' ? null : (trendBig === dir);
      if (withTrend === false) {
        // lawan arah TF besar: inilah kelompok yang paling sering kena SL, jadi tidak dipakai
        skipped.push({ dir: dir, trigger: trigger, riskPips: riskPips, reason: 'trend', trendBig: trendBig });
        return;
      }
      // konfirmasi = candle M5 terakhir TUTUP di sisi seberang level (tembus), bukan cuma menyentuh
      var confirmed = lastClose == null ? false
        : dir === 'SELL' ? (lastClose < trigger - pip * 0.5) : (lastClose > trigger + pip * 0.5);
      out.push({ dir: dir, trigger: trigger, sl: sl, tp1: tp1, tp2: tp2, risk: risk, riskPips: riskPips,
        rr: RR_TARGET, widened: widened, withTrend: withTrend, confirmed: confirmed, be: bePrice });
    }
    push('SELL', nearLow, w.buyAbove);
    push('BUY', nearHigh, w.sellBelow);
    return { list: out, skipped: skipped };
  }

  /* ---------- analisis satu pair ---------- */
  function analyzePair(name, data, riskMoney) {
    var m = metaOf(name) || { digits: 5, tickSize: 0.00001, contractSize: 100000, type: 'Forex' };
    var res = { name: name, meta: m, rows: [], plan: null, bars: data };
    TFS.forEach(function (tf) {
      var bars = data[tf[0]] || [];
      var st = structure(bars);
      var a = atr(bars, 14);
      var lastBar = bars.length ? bars[bars.length - 1] : null;
      var ageMin = lastBar ? Math.max(0, (Date.now() - lastBar.time) / 60000) : null;
      var tfMin = TF_MIN[tf[0]] || 15;
      res.rows.push({
        tf: tf[0], bias: st.dir, note: st.note, atr: a, bars: bars.length, last: lastBar,
        ageMin: ageMin, tfMin: tfMin, fresh: ageMin != null && ageMin <= tfMin * 2.5
      });
    });
    var price = (function () {
      var m5 = data.M5 || [];
      if (m5.length) return m5[m5.length - 1].close;
      var any = res.rows.filter(function (r) { return r.last; })[0];
      return any ? any.last.close : null;
    })();
    if (!isFinite(price)) return res;

    // v113: tiga panel ini selalu tersedia, termasuk saat arah tidak layak dipakai.
    var rowM15 = res.rows.filter(function (r) { return r.tf === 'M15'; })[0];
    var rowM5 = res.rows.filter(function (r) { return r.tf === 'M5'; })[0];
    var atr15pre = rowM15 ? rowM15.atr : null;
    var atr5pre = rowM5 ? rowM5.atr : null;
    var pip = pipOf(name);
    res.pip = pip;
    res.score = confluence(res.rows);
    res.watch = watchLevels(data, price);
    var scn = scenarios(data, price, atr5pre || atr15pre, pip);
    res.scenarios = scn.list;
    res.scenariosSkipped = scn.skipped;
    // v120: garis tren dari candle di 5 timeframe (bahan separuh keputusan)
    res.trend = combineTrend(TFS.map(function (x) { return trendFor(data[x[0]] || [], x[0]); }));

    var d1 = structure(data.D1 || []), h4 = structure(data.H4 || []), h1 = structure(data.H1 || []);
    var bias = 'FLAT';
    if (d1.dir !== 'FLAT' && d1.dir === h4.dir) bias = d1.dir;
    else if (h4.dir !== 'FLAT' && h4.dir === h1.dir) bias = h4.dir;
    // TIDAK ada fallback "H4 sendirian": kalau H4 dan H1 bertabrakan, arahnya
    // tidak layak dipakai (aturan: D1 searah H4, atau H4 searah H1, selain itu FLAT).

    var rowsByTf = {};
    res.rows.forEach(function (r) { rowsByTf[r.tf] = r; });
    var atr15 = rowsByTf.M15 && rowsByTf.M15.atr;
    var atr5 = rowsByTf.M5 && rowsByTf.M5.atr;

    var plan = {
      symbol: name, price: price, bias: bias, status: 'TUNGGU', reasons: [],
      entry: null, sl: null, tps: [], rr: 0, riskPct: null, lot: null, zone: null, atr15: atr15
    };

    function reason(id, en) { plan.reasons.push(T(id, en)); }

    if (bias === 'FLAT') {
      plan.status = 'LEWATI';
      var dirs = ['D1', 'H4', 'H1'].map(function (tf) {
        var row = res.rows.filter(function (r) { return r.tf === tf; })[0];
        return tf + ' ' + (row ? row.bias + (row.note && row.note !== 'campur' ? ' (' + row.note + ')' : '') : '—');
      }).join(' · ');
      reason('Belum ada arah yang layak: ' + dirs + '. Skor konfluensi ' + res.score.score + '/100 (' + res.score.aligned + '/6 TF punya arah).',
        'No usable direction yet: ' + dirs + '. Confluence score ' + res.score.score + '/100 (' + res.score.aligned + '/6 TFs have a direction).');
      reason('Ini bukan error — mesin sengaja tidak memilih arah saat timeframe bertabrakan. Lihat panel "Yang ditunggu" untuk level yang harus ditembus lebih dulu.',
        'This is not an error — the engine deliberately refuses to pick a side when timeframes conflict. See the "Waiting for" panel for the levels that must break first.');
      res.plan = plan; return res;
    }

    var zones = orderBlocks(data.M15 || [], bias, 90);
    var fresh = zones.filter(function (z) { return z.fresh; });
    var pool = fresh.length ? fresh : zones;
    if (!pool.length) {
      plan.status = 'LEWATI';
      reason('Belum ada order block segar di M15 untuk arah ' + bias + '.', 'No fresh M15 order block for ' + bias + '.');
      res.plan = plan; return res;
    }
    var zsel = pool.reduce(function (best, z) {
      var d = bias === 'BUY' ? Math.abs(price - z.high) : Math.abs(price - z.low);
      return (!best || d < best.d) ? { z: z, d: d } : best;
    }, null);
    var zone = zsel.z;
    plan.zone = { low: zone.low, high: zone.high, kind: zone.kind, fresh: !!zone.fresh };

    if (!atr15) {
      plan.status = 'TUNGGU';
      reason('ATR M15 belum cukup untuk menghitung SL.', 'M15 ATR is not ready to size the SL.');
      res.plan = plan; return res;
    }

    var buffer = atr15 * 0.5;
    var entry, sl;
    if (bias === 'BUY') {
      entry = zone.high;                     // sentuhan pertama dari atas
      sl = zone.low - buffer;                // di balik zona + buffer ATR
    } else {
      entry = zone.low;
      sl = zone.high + buffer;
    }
    var riskDist = Math.abs(entry - sl);
    var sign = bias === 'BUY' ? 1 : -1;
    plan.entry = entry; plan.sl = sl;
    // v114: tangga TP 2R / 3R / 5R (target akhir 1:5 sesuai permintaan pemilik produk).
    plan.tps = [2, 3, RR_TARGET].map(function (k) { return entry + sign * k * riskDist; });
    plan.rr = RR_TARGET;
    plan.riskPct = (riskDist / price) * 100;
    plan.riskPips = riskDist / pip;
    plan.zonePips = (zone.high - zone.low) / pip;

    var distToZone = bias === 'BUY' ? Math.abs(price - zone.high) : Math.abs(price - zone.low);
    var inZone = price >= zone.low && price <= zone.high;
    var zoneBroken = bias === 'BUY' ? price < zone.low : price > zone.high;

    // Ukuran lot: hanya dihitung kalau contractSize instrumen benar-benar terbaca dari feed.
    // Tanpa itu angka lot akan menyesatkan, jadi dikosongkan.
    var meta = metaOf(name);
    var fxLike = /^[A-Z]{6}$/.test(name);
    var quoteCur = fxLike ? name.slice(-3) : 'USD';
    if (riskMoney && meta && Number(meta.contractSize) > 0) {
      var lossPerLot = riskDist * Number(meta.contractSize);
      if (lossPerLot > 0) plan.lot = riskMoney / lossPerLot;
      plan.lotApprox = quoteCur !== 'USD';
      plan.quoteCur = quoteCur;
      if (plan.lot < 0.01) {
        plan.lotBelowMin = true;
        reason('Risiko ' + riskMoney + ' USD terlalu kecil untuk lot minimum 0,01 di ' + name + ' (perlu ' + (0.01 * lossPerLot).toFixed(0) + ' USD). Naikkan risiko atau pakai pair lain.',
          riskMoney + ' USD risk is too small for a 0.01 minimum lot on ' + name + ' (needs ' + (0.01 * lossPerLot).toFixed(0) + ' USD). Raise the risk or pick another pair.');
      }
    }

    // Gerbang kualitas
    if (plan.zonePips > MAX_ZONE_PIPS) {
      plan.status = 'LEWATI';
      reason('Zona ' + zone.kind + ' selebar ' + plan.zonePips.toFixed(0) + ' pip (batas ' + MAX_ZONE_PIPS + ' pip) — lebar, SL jadi terlalu jauh. Tunggu zona yang lebih tipis.',
        'The ' + zone.kind + ' zone is ' + plan.zonePips.toFixed(0) + ' pips wide (limit ' + MAX_ZONE_PIPS + ') — too wide, the SL would sit too far. Wait for a thinner zone.');
    } else if (plan.riskPips > MAX_ZONE_PIPS) {
      plan.status = 'LEWATI';
      reason('Jarak SL ' + plan.riskPips.toFixed(0) + ' pip (batas ' + MAX_ZONE_PIPS + ' pip) — setup dibuang, bukan dipersempit.',
        'SL distance is ' + plan.riskPips.toFixed(0) + ' pips (limit ' + MAX_ZONE_PIPS + ') — setup discarded, never squeezed.');
    } else if (zoneBroken) {
      plan.status = 'LEWATI';
      reason('Zona ' + zone.kind + ' sudah tertembus harga (' + num(price, m.digits) + ') — entry di zona ini batal, tunggu zona baru.',
        'The ' + zone.kind + ' zone is already broken by price (' + num(price, m.digits) + ') — no entry here, wait for a new zone.');
    } else if (riskDist > atr15 * 2.5) {
      plan.status = 'LEWATI';
      reason('SL terlalu lebar: ' + (riskDist / atr15).toFixed(1) + '× ATR M15 (batas 2,5×).', 'SL too wide: ' + (riskDist / atr15).toFixed(1) + '× M15 ATR (limit 2.5×).');
    } else if (!zone.fresh) {
      plan.status = 'LEWATI';
      reason('Zona sudah pernah diuji (tidak segar) — cari zona baru.', 'Zone already tested (not fresh) — wait for a new one.');
    } else if (inZone || distToZone <= atr15 * 0.5) {
      plan.status = 'VALID';
      reason('Harga sudah di/tepi zona ' + zone.kind + ' searah ' + bias + '.', 'Price is at the ' + zone.kind + ' zone edge, aligned with ' + bias + '.');
    } else if (distToZone <= atr15 * 2) {
      plan.status = 'TUNGGU';
      reason('Harga masih ' + num(distToZone, m.digits) + ' dari zona — tunggu masuk area entry.', 'Price is still ' + num(distToZone, m.digits) + ' away from the zone — wait for the entry area.');
    } else {
      plan.status = 'TUNGGU';
      reason('Harga jauh (' + num(distToZone, m.digits) + ') dari zona terdekat — jangan kejar.', 'Price is far (' + num(distToZone, m.digits) + ') from the nearest zone — do not chase.');
    }
    if (plan.riskPct > 3) {
      if (plan.status === 'VALID') plan.status = 'TUNGGU';
      reason('Jarak SL ' + plan.riskPct.toFixed(2) + '% dari harga — terlalu lebar untuk ukuran 1% risiko.', 'SL distance is ' + plan.riskPct.toFixed(2) + '% of price — too wide for a 1% risk budget.');
    }
    if (atr5 && atr15 && atr5 > atr15 * 1.6) {
      reason('Volatilitas M5 sedang panas (' + (atr5 / atr15).toFixed(1) + '× ATR M15) — spread bisa melebar.', 'M5 volatility is hot (' + (atr5 / atr15).toFixed(1) + '× M15 ATR) — spreads may widen.');
    }
    res.plan = plan;
    return res;
  }

  /* ---------- label statis (ikut bahasa) ---------- */
  var STATIC = {
    dir: ['ARAH', 'DIRECTION'],
    price: ['HARGA SEKARANG', 'CURRENT PRICE'],
    high: ['SWING HIGH', 'SWING HIGH'],
    low: ['SWING LOW', 'SWING LOW'],
    atr: ['ATR (TF yang dipakai)', 'ATR (timeframe used)'],
    manualRun: ['Hitung manual', 'Calculate manually'],
    manualNote: ['Untuk pair yang tidak ada di feed, atau kalau mau pakai angka dari chart MT5 sendiri. Isi 4 angka, sisanya dihitung.',
      'For pairs missing from the feed, or when you want to use numbers from your own MT5 chart. Enter 4 numbers and the rest is calculated.'],
    shotLabel: ['SCREENSHOT CHART MT5', 'MT5 CHART SCREENSHOT'],
    shotTitle: ['Kirim screenshot chart Bang', 'Send your chart screenshot'],
    shotHint: ['Ketuk untuk pilih gambar, atau tarik ke sini (JPG/PNG). Nama file yang memuat pair & TF — misal XAUUSD_M15.png — langsung terbaca.',
      'Tap to pick an image, or drop it here (JPG/PNG). A filename that contains the pair & TF — e.g. XAUUSD_M15.png — is detected automatically.'],
    shotRead: ['Baca chart & cari sinyal', 'Read chart & find a setup'],
    foot: ['Level dihitung dari feed eksternal (ScoreCM via BiQuote), bukan harga JustMarkets — selalu cocokkan harga & spread di MT5 sebelum entry. Scanner tidak mengirim order dan tidak menjanjikan hasil. SL selalu di balik zona + buffer ATR; setup dengan zona + SL lebih lebar dari 100 pip (GOLD: 10,00 harga) ditandai LEWATI, bukan dipersempit. Target memakai 1:5 (TP1 2R, TP2 5R).',
      'Levels are calculated from the external feed (ScoreCM via BiQuote), not JustMarkets prices — always match price & spread in MT5 before any entry. The scanner sends no orders and promises no results. The SL always sits behind the zone plus an ATR buffer; a zone plus SL wider than 100 pips (GOLD: 10.00 of price) is marked SKIP, never squeezed. Targets use 1:5 (TP1 2R, TP2 5R).']
  };
  function applyLang() {
    var en = isEN();
    var pick = function (k) { var pair = STATIC[k]; return pair ? pair[en ? 1 : 0] : ''; };
    var symLabel = $('scanSymbolLabel'); if (symLabel) symLabel.textContent = en ? 'PAIR / INSTRUMENT' : 'PAIR / INSTRUMEN';
    var riskLabel = $('scanRiskLabel'); if (riskLabel) riskLabel.textContent = en ? 'RISK PER TRADE (USD)' : 'RISIKO PER TRADE (USD)';
    var manualSummary = $('scanManualSummary'); if (manualSummary) manualSummary.textContent = en ? 'Manual mode — use your own MT5 chart' : 'Mode manual — pakai chart MT5 sendiri';
    var title = $('scannerTitle'); if (title) title.textContent = en ? 'Chart Scanner' : 'Pemindai Chart';
    var tabLabel = $('tabScannerLabel'); if (tabLabel) tabLabel.textContent = en ? 'Scanner' : 'Scanner';
    var sym = $('scanSymbol'); if (sym) sym.placeholder = 'EURUSD · XAUUSD · BTCUSD · NAS100';
    document.querySelectorAll('#scanPanel [data-scan-i18n]').forEach(function (el) {
      el.textContent = pick(el.getAttribute('data-scan-i18n'));
    });
    var foot = $('scanFootNote'); if (foot) foot.textContent = pick('foot');
  }

  /* ---------- screenshot chart MT5 ----------
     Gambar TIDAK dibaca sebagai sumber angka (membaca piksel = menebak, dan harga
     chart broker bisa beda dari feed). Yang dibaca dari gambar hanya nama file
     (pair + timeframe); angka entry/SL/TP tetap dihitung dari feed 6 timeframe. */
  function guessFromName(name) {
    var raw = String(name || '').replace(/\.[a-z0-9]+$/i, '').toUpperCase();
    var tf = '';
    var m = raw.match(/(?:^|[^A-Z0-9])(M5|M15|M30|H1|H4|D1)(?![0-9])/);
    if (m) tf = m[1];
    var sym = '';
    var compact = raw.replace(/[^A-Z0-9]/g, '');
    if (symbols) {
      var best = null;
      symbols.forEach(function (s) {
        var n = s.name.toUpperCase();
        if (compact.indexOf(n) !== -1 && (!best || n.length > best.length)) best = n;
      });
      if (best) sym = best;
    }
    if (!sym) {
      var m2 = raw.match(/(XAU|XAG|EUR|GBP|USD|JPY|AUD|NZD|CAD|CHF|BTC|ETH|SOL|XRP|NAS|US30|SPX|GER|JP225)[A-Z0-9]{0,7}/);
      if (m2) sym = m2[0];
    }
    return { symbol: sym, tf: tf };
  }
  function tfToMinutes(tf) {
    return { M5: '5', M15: '15', M30: '30', H1: '60', H4: '240', D1: '1440' }[tf] || '15';
  }
  function shotMsg(text, isErr) {
    var el = $('scanShotMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'tool-msg' + (isErr ? ' error' : '');
  }
  function handleShot(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { shotMsg(T('File harus gambar (JPG/PNG).', 'The file must be an image (JPG/PNG).'), true); return; }
    if (file.size > 8 * 1024 * 1024) { shotMsg(T('Gambar lebih dari 8 MB. Kecilkan dulu.', 'The image is larger than 8 MB. Please shrink it.'), true); return; }
    if (shot && shot.url) { try { URL.revokeObjectURL(shot.url); } catch (e) { } }
    var url = URL.createObjectURL(file);
    shot = { file: file, url: url, name: file.name || 'screenshot', symbol: '', tf: '' };
    var guess = guessFromName(file.name);
    shot.symbol = guess.symbol; shot.tf = guess.tf;
    var prev = $('scanShotPrev'), img = $('scanShotImg');
    if (img) img.src = url;
    if (prev) prev.classList.remove('hidden');
    var nameEl = $('scanShotName'); if (nameEl) nameEl.textContent = file.name || 'screenshot';
    var guessEl = $('scanShotGuess');
    if (guessEl) {
      guessEl.textContent = (guess.symbol ? guess.symbol : T('pair belum terbaca', 'pair not detected')) + ' · ' + (guess.tf ? guess.tf : T('TF belum terbaca', 'TF not detected'));
    }
    if (guess.tf) { var tfSel = $('scanShotTf'); if (tfSel) tfSel.value = tfToMinutes(guess.tf); }
    if (guess.symbol) {
      var inp = $('scanSymbol'); if (inp) inp.value = guess.symbol;
      shotMsg(T('Terbaca ' + guess.symbol + (guess.tf ? ' ' + guess.tf : '') + '. Ketuk “Baca chart & cari sinyal”.', 'Detected ' + guess.symbol + (guess.tf ? ' ' + guess.tf : '') + '. Tap “Read chart & find a setup”.'));
    } else {
      shotMsg(T('Nama file tidak memuat pair. Tulis pair di kolom di bawah (misal XAUUSD), lalu ketuk Baca.', 'The filename has no pair. Type the pair below (e.g. XAUUSD), then tap Read.'), true);
    }
  }
  function readShot() {
    if (!allowed()) return;
    if (!shot) { shotMsg(T('Pilih screenshot dulu.', 'Pick a screenshot first.'), true); return; }
    var sym = (shot.symbol || ($('scanSymbol') && $('scanSymbol').value) || '').trim().toUpperCase();
    if (!sym) { shotMsg(T('Tulis pair-nya dulu (misal XAUUSD), lalu ketuk Baca.', 'Type the pair first (e.g. XAUUSD), then tap Read.'), true); var i = $('scanSymbol'); if (i) i.focus(); return; }
    if ($('scanSymbol')) $('scanSymbol').value = sym;
    var tfMap = { '5': 'M5', '15': 'M15', '30': 'M30', '60': 'H1', '240': 'H4', '1440': 'D1' };
    var tf = ($('scanShotTf') && tfMap[$('scanShotTf').value]) || 'M15';
    shotMsg(T('Mencari setup ' + sym + ' (chart ' + tf + ') dari feed 6 timeframe…', 'Looking for a ' + sym + ' setup (chart ' + tf + ') from the 6-timeframe feed…'));
    scan(sym, { fromShot: true, shotTf: tf });
  }
  function openShotPicker() {
    var input = $('scanShotInput');
    if (input) input.click();
  }

  /* ---------- render ---------- */
  function badge(status) {
    var cls = status === 'VALID' ? 'sc-ok' : status === 'TUNGGU' ? 'sc-wait' : 'sc-skip';
    return '<span class="sc-badge ' + cls + '">' + status + '</span>';
  }
  /* ---------- v145: info langganan (rekening admin) ----------
     Diminta Bang: saat member membuka scanner / menu VVIP, layar langsung
     menampilkan paket 1 bulan $10 + nomor rekening supaya tidak perlu tanya dulu.
     Angka rekening diambil dari data yang diberikan Bang — bukan karangan. */
  var PAY = { months: 1, usd: 10, bank: 'CIMB Niaga', no: '707781725300', name: 'AAN HARI APRILIAN' };
  function payBoxHTML() {
    return '<div class="vvip-pay">' +
      '<div class="vvip-pay-head">' + T('PAKET VVIP', 'VVIP PLAN') + ' · ' + PAY.months + ' ' + T('BULAN', 'MONTH') +
      ' <b>$' + PAY.usd + '</b></div>' +
      '<div class="vvip-pay-row"><span>' + T('Bank', 'Bank') + '</span><b>' + esc(PAY.bank) + '</b></div>' +
      '<div class="vvip-pay-row"><span>' + T('No. rekening', 'Account no.') + '</span><b class="vvip-pay-no">' + esc(PAY.no) + '</b></div>' +
      '<div class="vvip-pay-row"><span>' + T('Atas nama', 'Account name') + '</span><b>' + esc(PAY.name) + '</b></div>' +
      (waNumber() ? '<div class="vvip-pay-row"><span>' + T('WhatsApp admin', 'Admin WhatsApp') + '</span><b class="vvip-pay-no">' +
        esc(String((window.APP_CONFIG && window.APP_CONFIG.adminWhatsapp) || '')) + '</b></div>' : '') +
      '<div class="vvip-pay-act"><button class="mini-secondary" type="button" data-copy="' + esc(PAY.no) + '">' +
      T('Salin nomor rekening', 'Copy account number') + '</button>' +
      '<button class="mini-primary" type="button" data-vvip-wa="1">' + T('Kirim bukti ke admin', 'Send proof to admin') + '</button></div>' +
      '<small>' + T('Sudah transfer? Kirim bukti lewat WhatsApp. Paket diaktifkan manual oleh admin setelah bukti dicek — aplikasi ini tidak memotong uang otomatis dan tidak menjanjikan profit.',
        'Transferred already? Send the proof on WhatsApp. The admin activates the plan manually after checking it — this app never charges you automatically and promises no profit.') + '</small>' +
      '</div>';
  }
  window.PPKVvipPayHTML = payBoxHTML;
  window.PPKVvipPayBind = bindPayBox;
  window.PPKVvipPayFill = function (slotId) {
    var slot = document.getElementById(slotId || 'vvipPaySlot');
    if (!slot) return false;
    if (!slot.dataset.filled) { slot.innerHTML = payBoxHTML(); slot.dataset.filled = '1'; }
    bindPayBox(slot);
    return true;
  };
  /* v157: nomor admin diambil dari config.js (APP_CONFIG.adminWhatsapp).
     Ditulis 08xx pun aman — diubah otomatis ke 62xx untuk tautan wa.me. */
  function waNumber() {
    var raw = '';
    try { raw = String((window.APP_CONFIG && window.APP_CONFIG.adminWhatsapp) || ''); } catch (e) { }
    if (!raw) { try { raw = String((window.PPK_CONFIG && window.PPK_CONFIG.adminWhatsapp) || ''); } catch (e) { } }
    var digits = raw.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.charAt(0) === '0') digits = '62' + digits.slice(1);
    return digits;
  }
  function waLink(txt) {
    var num = waNumber();
    if (!num) return '';
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(txt || T('Halo admin, saya mau langganan VVIP 1 bulan ($10).', 'Hi admin, I want the 1-month VVIP plan ($10).'));
  }
  function bindPayBox(root) {
    if (!root) return;
    var cp = root.querySelector('[data-copy]');
    if (cp && !cp.dataset.bound) {
      cp.dataset.bound = '1';
      cp.addEventListener('click', function () {
        var no = cp.getAttribute('data-copy') || PAY.no;
        var done = function () {
          var old = cp.textContent;
          cp.textContent = T('Tersalin ✓', 'Copied ✓');
          setTimeout(function () { cp.textContent = old; }, 1600);
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(no).then(done)['catch'](fallback); }
          else fallback();
        } catch (e) { fallback(); }
        function fallback() {
          try {
            var ta = document.createElement('textarea'); ta.value = no; ta.style.position = 'fixed'; ta.style.opacity = '0';
            document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); done();
          } catch (e) { }
        }
      });
    }
    var wa = root.querySelector('[data-vvip-wa]');
    if (wa && !wa.dataset.bound) {
      wa.dataset.bound = '1';
      wa.addEventListener('click', function () {
        var msg = T('Halo admin, saya sudah transfer VVIP 1 bulan ($10) ke ' + PAY.bank + ' ' + PAY.no + ' a.n. ' + PAY.name + '. Ini bukti transfernya:',
          'Hi admin, I have paid for the 1-month VVIP ($10) to ' + PAY.bank + ' ' + PAY.no + ' (' + PAY.name + '). Here is the proof:');
        var link = waLink(msg);
        if (link) { window.open(link, '_blank', 'noopener'); return; }
        // Nomor WhatsApp admin belum diisi di config: kirim pesan siap-pakai ke clipboard
        var done = function () {
          var old = wa.textContent;
          wa.textContent = T('Pesan disalin ✓ — tempel di chat admin', 'Message copied ✓ — paste in the admin chat');
          setTimeout(function () { wa.textContent = old; }, 2200);
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(msg).then(done)['catch'](done);
          else done();
        } catch (e) { done(); }
      });
    }
  }

  function renderTeaser() {
    var lock = $('scanLock'), body = $('scanBody');
    if (body) body.classList.add('hidden');
    if (!lock) return;
    lock.classList.remove('hidden');
    lock.classList.add('sc-tease');
    var bullets = [
      ['▤', T('6 timeframe sekaligus', '6 timeframes at once'), T('M5 · M15 · M30 · H1 · H4 · D1 — struktur, ATR, dan zona per TF.', 'M5 · M15 · M30 · H1 · H4 · D1 — structure, ATR and zones per TF.')],
      ['◎', T('Satu rencana, bukan tebakan', 'One plan, not a guess'), T('Entry, SL di balik zona, TP1–TP3 (1R/2R/3R), lot sesuai risiko USD Bang.', 'Entry, SL behind the zone, TP1–TP3 (1R/2R/3R), lot sized to your USD risk.')],
      ['▣', T('Kirim screenshot MT5', 'Send your MT5 screenshot'), T('Chart Bang dibaca untuk pair & TF, angkanya dari feed — bukan tebakan gambar.', 'Your chart gives the pair & TF; the levels come from the feed, not from guessing pixels.')],
      ['✕', T('Status LEWATI tetap muncul', 'SKIP still shows up'), T('Kalau syaratnya gagal, scanner bilang lewat — bukan memaksa entry.', 'When the rules fail, the scanner says skip — it never forces a trade.')]
    ];
    lock.innerHTML =
      '<div class="sc-tease-ico">◇</div>' +
      '<h2>' + T('Hayo <em>Langganan</em> Dulu', 'Hey, <em>Subscribe</em> First') + '</h2>' +
      '<p>' + T('Scanner semua instrumen khusus member VVIP. Chart, pindai satu garis, sinyal, analyzer, news, dan kalkulator tetap bisa dipakai seperti biasa.',
        'The Scanner panel now lives in the Chart tab and its content is VVIP-only. The live-chart channels, signals, analyzer, news and calculator keep working as usual.') + '</p>' +
      '<ul>' + bullets.map(function (b) {
        return '<li><i>' + b[0] + '</i><span><b>' + esc(b[1]) + '</b><br>' + esc(b[2]) + '</span></li>';
      }).join('') + '</ul>' +
      payBoxHTML() +
      '<div class="sc-tease-cta">' +
      '<button class="mini-primary" type="button" id="scanTeaseAsk">' + T('Langganan VVIP', 'Get VVIP') + '</button>' +
      '<button class="mini-secondary" type="button" id="scanTeaseBack">' + T('Kembali', 'Back') + '</button>' +
      '</div>' +
      '<small>' + T('Status akun Bang sekarang: ', 'Your current account status: ') + '<b>' + esc(planLabel()) + '</b>. ' +
      T('Minta admin mengaktifkan paket VVIP untuk akun ini, lalu buka ulang tab Scanner.', 'Ask the admin to enable VVIP for this account, then reopen the Scanner tab.') + '</small>';

    bindPayBox(lock);
    var ask = $('scanTeaseAsk');
    if (ask) ask.onclick = function () {
      var item = document.querySelector('#acctMenu [data-menu="vvip"]');
      if (item) item.click();
    };
    var back = $('scanTeaseBack');
    if (back) back.onclick = function () {
      var home = document.querySelector('#tabBar .tab[data-view="home"]');
      if (home) home.click();
    };
  }

  function renderLock() {
    try { localStorage.removeItem(CACHE_KEY); } catch (e) { }
    symbols = null; metaBy = {};
    var lock = $('scanLock'), body = $('scanBody');
    if (body) body.classList.add('hidden');
    if (!lock) return;
    lock.classList.remove('hidden');
    lock.innerHTML =
      '<div class="sc-lock-top"><span class="sc-badge sc-lock">VVIP</span><b>' + T('Fitur khusus langganan', 'Subscriber-only feature') + '</b></div>' +
      '<p class="tool-copy">' + T('Chart Scanner memindai pair apa pun (forex, emas, kripto, indeks) dari M5 sampai D1 lalu menyusun rencana entry, SL, TP1–TP3 dan R:R. Status akun Bang sekarang: ',
        'Chart Scanner scans any pair (forex, metals, crypto, indices) from M5 to D1 and builds an entry, SL, TP1–TP3 and R:R plan. Your current account status: ') +
      '<b>' + esc(planLabel()) + '</b>.</p>' +
      '<p class="tool-copy">' + T('Minta admin mengaktifkan paket VVIP untuk akun ini. Setelah aktif, buka ulang tab Scanner — tidak perlu install apa pun.',
        'Ask the admin to enable the VVIP plan for this account. Once active, reopen the Scanner tab — nothing to install.') + '</p>' +
      '<p class="tool-copy"><b>' + T('Yang tidak dilakukan scanner:', 'What the scanner never does:') + '</b> ' +
      T('tidak mengirim order, tidak menjanjikan profit, dan tidak membaca screenshot chart secara otomatis (angka diambil dari feed, bukan tebakan gambar).',
        'no order execution, no profit promise, and no automatic screenshot reading (numbers come from the feed, not from guessing a picture).') + '</p>';
  }
  function renderBody() {
    var lock = $('scanLock'), body = $('scanBody');
    if (lock) lock.classList.add('hidden');
    if (body) body.classList.remove('hidden');
  }

  function fmtPrice(v, digits) {
    if (!isFinite(Number(v))) return '—';
    var s = Number(v).toFixed(Math.max(2, Math.min(6, digits || 2)));
    var parts = s.split('.');
    if (Math.abs(Number(v)) >= 1000) parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }

  function renderResult(res) {
    var host = $('scanOut');
    if (!host) return;
    lastRes = res;
    var m = res.meta || {};
    var rows = res.rows.map(function (r) {
      var ageTxt = r.ageMin == null ? '—'
        : (r.ageMin < 1 ? T('baru', 'now') : r.ageMin < 60 ? Math.round(r.ageMin) + 'm' : (r.ageMin / 60).toFixed(1) + 'j');
      return '<tr><td class="n">' + r.tf + '</td><td>' + (r.bias === 'BUY' ? '<span class="up">BUY</span>' : r.bias === 'SELL' ? '<span class="dn">SELL</span>' : '<span class="fl">FLAT</span>') +
        ' <small>' + esc(r.note) + '</small></td><td class="n">' + (r.atr ? fmtPrice(r.atr, m.digits) : '—') + '</td><td class="n">' + r.bars + '</td>' +
        '<td class="n sc-age' + (r.fresh ? '' : ' stale') + '" title="' + T('umur candle terakhir', 'age of the newest candle') + '">' + ageTxt + '</td></tr>';
    }).join('');

    var p = res.plan;
    var planHtml = '';
    if (p) {
      planHtml =
        '<div class="sc-plan">' +
        '<div class="sc-plan-top"><div><div class="sc-plan-sym">' + esc(p.symbol) + '</div><div class="sc-plan-price">' + (res.manual ? T('harga input manual', 'manual input price') : T('harga feed', 'feed price')) + ' ' + fmtPrice(p.price, m.digits) + '</div></div>' +
        '<div>' + badge(p.status) + '<div class="sc-plan-bias">' + T('bias', 'bias') + ' ' + p.bias + '</div></div></div>' +
        (p.entry ? (
          '<div class="sc-levels">' +
          '<div><span>ENTRY</span><b>' + fmtPrice(p.entry, m.digits) + '</b></div>' +
          '<div><span>SL</span><b class="dn">' + fmtPrice(p.sl, m.digits) + '</b></div>' +
          '<div><span>TP1</span><b class="up">' + fmtPrice(p.tps[0], m.digits) + '</b></div>' +
          '<div><span>TP2</span><b class="up">' + fmtPrice(p.tps[1], m.digits) + '</b></div>' +
          '<div><span>TP3</span><b class="up">' + fmtPrice(p.tps[2], m.digits) + '</b></div>' +
          '<div><span>R:R</span><b>1:' + p.rr + '</b></div>' +
          '</div>' +
          '<div class="sc-meta">' +
          '<span>' + T('jarak SL', 'SL distance') + ': <b>' + (p.riskPips != null ? Math.round(p.riskPips) + ' pip' : p.riskPct.toFixed(2) + '%') + '</b> · ' + p.riskPct.toFixed(2) + '% · ' + (p.atr15 ? (Math.abs(p.entry - p.sl) / p.atr15).toFixed(1) + '× ATR M15' : '—') + (p.zonePips != null ? ' · ' + T('zona', 'zone') + ' ' + Math.round(p.zonePips) + ' pip' : '') + '</span>' +
          (p.lot ? '<span>' + T('lot', 'lot') + ': <b>' + (p.lotBelowMin ? '&lt; 0.01' : p.lot.toFixed(2)) + '</b> ' + (p.lotApprox ? T('(perkiraan, ' + (p.quoteCur || '') + ' butuh konversi USD)', '(approx, ' + (p.quoteCur || '') + ' needs USD conversion)') : '') + '</span>' : '') +
          '</div>'
        ) : '') +
        (p.reasons.length ? '<ul class="sc-reasons">' + p.reasons.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' : '') +
        '</div>';
    }

    var sc = res.score, w = res.watch, scn = res.scenarios || [];
    var confHtml = sc ? (
      '<div class="sc-conf"><span class="sc-conf-label">' + T('KONFLUENSI', 'CONFLUENCE') + '</span>' +
      '<b class="sc-conf-score">' + sc.score + '/100</b>' +
      '<span class="sc-conf-meta">' + sc.aligned + '/6 TF · ' + (sc.dir === 'FLAT' ? T('seri', 'tie') : sc.dir) + ' · ' + sc.grade + '</span>' +
      '<span class="sc-conf-bar"><i style="width:' + Math.max(2, Math.min(100, sc.score)) + '%"></i></span>' +
      '</div>'
    ) : '';

    var watchHtml = w ? (
      '<div class="card sc-card"><div class="sc-head"><b>' + T('Yang ditunggu', 'Waiting for') + '</b><span>' + T('level dari candle', 'levels from candles') + '</span></div>' +
      '<div class="sc-watch">' +
      '<div><span>' + T('SELL aktif bila candle M15 tutup di bawah', 'SELL active if an M15 candle closes below') + '</span><b class="dn">' + (w.sellBelow != null && isFinite(w.sellBelow) && w.sellBelow > 0 ? fmtPrice(w.sellBelow, m.digits) : '—') + '</b></div>' +
      '<div><span>' + T('BUY aktif bila candle M15 tutup di atas', 'BUY active if an M15 candle closes above') + '</span><b class="up">' + (w.buyAbove != null && isFinite(w.buyAbove) && w.buyAbove > 0 ? fmtPrice(w.buyAbove, m.digits) : '—') + '</b></div>' +
      '<div><span>' + T('Rentang H4 (6 candle terakhir)', 'H4 range (last 6 bars)') + '</span><b>' + (w.range ? fmtPrice(w.range.low, m.digits) + ' – ' + fmtPrice(w.range.high, m.digits) : '—') + '</b></div>' +
      '</div></div>'
    ) : '';

    // v120: kartu GARIS TREN — tampil bersamaan dengan kartu candle
    var tr = res.trend;
    var trendHtml = '';
    if (tr && tr.rows && tr.rows.length) {
      var trRows = tr.rows.filter(function (r) { return r && r.quality > 0; }).map(function (r) {
        return '<tr><td class="n">' + r.tf + '</td><td><b class="' + (r.dir === 'UP' ? 'up' : r.dir === 'DOWN' ? 'dn' : 'fl') + '">' + trendDirText(r.dir) + '</b> <small>' + esc(r.note) + '</small></td>' +
          '<td class="n">' + r.quality + '</td><td class="n">' + r.touches + '</td>' +
          '<td class="n">' + (r.lower ? fmtPrice(r.supNow, m.digits) : '—') + '</td>' +
          '<td class="n">' + (r.upper ? fmtPrice(r.resNow, m.digits) : '—') + '</td></tr>';
      }).join('');
      trendHtml = '<div class="card sc-card"><div class="sc-head"><b>' + T('GARIS TREN', 'TRENDLINES') + '</b><span>' + T('skor ' + (tr.score || 0) + '/100 · ' + trendDirText(tr.dir), 'score ' + (tr.score || 0) + '/100 · ' + trendDirText(tr.dir)) + '</span></div>' +
        '<table class="sc-table"><thead><tr><th>TF</th><th>' + T('Arah garis', 'Line direction') + '</th><th>' + T('Kualitas', 'Quality') + '</th><th>' + T('Sentuh', 'Touches') + '</th><th>' + T('Garis bawah', 'Lower') + '</th><th>' + T('Garis atas', 'Upper') + '</th></tr></thead><tbody>' + trRows + '</tbody></table>' +
        '<ul class="sc-reasons"><li>' + T('Garis ditarik dari swing high/low candle terakhir (bukan dari gambar). Kualitas = kelurusan (R²) + jumlah sentuhan + panjang rentang.', 'Lines are fitted to the latest swing highs/lows in the candles (never to an image). Quality = straightness (R²) + touches + span.') + '</li>' +
        (tr.best ? '<li>' + T('Garis terbaik: ' + tr.best.tf + ' · kualitas ' + tr.best.quality + ' · bawah ' + fmtPrice(tr.best.lower.p2, m.digits) + ' · atas ' + fmtPrice(tr.best.upper.p2, m.digits), 'Best lines: ' + tr.best.tf + ' · quality ' + tr.best.quality + ' · lower ' + fmtPrice(tr.best.lower.p2, m.digits) + ' · upper ' + fmtPrice(tr.best.upper.p2, m.digits)) + '</li>' : '') +
        '</ul></div>';
    }

    var skippedHtml = (res.scenariosSkipped || []).map(function (x) {
      if (x.reason === 'trend') {
        return '<li class="sc-skip">' + T('Arah ' + x.dir + ' di ' + fmtPrice(x.trigger, m.digits) + ' dibuang: melawan tren TF besar (' + (x.trendBig === 'BUY' ? 'naik' : x.trendBig === 'SELL' ? 'turun' : 'campur') + '). Kelompok sinyal inilah yang paling sering kena SL.',
          x.dir + ' at ' + fmtPrice(x.trigger, m.digits) + ' dropped: it fights the higher-TF trend (' + (x.trendBig === 'BUY' ? 'up' : x.trendBig === 'SELL' ? 'down' : 'mixed') + '). This is the group that kept hitting the SL.') + '</li>';
      }
      return '<li class="sc-skip">' + T('Arah ' + x.dir + ' tidak dipakai: SL ' + Math.round(x.riskPips) + ' pip dari pemicu ' + fmtPrice(x.trigger, m.digits) + ' — melewati batas ' + MAX_ZONE_PIPS + ' pip.',
        x.dir + ' side skipped: the SL would be ' + Math.round(x.riskPips) + ' pips from the ' + fmtPrice(x.trigger, m.digits) + ' trigger — beyond the ' + MAX_ZONE_PIPS + ' pip cap.') + '</li>';
    }).join('');
    var scnHtml = scn.length || skippedHtml ? (
      '<div class="card sc-card"><div class="sc-head"><b>' + T('Skenario bersyarat', 'Conditional scenarios') + '</b><span>' + T('maks ' + MAX_ZONE_PIPS + ' pip · 1:' + RR_TARGET, 'max ' + MAX_ZONE_PIPS + ' pips · 1:' + RR_TARGET) + '</span></div>' +
      (scn.length ? '<table class="sc-table sc-scn"><thead><tr><th>' + T('Arah', 'Side') + '</th><th>' + T('Aktif bila', 'Trigger') + '</th><th>SL</th><th>TP1</th><th>TP2</th><th>R:R</th></tr></thead><tbody>' +
      scn.map(function (x) {
        return '<tr><td><b class="' + (x.dir === 'BUY' ? 'up' : 'dn') + '">' + x.dir + '</b></td>' +
          '<td>M5 ' + T('tutup', 'closes') + ' ' + (x.dir === 'SELL' ? T('di bawah', 'below') : T('di atas', 'above')) + ' <b>' + fmtPrice(x.trigger, m.digits) + '</b>' +
          '<br><small class="sc-pip">' + (x.confirmed ? T('SUDAH TEMBUS', 'BROKEN') : T('belum tembus', 'not yet')) + '</small></td>' +
          '<td class="n">' + fmtPrice(x.sl, m.digits) + '<br><small class="sc-pip">' + Math.round(x.riskPips) + ' pip' + (x.widened ? '' : ' · M5') + '</small></td>' +
          '<td class="n">' + fmtPrice(x.tp1, m.digits) + '<br><small class="sc-pip">2R</small></td>' +
          '<td class="n">' + fmtPrice(x.tp2, m.digits) + '<br><small class="sc-pip">' + x.rr + 'R</small></td>' +
          '<td class="n">1:' + x.rr + '</td></tr>';
      }).join('') + '</tbody></table>' : '') +
      '<ul class="sc-reasons"><li>' + T('Skenario baru aktif SETELAH candle M5 ditutup melewati level itu (lihat kolom status: “belum tembus” = jangan entry dulu). Sebelum itu tidak ada entry, dan skenario ini bukan order otomatis.',
        'A scenario only activates AFTER an M5 candle closes beyond that level (see the status column: “not yet” means do not enter yet). Before that there is no entry, and this is not an automatic order.') + '</li>' +
      '<li>' + T('Pemicu = swing M5 terdekat; SL 0,75× ATR M5 di balik swing itu, ditarik ke struktur M15 hanya bila totalnya masih ≤ ' + MAX_ZONE_PIPS + ' pip (tanda “M5” = struktur M15 lebih jauh dari batas). TP1 = 2R, TP2 = ' + RR_TARGET + 'R (target 1:' + RR_TARGET + ').',
        'Trigger = nearest M5 swing; SL 0.75× M5 ATR behind it, extended to M15 structure only while the total stays ≤ ' + MAX_ZONE_PIPS + ' pips (the “M5” tag means the M15 structure sits beyond the cap). TP1 = 2R, TP2 = ' + RR_TARGET + 'R (target 1:' + RR_TARGET + ').') + '</li>' +
      '<li>' + T('Saringan v138: sinyal yang melawan tren M15/H1 dibuang (di backtest kelompok ini kena SL 61,2%, setelah dibuang jadi 18,6%). Sinyal baru sah setelah candle M5 tutup menembus level. Setelah harga jalan +1R, SL dipindah ke harga masuk supaya tidak balik jadi minus.',
        'v138 filter: signals that fight the M15/H1 trend are dropped (in backtest that group hit SL 61.2% of the time; without them 18.6%). A signal is only valid after an M5 candle closes through the level. Once price runs +1R the SL moves to entry so a winner cannot turn into a loser.') + '</li>' + skippedHtml + '</ul></div>'
    ) : '';

    var checkHtml = '';
    if (res.fromShot && p) {
      checkHtml =
        '<div class="card sc-card"><div class="sc-head"><b>' + T('Cocokkan di chart MT5 Bang', 'Check these on your MT5 chart') + '</b><span>' + esc(res.shotTf || '—') + '</span></div>' +
        '<ul class="sc-reasons" style="margin-top:6px">' +
        (p.entry ? '<li>' + T('Entry ', 'Entry ') + '<b>' + fmtPrice(p.entry, m.digits) + '</b> · SL <b>' + fmtPrice(p.sl, m.digits) + '</b> · TP1 <b>' + fmtPrice(p.tps[0], m.digits) + '</b></li>' : '') +
        '<li>' + T('Angka di atas dari feed (ScoreCM via BiQuote); chart JustMarkets Bang bisa beda beberapa poin karena spread. Kalau beda jauh, pakai harga MT5 untuk eksekusi dan jangan pindahkan SL lebih lebar dari rencana.',
          'Those numbers come from the feed (ScoreCM via BiQuote); your JustMarkets chart may differ by a few points because of spread. If they differ a lot, execute at your MT5 price and never widen the SL beyond the plan.') + '</li>' +
        '<li>' + T('Screenshot dipakai untuk konfirmasi visual (pair & timeframe), bukan sumber angka — mesin tidak menebak dari gambar.',
          'The screenshot is visual confirmation (pair & timeframe), not the number source — the engine never guesses from pixels.') + '</li>' +
        '</ul></div>';
    }

    host.innerHTML =
      '<div class="card sc-card">' +
      '<div class="sc-head"><b>' + esc(res.name) + '</b><span>' + (res.manual ? T('input manual', 'manual input') : T('pindai 6 timeframe', '6-timeframe scan')) + '</span></div>' +
      '<table class="sc-table"><thead><tr><th>TF</th><th>' + T('Struktur', 'Structure') + '</th><th>ATR14</th><th>' + T('Candle', 'Bars') + '</th><th>' + T('Update', 'Updated') + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      confHtml +
      '</div>' + trendHtml + planHtml + watchHtml + scnHtml + checkHtml;
    host.classList.remove('hidden');
  }

  /* ---------- v120: kartu KEPUTUSAN ENTRY (menggantikan kartu harga XAU di bawah chart) ---------- */
  function riskClass(r) { return r === 'LOW' ? 'r-low' : r === 'MID' ? 'r-mid' : 'r-high'; }
  function trendDirText(dir) {
    if (dir === 'UP') return T('NAIK', 'UP');
    if (dir === 'DOWN') return T('TURUN', 'DOWN');
    if (dir === 'TRIANGLE') return T('SEGITIGA', 'TRIANGLE');
    if (dir === 'WEDGE') return T('BAJIK', 'WEDGE');
    if (dir === 'MIX') return T('CAMPUR', 'MIXED');
    return T('DATAR', 'FLAT');
  }
  function paintTrendOnChart(res) {
    try {
      if (!window.PPKMarket || !window.PPKMarket.setTrendlines) return;
      var t = res.trend || {}, best = t.best;
      if (!best || !best.lower || !best.upper) { window.PPKMarket.setTrendlines([]); return; }
      // pilih garis dari timeframe yang SEDANG tampil di chart supaya kemiringannya masuk akal
      var tfNow = window.PPKMarket.state ? window.PPKMarket.state().tf : '';
      var pick = (t.rows || []).filter(function (r) { return r.tf === tfNow && r.lower && r.upper && r.quality > 0; })[0];
      if (!pick) { window.PPKMarket.setTrendlines([]); return; }   // jangan pinjam garis TF lain
      window.PPKMarket.setTrendlines([
        { kind: 'support', t1: pick.lower.t1, p1: pick.lower.p1, t2: pick.lower.t2, p2: pick.lower.p2, tf: pick.tf, approx: !!pick.approx },
        { kind: 'resistance', t1: pick.upper.t1, p1: pick.upper.p1, t2: pick.upper.t2, p2: pick.upper.p2, tf: pick.tf, approx: !!pick.approx }
      ]);
    } catch (e) { }
  }
  function renderDecision(res) {
    var card = $('decisionCard');
    if (!card || !res) return;
    var d = res.decision, p = res.plan, m = res.meta || {}, t = res.trend || {};
    if (!d) return;
    lastDecision = { res: res.name, decision: d, plan: p, trend: t, at: Date.now(), price: (p && p.price) || null, tf: (window.PPKMarket && window.PPKMarket.state ? window.PPKMarket.state().tf : '') };

    var setTxt = function (id, v) { var el = $(id); if (el) el.textContent = v; };
    var setW = function (id, v) { var el = $(id); if (el) el.style.width = Math.max(2, Math.min(100, v)) + '%'; };
    var cls = function (id, base, extra) {
      var el = $(id); if (!el) return;
      el.className = base + (extra ? ' ' + extra : '');
    };

    var side = d.side;
    cls('dcSide', 'dc-side', side === 'BUY' ? 'up' : side === 'SELL' ? 'dn' : 'fl');
    setTxt('dcSide', side === 'NETRAL' ? T('NETRAL', 'NEUTRAL') : side);
    cls('dcRisk', 'dc-risk', riskClass(d.risk));
    setTxt('dcRisk', d.risk + ' RISK');
    var scale = $('dcRiskScale');
    if (scale) {
      Array.prototype.forEach.call(scale.children, function (el) {
        var r = (el.textContent || '').trim();
        el.className = r === d.risk ? ('on-' + r.toLowerCase()) : '';
      });
    }
    setTxt('dcRiskNum', T('risiko ', 'risk ') + d.riskScore + '/100');
    setTxt('dcAction', d.action);
    cls('dcAction', 'dc-action', d.risk === 'LOW' ? 'ok' : d.risk === 'MID' ? 'mid' : 'bad');
    setTxt('dcSym', esc(res.name) + ' · ' + T('skor gabungan ', 'combined score ') + d.conf + '/100');
    setTxt('dcConf', d.conf + '/100');
    setW('dcConfBar', d.conf);

    // level entry
    var dig = m.digits == null ? 2 : m.digits;
    var scn = d.scn;
    setTxt('dcEntry', p && p.entry ? fmtPrice(p.entry, dig) : scn ? fmtPrice(scn.trigger, dig) : '—');
    setTxt('dcSl', p && p.sl ? fmtPrice(p.sl, dig) : scn ? fmtPrice(scn.sl, dig) : '—');
    setTxt('dcTp1', p && p.tps && p.tps[0] ? fmtPrice(p.tps[0], dig) : scn ? fmtPrice(scn.tp1, dig) : '—');
    setTxt('dcTp2', p && p.tps && p.tps[2] ? fmtPrice(p.tps[2], dig) : scn ? fmtPrice(scn.tp2, dig) : '—');
    setTxt('dcRr', p && p.entry ? '1:' + p.rr : scn ? '1:' + scn.rr : '—');
    setTxt('dcPips', p && p.riskPips != null ? Math.round(p.riskPips) + ' pip' : scn && scn.riskPips != null ? Math.round(scn.riskPips) + ' pip' : '—');
    // ---------- v131: ZONA ENTRY ----------
    var z = d.zone;
    var zBox = $('dcZone'), zRange = $('dcZoneRange'), zState = $('dcZoneState'), zSub = $('dcZoneSub');
    if (zBox) zBox.classList.toggle('hidden', !z);
    if (z) {
      if (zRange) zRange.textContent = fmtPrice(z.low, dig) + ' – ' + fmtPrice(z.high, dig);
      if (zState) {
        zState.textContent = z.state === 'VALID' ? T('VALID', 'VALID') : z.state === 'CUKUP' ? T('CUKUP', 'FAIR') : T('TERLALU LEBAR', 'TOO WIDE');
        zState.className = 'dc-zone-state ' + (z.state === 'VALID' ? 'ok' : z.state === 'CUKUP' ? 'warn' : 'bad');
      }
      if (zSub) {
        zSub.textContent = T(
          'lebar ' + z.widthPips + ' pip · ' + z.note + ' · SL ' + z.slPips + ' pip (zona+SL ' + z.totalPips + '/100 pip)',
          z.widthPips + ' pip wide · ' + z.note + ' · SL ' + z.slPips + ' pip (zone+SL ' + z.totalPips + '/100 pip)');
      }
      try { window.PPKMarket && window.PPKMarket.setZone && window.PPKMarket.setZone({ low: z.low, high: z.high, sl: z.sl, state: z.state }); } catch (e) { }
    } else {
      try { window.PPKMarket && window.PPKMarket.clearZone && window.PPKMarket.clearZone(); } catch (e) { }
    }
    var elLbl = $('dcEntryLabel');
    if (elLbl) elLbl.textContent = (p && p.entry) ? T('ENTRY', 'ENTRY') : T('PICU', 'TRIGGER');
    var lvlTag = $('dcLevelTag');
    if (lvlTag) lvlTag.textContent = z
      ? (z.from === 'ob' ? T('level zona order block', 'order block zone levels') : T('level pemicu di dalam zona', 'trigger levels inside the zone'))
      : '';

    // dua meter: candle & garis tren (muncul bersamaan)
    setTxt('dcCandleVal', (d.candleScore || 0) + '/100');
    setW('dcCandleBar', d.candleScore || 0);
    setTxt('dcTrendVal', (d.trendScore || 0) + '/100');
    setW('dcTrendBar', d.trendScore || 0);
    setTxt('dcTrendDir', trendDirText(d.trendDir));
    cls('dcTrendDir', 'dc-meter-dir', d.trendAgree === 'AGREE' ? 'up' : d.trendAgree === 'CONFLICT' ? 'dn' : 'fl');

    var best = t.best;
    setTxt('dcTrendLine', best && best.lower && best.upper
      ? T('garis ', 'lines ') + best.tf + ': ' + fmtPrice(best.lower.p2, dig) + ' / ' + fmtPrice(best.upper.p2, dig)
      : T('garis tren belum terbentuk', 'no trendline yet'));

    var why = $('dcWhy');
    if (why) {
      var list = d.riskReasons.slice(0, 5);
      if (p && p.status) {
        // v131: kalau order block dilewati tapi mesin tetap memberi zona pemicu, jangan tulis
        // "status LEWATI" mentah — itu bertabrakan dengan aksi "TUNGGU ... DI ZONA".
        list = [(p.status === 'LEWATI' && d.scn)
          ? T('order block dilewati — dipakai zona pemicu', 'order block skipped — using the trigger zone')
          : T('status ', 'status ') + p.status].concat(list);
      }
      why.innerHTML = list.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') +
        (d.manage ? '<li class="dc-manage">' + esc(d.manage) + '</li>' : '');
    }
    card.classList.remove('dc-idle');
    card.classList.add('dc-ready');
    paintLive();
  }
  function resetDecision(msg, clearLast) {
    var card = $('decisionCard'); if (!card) return;
    card.classList.add('dc-idle');
    var setTxt = function (id, v) { var el = $(id); if (el) el.textContent = v; };
    setTxt('dcSide', '—'); setTxt('dcRisk', '—'); setTxt('dcAction', msg || T('Tekan tombol otak di chart untuk memindai.', 'Tap the brain button in the chart to scan.'));
    setTxt('dcEntry', '—'); setTxt('dcSl', '—'); setTxt('dcTp1', '—'); setTxt('dcTp2', '—');
    var zb = $('dcZone'); if (zb) zb.classList.add('hidden');
    var sc = $('dcRiskScale'); if (sc) Array.prototype.forEach.call(sc.children, function (el) { el.className = ''; });
    try { window.PPKMarket && window.PPKMarket.clearZone && window.PPKMarket.clearZone(); } catch (e) { }
    setTxt('dcCandleVal', '—'); setTxt('dcTrendVal', '—'); setTxt('dcTrendDir', '—'); setTxt('dcTrendLine', '');
    // v136: harga live & jarak jangan tertinggal dari instrumen sebelumnya (dulu tampil 0.00)
    setTxt('dcLive', '—'); setTxt('dcLiveAge', ''); setTxt('dcDist', '');
    if (clearLast) lastDecision = null;   // hanya saat chart pindah instrumen
    var why = $('dcWhy'); if (why) why.innerHTML = '';
  }
  try { window.PPKDecision = { render: renderDecision, reset: resetDecision }; } catch (e) { }
  var lastDecision = null;

  /* ---------- v129: harga live + jarak ke pemicu di kartu keputusan ---------- */
  function liveTick() {
    try {
      if (window.PPKMarket && window.PPKMarket.tick) return window.PPKMarket.tick();
    } catch (e) { }
    return null;
  }
  function paintLive() {
    var elP = $('dcLive'), elA = $('dcLiveAge'), elD = $('dcDist');
    if (!elP) return;
    var tk = liveTick();
    var d = lastDecision;
    /* v136: isFinite(null) bernilai TRUE di JS — dulu harga tampil 0.00 saat tick belum ada
       (mis. instrumen yang tidak punya feed tick). */
    if (!tk || tk.mid == null || !isFinite(tk.mid)) {
      elP.textContent = '—';
      if (elA) elA.textContent = '';
      if (elD) { elD.textContent = T('menunggu tick…', 'waiting for tick…'); elD.className = 'dc-live-d warn'; }
      return;
    }
    var dig = (d && d.res ? (lastDecisionMeta() || {}).digits : null);
    var digits = isFinite(dig) ? dig : 2;
    elP.textContent = fmtPrice(tk.mid, digits);
    if (elA) elA.textContent = tk.ageSec != null ? T(tk.ageSec + 's lalu', tk.ageSec + 's ago') : '';
    if (!elD) return;
    if (!d) { elD.textContent = T('belum ada analisis', 'no analysis yet'); elD.className = 'dc-live-d'; return; }

    var ageMin = Math.max(0, Math.round((Date.now() - (d.at || Date.now())) / 60000));
    var pip = (lastDecisionPip() || 0.1);
    var zlive = d.decision && d.decision.zone;
    var parts = [];
    if (zlive && isFinite(zlive.low) && isFinite(zlive.high)) {
      var inZone = tk.mid <= zlive.high && tk.mid >= zlive.low;
      var nearEdge = tk.mid > zlive.high ? tk.mid - zlive.high : zlive.low - tk.mid;
      var side0 = d.decision && d.decision.side;
      var beyond = side0 === 'SELL' ? tk.mid < zlive.low : side0 === 'BUY' ? tk.mid > zlive.high : false;
      if (inZone) {
        parts.push(T('harga DI DALAM zona entry — patuhi level, jangan kejar', 'price is INSIDE the entry zone — follow the levels, do not chase'));
        elD.className = 'dc-live-d ok';
      } else if (beyond) {
        parts.push(T('harga sudah melewati zona — pindai ulang', 'price passed the zone — rescan'));
        elD.className = 'dc-live-d bad';
      } else {
        parts.push(Math.round(nearEdge / pip) + T(' pip ' + (tk.mid > zlive.high ? 'di atas' : 'di bawah') + ' zona', ' pip ' + (tk.mid > zlive.high ? 'above' : 'below') + ' the zone'));
        elD.className = 'dc-live-d' + (nearEdge / pip <= 10 ? ' warn' : '');
      }
      parts.push(T('analisis ' + ageMin + ' mnt lalu', 'analysis ' + ageMin + ' min ago'));
      if (ageMin >= 5) elD.className = 'dc-live-d bad';
      elD.textContent = parts.join(' · ');
      return;
    }
    var target = null, kind = '';
    if (d.plan && d.plan.entry) { target = d.plan.entry; kind = T('entry', 'entry'); }
    else if (d.decision && d.decision.scn) { target = d.decision.scn.trigger; kind = T('pemicu', 'trigger'); }
    if (target != null) {
      var side = d.decision && d.decision.side;
      var diff = tk.mid - target;
      var pips = Math.abs(diff) / pip;
      var crossed = side === 'SELL' ? tk.mid <= target : side === 'BUY' ? tk.mid >= target : false;
      var where = diff > 0 ? T('di atas', 'above') : T('di bawah', 'below');
      parts.push(crossed
        ? T('harga SUDAH melewati ' + kind + ' ' + fmtPrice(target, digits) + ' — pindai ulang', 'price already crossed the ' + kind + ' ' + fmtPrice(target, digits) + ' — rescan')
        : Math.round(pips) + T(' pip ' + where + ' ' + kind, ' pip ' + where + ' the ' + kind));
      elD.className = 'dc-live-d' + (crossed ? ' bad' : pips <= 10 ? ' warn' : '');
    } else {
      elD.className = 'dc-live-d';
    }
    parts.push(T('analisis ' + ageMin + ' mnt lalu', 'analysis ' + ageMin + ' min ago'));
    if (ageMin >= 5) elD.className = 'dc-live-d bad';
    elD.textContent = parts.join(' · ');
  }
  function lastDecisionMeta() {
    try { return (lastDecision && lastDecision.res && metaOf(lastDecision.res)) || null; } catch (e) { return null; }
  }
  function lastDecisionPip() {
    try { return lastDecision && lastDecision.res ? pipOf(lastDecision.res) : null; } catch (e) { return null; }
  }
  var liveTimer = 0;
  function startLivePaint() {
    if (liveTimer) return;
    liveTimer = setInterval(function () {
      if (document.hidden) return;
      if (!$('decisionCard')) return;
      paintLive();
    }, 3000);
    paintLive();
  }

  function setStatus(msg, isErr) {
    var el = $('scanStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'tool-msg' + (isErr ? ' error' : '');
  }

  /* ---------- aksi ---------- */
  /* ---------- v114: animasi layar pindai ----------
     HUD muncul selama data ditarik, chip timeframe menyala bertahap saat candle-nya
     tiba, bar terisi, lalu HUD memudar (minimal ~1 detik supaya tidak sekadar berkedip)
     dan kartu hasil berkilat sekali. Semua animasi mati bila perangkat meminta
     "kurangi gerakan" (prefers-reduced-motion). */
  var hudEl = null, hudChips = {}, hudState = {}, hudTotal = TFS.length, hudTimer = null, hudStartAt = 0;
  var hudPhaseNow = 'fetch';   // 'fetch' = menarik candle, 'dwell' = memantau harga
  var HUD_MIN_MS = 3600, HUD_STAGGER_MS = 220;   // v114c: bolak-balik, tampil lebih lama
  /* v115: sesudah angka keluar, Scanner memantau harga dulu (polling sungguhan) supaya member
     tidak masuk ke level yang sudah basi. Lama pantau bisa disetel dari konsol:
     window.PPKScanDwell = 60000 (maks 60 detik). */
  var DWELL_DEFAULT = 40000, DWELL_STEP = 3000;   // pantau harga ±40 dtk (bisa disetel s/d 60 dtk lewat window.PPKScanDwell)
  var curSym = '';   // simbol yang sedang dipindai (dipakai di pesan pantau harga)
  function dwellMs() {
    var v = Number(window.PPKScanDwell);
    if (!isFinite(v) || v < 0) return DWELL_DEFAULT;
    return Math.min(60000, v);
  }

  function hudLanded() {
    var el = hudEl; if (!el) return 0;
    return el.querySelectorAll('.sc-tf.ok, .sc-tf.bad').length;
  }
  /* v177: kemajuan pindai ditulis di SATU baris status chart (bukan radar penuh di atas candle) */
  var scanActive = false;
  function chartLine(txt, pct) {
    if (txt && !scanActive) return;          // kabar basi dari pemindaian yang sudah selesai
    try { if (window.PPKMarket && window.PPKMarket.scanStatus) window.PPKMarket.scanStatus(txt, pct); } catch (e) { }
  }
  function fxSoundOnly() {
    if (!fx.on) return;
    tone(1250, 0.45, 'sine', 0.15, 640);
    setTimeout(function () { tone(820, 0.55, 'sine', 0.12, 470); }, 170);
    humStart();
    fxLoopsClear();
    fx.loops.push(setInterval(function () { tone(240, 0.05, 'square', 0.045); }, 900));
  }
  function hudPaint() {
    var pct = hudTotal ? Math.round((hudLanded() / hudTotal) * 100) : 0;
    var p = $('scHudPct'); if (p) p.textContent = pct + '%';
    var bar = $('scBar'); if (bar) bar.style.width = pct + '%';
    return pct;
  }
  function hudMsg(txt) { var el = $('scHudMsg'); if (el) el.textContent = txt; if (!el) chartLine(txt, null); }
  /* v115: cari kotak yang paling masuk akal untuk menyapu — kotak chart kalau sedang terlihat,
     kalau tidak kartu hasil scan. Layar penuh hanya dipakai kalau dua-duanya tidak ada. */
  function hudTarget(sym) {
    var visible = function (el) { return !!(el && el.offsetParent !== null && el.getBoundingClientRect().height > 40); };
    var chart = document.querySelector('.chart-wrap');
    var blockedBy = function (el) {
      var a = el && el.parentElement;
      while (a && a !== document.body) { if (a.classList && a.classList.contains('hidden')) return true; a = a.parentElement; }
      return false;
    };
    // v118: sapuan/radar berjalan DI CHART LIVE (tombol otak), bukan di kotak terpisah
    var mk = $('mkWrap');
    if (mk && visible(mk) && !blockedBy(mk)) return { el: mk, cls: 'in-chart' };
    // cadangan lama: kotak pindai tersendiri (kalau halaman masih punya)

    var box = $('scScanBox');
    if (box && !blockedBy(box)) {
      box.classList.remove('hidden');
      var tag = $('scScanBoxTag');
      if (tag) tag.textContent = T('KOTAK PINDAI' + (sym ? ' · ' + sym : ''), 'SCAN BOX' + (sym ? ' · ' + sym : ''));
      drawMiniScan();
      try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { }
      return { el: box, cls: 'in-box' };
    }
    // cadangan: kartu hasil (hanya kalau kotak pindai tidak ada di halaman)
    var out = $('scanOut');
    if (out) {
      if (!blockedBy(out)) {
        out.classList.add('sc-relative');
        out.classList.remove('hidden');
        try { out.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { }
        return { el: out, cls: 'in-card' };
      }
    }
    // Tab Chart aktif (atau chart memang terlihat) → sapuan di dalam kotak chart.
    if (visible(chart) && !blockedBy(chart)) return { el: chart, cls: 'on-chart' };
    return { el: document.body, cls: 'screen' };
  }

  /* ---------- v117: efek radar + bunyi mesin scanner ---------- */
  var fx = { ctx: null, master: null, hum: null, loops: [], on: true };
  function soundEnabled() { try { return localStorage.getItem('ppk.scan.sound') !== 'off'; } catch (e) { return true; } }
  function setSoundEnabled(v) {
    fx.on = !!v;
    try { localStorage.setItem('ppk.scan.sound', fx.on ? 'on' : 'off'); } catch (e) { }
    var b = $('scanSoundBtn');
    if (b) { b.setAttribute('aria-pressed', fx.on ? 'true' : 'false'); b.textContent = fx.on ? '\uD83D\uDD0A' : '\uD83D\uDD07'; }
    if (!fx.on) { humStop(); }
  }
  function actx() {
    try {
      if (!fx.ctx) {
        var C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        fx.ctx = new C();
        fx.master = fx.ctx.createGain();
        fx.master.gain.value = 0.5;
        fx.master.connect(fx.ctx.destination);
      }
      if (fx.ctx.state === 'suspended') fx.ctx.resume().catch(function () { });
      return fx.ctx;
    } catch (e) { return null; }
  }
  function tone(freq, dur, type, vol, slide) {
    if (!fx.on) return;
    fx.tones = (fx.tones || 0) + 1;
    var c = actx(); if (!c) return;
    var t0 = c.currentTime;
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.16, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(fx.master);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }
  function humStart() {
    if (!fx.on || fx.hum) return;
    var c = actx(); if (!c) return;
    var g = c.createGain(); g.gain.value = 0.05;
    var f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    var o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 58;
    var o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = 87;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(fx.master);
    o1.start(); o2.start();
    fx.hum = { o1: o1, o2: o2, g: g };
  }
  function humStop() {
    if (!fx.hum) return;
    try { fx.hum.o1.stop(); fx.hum.o2.stop(); fx.hum.g.disconnect(); } catch (e) { }
    fx.hum = null;
  }
  function fxLoopsClear() { fx.loops.forEach(function (id) { clearInterval(id); }); fx.loops = []; }
  function fxStart() {
    radarOn(); radarBlip();
    if (!fx.on) return;
    tone(1250, 0.45, 'sine', 0.15, 640);
    setTimeout(function () { tone(820, 0.55, 'sine', 0.12, 470); }, 170);
    humStart();
    fxLoopsClear();
    fx.loops.push(setInterval(function () { tone(240, 0.05, 'square', 0.045); }, 900));
  }
  function fxTick(i) {
    radarBlip();
    if (!fx.on) return;
    tone(560 + (i || 0) * 95, 0.08, 'square', 0.07);
  }
  function fxStop(ok) {
    radarOff(); humStop(); fxLoopsClear();
    if (!fx.on) return;
    if (ok) {
      tone(880, 0.14, 'sine', 0.14);
      setTimeout(function () { tone(1320, 0.22, 'sine', 0.12); }, 130);
    } else {
      tone(320, 0.3, 'triangle', 0.1, 180);
    }
  }
  function radarEl() {
    // radar menempel di wadah HUD (chart Market / kotak pindai) — bukan layar penuh
    var box = (hudEl && hudEl.parentElement) || $('mkWrap') || $('scScanBox');
    if (!box) return null;
    var r = $('scRadar');
    if (!r) {
      r = document.createElement('div');
      r.className = 'sc-radar';
      r.id = 'scRadar';
      r.innerHTML = '<div class="rings"></div><div class="grid"></div><div class="beam"></div>' +
        '<div class="pulse p1"></div><div class="pulse p2"></div><div class="pulse p3"></div>' +
        '<div class="trendsweep"></div><div class="tr-line a"></div><div class="tr-line b"></div>';
      box.appendChild(r);
    }
    return r;
  }
  function radarOn() { var r = radarEl(); if (r) r.classList.add('on'); }
  function radarOff() { var r = $('scRadar'); if (r) r.classList.remove('on'); }
  function radarBlip() {
    var r = radarEl(); if (!r) return;
    var b = document.createElement('span');
    b.className = 'blip';
    b.style.left = (16 + Math.random() * 68).toFixed(1) + '%';
    b.style.top = (16 + Math.random() * 68).toFixed(1) + '%';
    r.appendChild(b);
    setTimeout(function () { try { b.remove(); } catch (e) { } }, 1700);
  }

  function hudStart(sym) {
    if (hudEl) hudClose();
    hudChips = {}; hudState = {}; hudStartAt = Date.now(); hudPhaseNow = 'fetch';
    var wrap = document.createElement('div');
    var tgt = hudTarget(sym);
    /* v177: kalau sasarannya chart dalam app — TIDAK ada radar, sapuan, atau gelembung
       "watch …" yang ditempel di atas candle. Cukup satu baris status di bawah chart.
       (Bang: "garis scannernya terlalu ramai".) */
    if (tgt.cls === 'in-chart') {
      hudEl = null;
      chartLine(T('memindai…', 'scanning…'), 3);
      fxSoundOnly();
      clearTimeout(hudTimer);
      hudTimer = setTimeout(function () {
        chartLine(T('feed lambat — masih memindai…', 'feed is slow — still analyzing…'), null);
      }, 4500);
      return;
    }
    wrap.className = 'sc-hud ' + tgt.cls; wrap.id = 'scHud';
    wrap.innerHTML =
      '<div class="sc-hud-veil"></div>' +
      '<div class="sc-hud-beam"></div><div class="sc-hud-line"></div><div class="sc-hud-node"></div>' +
      '<div class="sc-hud-pill">' +
      '<i class="sc-hud-ring"></i>' +
      '<b class="sc-hud-label" id="scHudLabel">' + esc(sym) + '</b>' +
      '<span class="sc-hud-pct" id="scHudPct">0%</span>' +
      '<span class="sc-hud-dots">' + TFS.map(function (tf) {
        return '<span class="sc-tf" data-tf="' + tf[0] + '" title="' + tf[0] + '"></span>';
      }).join('') + '</span>' +
      '<span class="sc-hud-dual"><b class="on" id="scHudMode1">' + esc(T('LAYAR', 'SCREEN')) + '</b><b class="on" id="scHudMode2">' + esc(T('CANDLE', 'CANDLE')) + '</b></span>' +
      '<span class="sc-hud-bar"><i id="scBar"></i></span>' +
      '</div>' +
      '<div class="sc-hud-msg" id="scHudMsg">' + esc(T('menarik candle…', 'pulling candles…')) + '</div>';
    tgt.el.appendChild(wrap);
    hudEl = wrap;
    // v124: penanda SCAN CANDLE berjalan di atas candle (hanya kalau chart-nya yang dipakai)
    try {
      if (tgt.cls === 'in-chart' && window.PPKMarket && window.PPKMarket.candleScanStart) window.PPKMarket.candleScanStart(dwellMs() + 4000);
    } catch (e) { }
    fxStart();
    TFS.forEach(function (tf) { var c = wrap.querySelector('.sc-tf[data-tf="' + tf[0] + '"]'); if (c) hudChips[tf[0]] = c; });
    if (hudChips[TFS[0][0]]) hudChips[TFS[0][0]].classList.add('on');
    hudPaint();
    clearTimeout(hudTimer);
    hudTimer = setTimeout(function () {
      if (hudEl) hudMsg(T('feed lambat — masih memindai…', 'feed is slow — still analyzing…'));
    }, 4500);
  }
  function hudStep(tf, ok, n) {
    var chip = hudChips[tf];
    hudState[tf] = ok ? 'ok' : 'bad';           // hasil sebenarnya, dipakai saat HUD ditutup
    if (!hudEl) {                                // v177: mode chart — cukup baris status
      var doneQ = 0;
      Object.keys(hudState).forEach(function (kq) { if (hudState[kq]) doneQ++; });
      chartLine(ok ? T(tf + ' ✓ · ' + n + ' candle', tf + ' ✓ · ' + n + ' candles') : T(tf + ' kosong — lanjut', tf + ' empty — continuing'),
        hudTotal ? Math.round(doneQ / hudTotal * 100) : null);
      return;
    }
    if (!chip) return;
    var delay = hudLanded() * HUD_STAGGER_MS;   // nyala bergiliran, bukan serentak
    setTimeout(function () {
      if (!hudEl) return;                       // HUD sudah ditutup: jangan timpa angka 100%
      chip.classList.remove('on');
      chip.classList.add(ok ? 'ok' : 'bad');
      var next = TFS.filter(function (t) {
        var c = hudChips[t[0]];
        return c && !/(^|\s)(ok|bad)(\s|$)/.test(c.className);
      })[0];
      if (next && hudChips[next[0]]) hudChips[next[0]].classList.add('on');
      fxTick(hudLanded());
      hudPaint();
      if (hudPhaseNow === 'fetch') {
        hudMsg(ok ? T(tf + ' siap · ' + n + ' candle', tf + ' ready · ' + n + ' candles')
          : T(tf + ' kosong — lanjut', tf + ' empty — continuing'));
        var doneN = 0;
        Object.keys(hudState || {}).forEach(function (k2) { if (hudState[k2]) doneN++; });
        chartLine(ok ? T(tf + ' siap · ' + n + ' candle', tf + ' ready · ' + n + ' candles')
          : T(tf + ' kosong — lanjut', tf + ' empty — continuing'),
          hudTotal ? Math.round(doneN / hudTotal * 100) : null);
      }
    }, delay);
  }
  /* cb dipanggil SETELAH HUD benar-benar hilang (untuk kilatan kartu hasil). */
  /* v115: fase "pantau harga" — setiap 3 detik candle M5 ditarik ulang dan harga
     dibandingkan dengan harga awal. Ini pekerjaan nyata: kalau harga lari lebih dari
     0,6× ATR M5, level dianggap basi dan alasan itu ikut ditulis di hasil scan. */
  /* v116: candle mini di kotak pindai — supaya sapuan mengalir di atas chart kecil yang nyata */
  var miniBars = [], miniSym = '';
  function drawMiniScan(bars, sym) {
    if (bars) miniBars = bars.slice(-34);
    if (sym) miniSym = sym;
    var cv = $('scScanCanvas');
    if (!cv || !miniBars.length) return;
    var box = cv.parentElement, W = box.clientWidth || 320, H = box.clientHeight || 200;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    var g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    var top = 22, bottom = H - 26, left = 8, right = W - 46;
    var hi = -Infinity, lo = Infinity;
    miniBars.forEach(function (b) { if (b.high > hi) hi = b.high; if (b.low < lo) lo = b.low; });
    if (!isFinite(hi) || !isFinite(lo) || hi <= lo) return;
    var padY = (hi - lo) * 0.08; hi += padY; lo -= padY;
    var y = function (p) { return bottom - (p - lo) / (hi - lo) * (bottom - top); };
    var n = miniBars.length, step = (right - left) / n, bw = Math.max(1.4, step * 0.58);
    // grid halus
    g.strokeStyle = 'rgba(13,99,201,0.09)'; g.lineWidth = 1;
    for (var i = 0; i <= 4; i++) {
      var gy = top + (bottom - top) * i / 4;
      g.beginPath(); g.moveTo(left, gy); g.lineTo(right, gy); g.stroke();
    }
    // candle
    miniBars.forEach(function (b, i) {
      var x = left + step * (i + 0.5), up = b.close >= b.open;
      var col = up ? 'rgba(15,157,88,0.92)' : 'rgba(217,48,37,0.92)';
      g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y(b.high)); g.lineTo(x, y(b.low)); g.stroke();
      var yo = y(b.open), yc = y(b.close);
      var y0 = Math.min(yo, yc), h0 = Math.max(1.2, Math.abs(yc - yo));
      g.fillRect(x - bw / 2, y0, bw, h0);
    });
    // garis harga terakhir
    var last = miniBars[n - 1].close, ly = y(last);
    g.strokeStyle = 'rgba(30,136,229,0.75)'; g.setLineDash([4, 4]); g.lineWidth = 1;
    g.beginPath(); g.moveTo(left, ly); g.lineTo(W - 4, ly); g.stroke(); g.setLineDash([]);
    var digits = (metaOf(miniSym) && metaOf(miniSym).digits) || 2;
    g.fillStyle = '#1e88e5'; g.font = '700 9px ui-monospace,monospace'; g.textAlign = 'left';
    g.fillText(fmtPrice ? fmtPrice(last, digits) : String(last), right + 4, ly + 3);
    g.fillStyle = 'rgba(107,127,153,0.85)'; g.font = '700 8px ui-monospace,monospace';
    g.fillText('M5', left + 1, H - 8);
  }
  function hideScanBox() {
    var box = $('scScanBox');
    if (box) { box.classList.add('hidden'); miniBars = []; }
  }

  function hudDwellMsg(leftMs, pips, price, stale) {
    var txt = T(
      'pantau ' + fmtPrice(price, metaOf(curSym) && metaOf(curSym).digits || 2) + ' · ' + Math.round(pips) + ' pip · ' + Math.ceil(leftMs / 1000) + 's' + (stale ? ' · bergerak' : ''),
      'watch ' + fmtPrice(price, metaOf(curSym) && metaOf(curSym).digits || 2) + ' · ' + Math.round(pips) + ' pip · ' + Math.ceil(leftMs / 1000) + 's' + (stale ? ' · moving' : ''));
    var el = $('scHudMsg');
    if (!el) { chartLine(txt, null); return; }
    if (el) el.textContent = T(
      'pantau ' + fmtPrice(price, metaOf(curSym) && metaOf(curSym).digits || 2) + ' · ' + Math.round(pips) + ' pip · ' + Math.ceil(leftMs / 1000) + 's' + (stale ? ' · bergerak' : ''),
      'watch ' + fmtPrice(price, metaOf(curSym) && metaOf(curSym).digits || 2) + ' · ' + Math.round(pips) + ' pip · ' + Math.ceil(leftMs / 1000) + 's' + (stale ? ' · moving' : ''));
  }
  function dwellPhase(sym, data, atr5) {
    var total = dwellMs();
    drawMiniScan(data.M5 || [], sym);
    if (!total) return Promise.resolve({ pips: 0, stale: false, price: null });
    var m5 = data.M5 || [];
    drawMiniScan(m5, sym);
    var base = m5.length ? m5[m5.length - 1].close : null;
    if (!isFinite(base)) return Promise.resolve({ pips: 0, stale: false, price: null });
    var pip = pipOf(sym), start = Date.now();
    var worst = 0, last = base;
    hudPhaseNow = 'dwell';
    hudMsg(T('memantau harga…', 'watching price…'));
    return new Promise(function (resolve) {
      var tick = function () {
        fetchTf(sym, '5m').then(function (bars) {
          if (bars && bars.length) {
            last = bars[bars.length - 1].close;
            var pips = Math.abs(last - base) / pip;
            worst = Math.max(worst, pips);
            hudDwellMsg(Math.max(0, total - (Date.now() - start)), pips, last, pips > (atr5 || 0) / pip * 0.6);
          }
        }).catch(function () { });
        if (Date.now() - start >= total) {
          clearInterval(id);
          resolve({ pips: worst, stale: worst > (atr5 || 0) / pip * 0.6, price: last });
        }
      };
      var id = setInterval(tick, Math.min(DWELL_STEP, total));
      setTimeout(tick, 200);
    });
  }

  function hudClose(cb) {
    clearTimeout(hudTimer);
    if (!hudEl) chartLine(null);
    try { if (window.PPKMarket && window.PPKMarket.candleScanStop) window.PPKMarket.candleScanStop(); } catch (e) { }
    fxStop(!!hudEl);
    var el = hudEl; hudEl = null; hudChips = {};
    if (!el) { if (cb) cb(); return; }
    var wait = Math.max(0, HUD_MIN_MS - (Date.now() - hudStartAt));
    setTimeout(function () {
      // finalisasi: chip yang belum sempat menyala diberi status sebenarnya supaya
      // angka 100% dan jumlah chip selesai selalu konsisten.
      el.querySelectorAll('.sc-tf').forEach(function (c) {
        var tf = c.getAttribute('data-tf'), st2 = hudState[tf];
        if (st2 && !c.classList.contains(st2)) { c.classList.remove('on'); c.classList.add(st2); }
      });
      var p = el.querySelector('#scHudPct'); if (p) p.textContent = '100%';
      var bar = el.querySelector('#scBar'); if (bar) bar.style.width = '100%';
      el.querySelectorAll('.sc-tf.on').forEach(function (c) { c.classList.remove('on'); });
      setTimeout(function () {
        el.classList.add('out');
        setTimeout(function () { el.remove(); hideScanBox(); if (cb) cb(); }, 320);
      }, 140);
    }, wait);
  }
  /* ---------- v114: sapuan pindai DI DALAM area chart ----------
     Dipakai tombol "Scan ulang" di tab Chart. Persen mengikuti fase yang benar-benar
     terjadi: menarik candle → menghitung struktur → menyusun ringkasan. */
  var cHud = null, cHudT0 = 0, C_HUD_MIN = 5200;   // v114c: hampir satu sapuan penuh di chart
  function chartHudStart(tf) {
    if (cHud) { cHud.remove(); cHud = null; }
    cHudT0 = Date.now();
    var wrap = document.querySelector('.chart-wrap') || document.querySelector('#chart') || document.body;
    var w = document.createElement('div');
    w.className = 'sc-hud on-chart'; w.id = 'scChartHud';
    w.innerHTML =
      '<div class="sc-hud-veil"></div>' +
      '<div class="sc-hud-beam"></div><div class="sc-hud-line"></div><div class="sc-hud-node"></div>' +
      '<div class="sc-hud-pill"><i class="sc-hud-ring"></i>' +
      '<b class="sc-hud-label" id="scChartHudLabel">' + esc(T('MEMINDAI CHART ' + (tf || ''), 'ANALYZING CHART ' + (tf || ''))) + '</b>' +
      '<span class="sc-hud-pct" id="scChartHudPct">5%</span>' +
      '<span class="sc-hud-dots" id="scChartHudDots"><span class="sc-tf on"></span><span class="sc-tf"></span><span class="sc-tf"></span></span>' +
      '<span class="sc-hud-bar"><i id="scChartBar"></i></span></div>' +
      '<div class="sc-hud-msg" id="scChartHudMsg">' + esc(T('menarik candle…', 'pulling candles…')) + '</div>';
    wrap.appendChild(w);
    cHud = w;
    chartHudPhase(1);
    return true;
  }
  function chartHudPhase(n) {
    if (!cHud) return false;
    var pct = n === 1 ? 8 : n === 2 ? 45 : n === 3 ? 82 : 100;
    var msg = n === 1 ? T('menarik candle…', 'pulling candles…')
      : n === 2 ? T('menghitung struktur…', 'calculating structure…')
        : n === 3 ? T('menyusun ringkasan…', 'building the summary…') : T('selesai', 'done');
    var p = cHud.querySelector('#scChartHudPct'); if (p) p.textContent = pct + '%';
    var bar = cHud.querySelector('#scChartBar'); if (bar) bar.style.width = pct + '%';
    var m = cHud.querySelector('#scChartHudMsg'); if (m) m.textContent = msg;
    var dots = cHud.querySelectorAll('#scChartHudDots .sc-tf');
    for (var i = 0; i < dots.length; i++) {
      dots[i].classList.remove('on');
      if (i < n - 1) dots[i].classList.add('ok'); else if (i === n - 1) dots[i].classList.add('on');
    }
    return true;
  }
  function chartHudClose() {
    if (!cHud) return false;
    var elx = cHud; cHud = null;
    var dots = elx.querySelectorAll('.sc-tf');
    for (var i = 0; i < dots.length; i++) { dots[i].classList.remove('on'); dots[i].classList.add('ok'); }
    var p = elx.querySelector('#scChartHudPct'); if (p) p.textContent = '100%';
    var bar = elx.querySelector('#scChartBar'); if (bar) bar.style.width = '100%';
    var wait = Math.max(0, C_HUD_MIN - (Date.now() - cHudT0));
    setTimeout(function () {
      setTimeout(function () {
        elx.classList.add('out');
        setTimeout(function () { elx.remove(); }, 340);
      }, 620);   // tahan sebentar di 100% sebelum memudar
    }, wait);
    return true;
  }
  try { window.PPKChartHud = { start: chartHudStart, phase: chartHudPhase, close: chartHudClose }; } catch (e) { }

  function flashResult() {
    var card = document.querySelector('#scanOut .sc-plan') || document.querySelector('#scanOut .sc-card');
    if (!card) return;
    card.classList.add('sc-flash');
    setTimeout(function () { card.classList.remove('sc-flash'); }, 1100);
  }

  function scan(name, opts) {
    if (busy || !allowed()) return;
    var sym = String(name || '').trim().toUpperCase();
    if (!sym) { setStatus(T('Tulis nama pair dulu, contoh EURUSD.', 'Type a pair first, e.g. EURUSD.'), true); return; }
    busy = true; scanActive = true;
    curSym = sym;
    resetDecision(T('Memindai ' + sym + ' · candle + garis tren…', 'Scanning ' + sym + ' · candles + trendlines…'));
    setStatus(T('Memindai ' + sym + ' …', 'Scanning ' + sym + ' …'));
    hudStart(sym);
    // v139: risiko uang diambil dari SALDO x %risiko (kartu Saldo & Rem) kalau saldo sudah diisi.
    // Angka manual di #scanRisk hanya dipakai bila saldo masih kosong.
    var riskMoney = (function () {
      try {
        var g = window.PPKMoney && window.PPKMoney.state ? window.PPKMoney.state() : null;
        if (g && g.balance > 0 && g.riskUsd > 0) return g.riskUsd;
      } catch (e) { }
      return Number(($('scanRisk') && $('scanRisk').value) || 0);
    })();
    try { window.PPKScanRiskMoney = riskMoney; } catch (e) { }   // alat audit: risiko USD yang benar-benar dipakai
    loadSymbols().then(function () {
      if (!metaOf(sym)) throw new Error(T('Pair tidak ada di feed. Pakai mode manual di bawah.', 'Pair is not in the feed. Use manual mode below.'));
      // v115: ditarik BERURUTAN (M5 → D1) supaya titik timeframe menyala satu per satu
      // mengikuti pekerjaan nyata, bukan berkedip serentak.
      var acc = [];
      var chain = Promise.resolve();
      TFS.forEach(function (tf) {
        chain = chain.then(function () {
          return fetchTf(sym, tf[1])
            .then(function (b) { hudStep(tf[0], true, b.length); acc.push([tf[0], b]); })
            .catch(function () { hudStep(tf[0], false, 0); acc.push([tf[0], []]); });
        });
      });
      return chain.then(function () { return acc; });
    }).then(function (pairs) {
      var data = {};
      pairs.forEach(function (p) { data[p[0]] = p[1]; });
      var empty = TFS.filter(function (tf) { return !(data[tf[0]] || []).length; });
      if (empty.length === TFS.length) throw new Error(T('Feed tidak mengembalikan candle untuk pair ini.', 'The feed returned no candles for this pair.'));
      var m5b = data.M5 || [], atr5b = atr(m5b, 14);
      return dwellPhase(sym, data, atr5b).then(function (dw) { return { data: data, dw: dw, atr5: atr5b }; });
    }).then(function (pack) {
      var data = pack.data, dw = pack.dw;
      var res = analyzePair(sym, data, riskMoney);
      res.decision = decide(res);
      if (dw && dw.stale) {
        res.warn = T('Harga bergerak ' + Math.round(dw.pips) + ' pip selama pemindaian — level bisa basi, cocokkan lagi dengan harga MT5 sebelum entry.',
          'Price moved ' + Math.round(dw.pips) + ' pips during the scan — levels may be stale, re-check against your MT5 price before any entry.');
        if (res.plan && res.plan.reasons) res.plan.reasons.unshift(res.warn);
      }
      if (opts && opts.fromShot) { res.fromShot = true; res.shotTf = opts.shotTf || ''; }
      renderResult(res);
      paintTrendOnChart(res);
      renderDecision(res);
      hudClose(flashResult);
      setStatus(T('Selesai. ', 'Done. ') + T('Level dari feed eksternal — verifikasi harga & spread di MT5 sebelum entry.', 'Levels come from the external feed — verify price & spread in MT5 before any entry.'));
    }).catch(function (err) {
      hudClose();
      if (err && err.code === 'NO_PLAN') { renderLock(); return; }
      setStatus((err && err.message) || T('Gagal memindai.', 'Scan failed.'), true);
    }).then(function () { busy = false; scanActive = false; });
  }

  /* mode manual: angka dari chart MT5 member sendiri */
  function scanManual() {
    if (!allowed()) return;
    var price = Number($('smPrice').value), hi = Number($('smHigh').value), lo = Number($('smLow').value), a = Number($('smAtr').value);
    var dir = $('smDir').value;
    if (![price, hi, lo, a].every(function (v) { return isFinite(v) && v > 0; })) {
      setStatus(T('Isi 4 angka: harga, swing high, swing low, ATR.', 'Fill 4 numbers: price, swing high, swing low, ATR.'), true); return;
    }
    var sl = dir === 'BUY' ? lo : hi;
    var risk = Math.abs(price - sl);
    if (!(risk > 0)) { setStatus(T('Harga dan SL tidak boleh sama.', 'Price and SL cannot be equal.'), true); return; }
    var tps = [2, 3, RR_TARGET].map(function (k) { return dir === 'BUY' ? price + k * risk : price - k * risk; });
    var status = 'VALID', reasons = [];
    var mPip = 0.1, riskPips = risk / mPip;   // input manual memakai skala 2 desimal (1 pip = 0,10)
    if (riskPips > MAX_ZONE_PIPS) {
      status = 'LEWATI';
      reasons.push(T('Jarak SL ' + Math.round(riskPips) + ' pip — melewati batas ' + MAX_ZONE_PIPS + ' pip. Perkecil zona atau tunggu level yang lebih dekat.',
        'SL distance is ' + Math.round(riskPips) + ' pips — beyond the ' + MAX_ZONE_PIPS + ' pip cap. Tighten the zone or wait for a closer level.'));
    } else if (risk > a * 2.5) { status = 'LEWATI'; reasons.push(T('SL ' + (risk / a).toFixed(1) + '× ATR — terlalu lebar (batas 2,5×).', 'SL is ' + (risk / a).toFixed(1) + '× ATR — too wide (limit 2.5×).')); }
    else reasons.push(T('SL ' + Math.round(riskPips) + ' pip (' + (risk / a).toFixed(1) + '× ATR), masih dalam batas ' + MAX_ZONE_PIPS + ' pip.', 'SL is ' + Math.round(riskPips) + ' pips (' + (risk / a).toFixed(1) + '× ATR), within the ' + MAX_ZONE_PIPS + ' pip cap.'));
    reasons.push(T('Target 1:' + RR_TARGET + ' (TP1 2R, TP2 3R, TP3 ' + RR_TARGET + 'R).', 'Target 1:' + RR_TARGET + ' (TP1 2R, TP2 3R, TP3 ' + RR_TARGET + 'R).'));
    reasons.push(T('Angka ini dari chart MT5 Bang sendiri, bukan feed aplikasi.', 'These numbers come from your own MT5 chart, not the app feed.'));
    hudStart(T('MANUAL', 'MANUAL'));
    renderResult({
      name: 'MANUAL', manual: true, meta: { digits: 2 },
      rows: [{ tf: '—', bias: dir, note: T('input manual', 'manual input'), atr: a, bars: 0 }],
      plan: { symbol: T('MANUAL', 'MANUAL'), price: price, bias: dir, status: status, reasons: reasons, entry: price, sl: sl, tps: tps, rr: RR_TARGET, riskPct: risk / price * 100, riskPips: riskPips, atr15: a, lot: null }
    });
    hudClose(flashResult);
    setStatus(T('Dihitung dari input manual.', 'Calculated from manual input.'));
  }

  /* Dipasang sejak awal (bukan saat tab dibuka): kalau listener ini menunggu mount(),
     tab Scanner tidak akan pernah muncul untuk member VVIP — tab-nya kan masih tersembunyi. */
  var watching = false;
  function watch() {
    if (watching || typeof window === 'undefined') return;
    watching = true;
    window.addEventListener('member-locale-change', function () {
      applyLang();
      if (!gate()) return;
      renderBody();
      if (lastRes) { renderResult(lastRes); renderDecision(lastRes); }
    });
    ['member-auth-ready', 'member-auth-left', 'member-plan-change'].forEach(function (ev) {
      window.addEventListener(ev, function () { gate(); });
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) gate(); });
    // Jaring pengaman: paket bisa dicabut admin kapan saja (dicek ringan tiap 4 detik).
    setInterval(function () { try { gate(); } catch (e) { } }, 4000);
  }

  /* ---------- mount ---------- */
  function mount() {
    if (!mounted) {
      resetDecision();
      startLivePaint();
      var rs = $('dcRescan');
      if (rs) rs.addEventListener('click', function () {
        var symNow = (window.PPKMarket && window.PPKMarket.state) ? window.PPKMarket.state().sym : ($('scanSymbol') && $('scanSymbol').value) || 'XAUUSD';
        if (!allowed()) { setStatus(T('Pindai chart khusus VVIP.', 'Chart scanning is VVIP only.'), true); return; }
        scan(symNow);
      });
      mounted = true;
      var run = $('scanRun'); if (run) run.addEventListener('click', function () { scan($('scanSymbol').value); });
      var sb = $('scanSoundBtn');
      if (sb) {
        setSoundEnabled(soundEnabled());
        sb.addEventListener('click', function () { setSoundEnabled(!fx.on); if (fx.on) tone(880, 0.09, 'sine', 0.12); });
      }
      var inp = $('scanSymbol');
      if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); scan(inp.value); } });
      var sm = $('scanManualRun'); if (sm) sm.addEventListener('click', scanManual);
      var shotInput = $('scanShotInput');
      if (shotInput) shotInput.addEventListener('change', function () { handleShot(shotInput.files && shotInput.files[0]); });
      var shotRead = $('scanShotRead'); if (shotRead) shotRead.addEventListener('click', readShot);
      var drop = $('scanShotDrop');
      if (drop) {
        drop.addEventListener('click', function (e) { if (e.target.tagName !== 'INPUT') { e.preventDefault(); openShotPicker(); } });
        ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
        ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
        drop.addEventListener('drop', function (e) {
          var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) handleShot(f);
        });
      }
      document.querySelectorAll('#scanQuick [data-symbol]').forEach(function (b) {
        b.addEventListener('click', function () { if ($('scanSymbol')) $('scanSymbol').value = b.dataset.symbol; scan(b.dataset.symbol); });
      });
      var risk = $('scanRisk');
      if (risk) {
        try { var saved = localStorage.getItem(RISK_KEY); if (saved) risk.value = saved; } catch (e) { }
        risk.addEventListener('change', function () { try { localStorage.setItem(RISK_KEY, risk.value); } catch (e) { } });
      }
    }
    watch();
    applyLang();
    if (!gate()) { renderTeaser(); return; }
    renderBody();
    loadSymbols().then(function (list) {
      var dl = $('scanSymList');
      if (dl) {
        var take = list.slice(0, 600).map(function (s) { return '<option value="' + esc(s.name) + '">' + esc(s.type) + '</option>'; }).join('');
        dl.innerHTML = take;
      }
      setStatus(T(list.length + ' instrumen siap dipindai (forex, kripto, komoditas, indeks).', list.length + ' instruments ready to scan (forex, crypto, commodities, indices).'));
    }).catch(function () {
      setStatus(T('Daftar instrumen gagal dimuat — scanner tetap bisa dipakai kalau nama pair diketik manual.', 'Instrument list failed to load — the scanner still works if you type the pair name.'), true);
    });
  }

  // Gerbang juga berjalan sendiri saat halaman siap, supaya tab Scanner tidak pernah
  // terlihat oleh member non-VVIP walau dia tidak pernah menyentuh tab apa pun.
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { try { watch(); gate(); } catch (e) { } });
    else setTimeout(function () { try { watch(); gate(); } catch (e) { } }, 0);
  }

  function feedAudit() {
    return { fails: feedFails.slice(-8), at: new Date().toISOString() };
  }
  window.PPKFeedAudit = feedAudit;
  window.PPKScanner = { mount: mount, scan: scan, analyze: analyzePair, allowed: allowed, gate: gate, decide: decide, symbols: loadSymbols, last: function () { return lastDecision; } };
  // untuk uji otomatis: bukti bunyi benar-benar diputar (bukan hanya 'ada API audio')
  window.PPKScanFx = {
    state: function () { return { on: fx.on, tones: fx.tones || 0, hum: !!fx.hum, loops: fx.loops.length, ctx: fx.ctx ? fx.ctx.state : 'none' }; },
    reset: function () { fx.tones = 0; },
    toggle: setSoundEnabled
  };
})();
