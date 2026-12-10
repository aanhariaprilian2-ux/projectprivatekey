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
  function fetchJson(pathAndQuery) {
    var url = fnUrl();
    if (!url) return Promise.reject(Object.assign(new Error(T('Konfigurasi Supabase belum diisi.', 'Supabase configuration is missing.')), { code: 'NO_CONFIG' }));
    return authHeaders().then(function (h) {
      return fetch(url + pathAndQuery, { headers: h, cache: 'no-store' });
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          throw Object.assign(new Error(j.error || T('Akses scanner hanya untuk paket VVIP.', 'Scanner access is VVIP only.')), { code: 'NO_PLAN' });
        });
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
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
      var sec = $('viewScanner');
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
      var sec = $('viewScanner');
      if (sec && !sec.classList.contains('hidden')) { try { mount(); } catch (e) { } }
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
    var q = '?symbol=' + encodeURIComponent(name) + '&interval=' + encodeURIComponent(iv) + '&limit=300';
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
     Skenario dengan R:R di bawah 1:1 dibuang (aturan lama tetap berlaku). */
  function scenarios(data, price, atr15) {
    if (!isFinite(price) || !atr15 || atr15 <= 0) return [];
    var w = watchLevels(data, price);
    if (!w) return [];
    var buf = atr15 * 0.5, out = [];
    function push(dir, trigger, barrier) {
      if (!isFinite(trigger)) return;
      var sl = dir === 'SELL' ? trigger + buf : trigger - buf;
      if (isFinite(barrier)) sl = dir === 'SELL' ? Math.max(sl, barrier + buf) : Math.min(sl, barrier - buf);
      var risk = Math.abs(trigger - sl);
      if (!(risk > 0)) return;
      var tp1 = dir === 'SELL' ? trigger - risk : trigger + risk;
      var tp2 = dir === 'SELL' ? trigger - 2 * risk : trigger + 2 * risk;
      var rr = Math.abs(tp1 - trigger) / risk;
      if (!(rr >= 1)) return;
      out.push({ dir: dir, trigger: trigger, sl: sl, tp1: tp1, tp2: tp2, risk: risk, rr: rr });
    }
    push('SELL', w.sellBelow, w.buyAbove);
    push('BUY', w.buyAbove, w.sellBelow);
    return out;
  }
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
    var atr15pre = rowM15 ? rowM15.atr : null;
    res.score = confluence(res.rows);
    res.watch = watchLevels(data, price);
    res.scenarios = scenarios(data, price, atr15pre);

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
    var r1 = entry + (bias === 'BUY' ? 1 : -1) * riskDist;
    plan.entry = entry; plan.sl = sl;
    plan.tps = [r1, entry + (bias === 'BUY' ? 2 : -2) * riskDist, entry + (bias === 'BUY' ? 3 : -3) * riskDist];
    plan.rr = 3;
    plan.riskPct = (riskDist / price) * 100;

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
    if (zoneBroken) {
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
    foot: ['Level dihitung dari feed eksternal (ScoreCM via BiQuote), bukan harga JustMarkets — selalu cocokkan harga & spread di MT5 sebelum entry. Scanner tidak mengirim order dan tidak menjanjikan hasil. SL selalu di balik zona + buffer ATR; setup dengan SL lebih lebar dari 2,5× ATR M15 ditandai LEWATI, bukan dipersempit.',
      'Levels are calculated from the external feed (ScoreCM via BiQuote), not JustMarkets prices — always match price & spread in MT5 before any entry. The scanner sends no orders and promises no results. The SL always sits behind the zone plus an ATR buffer; setups with an SL wider than 2.5× M15 ATR are marked SKIP, never squeezed.']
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
    document.querySelectorAll('#viewScanner [data-scan-i18n]').forEach(function (el) {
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
      '<p>' + T('Tab Scanner kelihatan, tapi isinya khusus member VVIP. Fitur lain — chart, sinyal, analyzer, news, kalkulator — tetap bisa Bang pakai seperti biasa.',
        'The Scanner tab is visible, but its content is VVIP-only. Everything else — chart, signals, analyzer, news, calculator — keeps working as usual.') + '</p>' +
      '<ul>' + bullets.map(function (b) {
        return '<li><i>' + b[0] + '</i><span><b>' + esc(b[1]) + '</b><br>' + esc(b[2]) + '</span></li>';
      }).join('') + '</ul>' +
      '<div class="sc-tease-cta">' +
      '<button class="mini-primary" type="button" id="scanTeaseAsk">' + T('Langganan VVIP', 'Get VVIP') + '</button>' +
      '<button class="mini-secondary" type="button" id="scanTeaseBack">' + T('Kembali', 'Back') + '</button>' +
      '</div>' +
      '<small>' + T('Status akun Bang sekarang: ', 'Your current account status: ') + '<b>' + esc(planLabel()) + '</b>. ' +
      T('Minta admin mengaktifkan paket VVIP untuk akun ini, lalu buka ulang tab Scanner.', 'Ask the admin to enable VVIP for this account, then reopen the Scanner tab.') + '</small>';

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

  function fmtPrice(v, digits) { if (!isFinite(Number(v))) return '—'; return Number(v).toFixed(Math.max(2, Math.min(6, digits || 2))); }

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
          '<span>' + T('jarak SL', 'SL distance') + ': <b>' + p.riskPct.toFixed(2) + '%</b> · ' + (p.atr15 ? (Math.abs(p.entry - p.sl) / p.atr15).toFixed(1) + '× ATR M15' : '—') + '</span>' +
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
      '<div><span>' + T('SELL aktif bila candle M15 tutup di bawah', 'SELL active if an M15 candle closes below') + '</span><b class="dn">' + (isFinite(w.sellBelow) ? fmtPrice(w.sellBelow, m.digits) : '—') + '</b></div>' +
      '<div><span>' + T('BUY aktif bila candle M15 tutup di atas', 'BUY active if an M15 candle closes above') + '</span><b class="up">' + (isFinite(w.buyAbove) ? fmtPrice(w.buyAbove, m.digits) : '—') + '</b></div>' +
      '<div><span>' + T('Rentang H4 (6 candle terakhir)', 'H4 range (last 6 bars)') + '</span><b>' + (w.range ? fmtPrice(w.range.low, m.digits) + ' – ' + fmtPrice(w.range.high, m.digits) : '—') + '</b></div>' +
      '</div></div>'
    ) : '';

    var scnHtml = scn.length ? (
      '<div class="card sc-card"><div class="sc-head"><b>' + T('Skenario bersyarat', 'Conditional scenarios') + '</b><span>' + T('bukan order', 'not an order') + '</span></div>' +
      '<table class="sc-table sc-scn"><thead><tr><th>' + T('Arah', 'Side') + '</th><th>' + T('Aktif bila', 'Trigger') + '</th><th>SL</th><th>TP1</th><th>TP2</th><th>R:R</th></tr></thead><tbody>' +
      scn.map(function (x) {
        return '<tr><td><b class="' + (x.dir === 'BUY' ? 'up' : 'dn') + '">' + x.dir + '</b></td>' +
          '<td>M15 ' + T('tutup', 'closes') + ' ' + (x.dir === 'SELL' ? T('di bawah', 'below') : T('di atas', 'above')) + ' <b>' + fmtPrice(x.trigger, m.digits) + '</b></td>' +
          '<td class="n">' + fmtPrice(x.sl, m.digits) + '</td><td class="n">' + fmtPrice(x.tp1, m.digits) + '</td><td class="n">' + fmtPrice(x.tp2, m.digits) + '</td><td class="n">1:' + x.rr.toFixed(1) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<ul class="sc-reasons"><li>' + T('Skenario baru aktif SETELAH candle M15 ditutup melewati level itu. Sebelum itu tidak ada entry, dan skenario ini bukan order otomatis.',
        'A scenario only activates AFTER an M15 candle closes beyond that level. Before that there is no entry, and this is not an automatic order.') + '</li>' +
      '<li>' + T('SL = swing berlawanan terdekat + 0,5× ATR M15; TP dihitung 1R dan 2R dari jarak SL. Skenario dengan R:R di bawah 1:1 dibuang.',
        'SL = nearest opposite swing + 0.5× M15 ATR; TPs are 1R and 2R of the SL distance. Scenarios below 1:1 R:R are discarded.') + '</li></ul></div>'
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
      '</div>' + planHtml + watchHtml + scnHtml + checkHtml;
    host.classList.remove('hidden');
  }

  function setStatus(msg, isErr) {
    var el = $('scanStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'tool-msg' + (isErr ? ' error' : '');
  }

  /* ---------- aksi ---------- */
  function scan(name, opts) {
    if (busy || !allowed()) return;
    var sym = String(name || '').trim().toUpperCase();
    if (!sym) { setStatus(T('Tulis nama pair dulu, contoh EURUSD.', 'Type a pair first, e.g. EURUSD.'), true); return; }
    busy = true;
    setStatus(T('Memindai ' + sym + ' …', 'Scanning ' + sym + ' …'));
    var riskMoney = Number(($('scanRisk') && $('scanRisk').value) || 0);
    loadSymbols().then(function () {
      if (!metaOf(sym)) throw new Error(T('Pair tidak ada di feed. Pakai mode manual di bawah.', 'Pair is not in the feed. Use manual mode below.'));
      return Promise.all(TFS.map(function (tf) {
        return fetchTf(sym, tf[1]).then(function (b) { return [tf[0], b]; }).catch(function () { return [tf[0], []]; });
      }));
    }).then(function (pairs) {
      var data = {};
      pairs.forEach(function (p) { data[p[0]] = p[1]; });
      var empty = TFS.filter(function (tf) { return !(data[tf[0]] || []).length; });
      if (empty.length === TFS.length) throw new Error(T('Feed tidak mengembalikan candle untuk pair ini.', 'The feed returned no candles for this pair.'));
      var res = analyzePair(sym, data, riskMoney);
      if (opts && opts.fromShot) { res.fromShot = true; res.shotTf = opts.shotTf || ''; }
      renderResult(res);
      setStatus(T('Selesai. ', 'Done. ') + T('Level dari feed eksternal — verifikasi harga & spread di MT5 sebelum entry.', 'Levels come from the external feed — verify price & spread in MT5 before any entry.'));
    }).catch(function (err) {
      if (err && err.code === 'NO_PLAN') { renderLock(); return; }
      setStatus((err && err.message) || T('Gagal memindai.', 'Scan failed.'), true);
    }).then(function () { busy = false; });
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
    var tps = [risk, 2 * risk, 3 * risk].map(function (r) { return dir === 'BUY' ? price + r : price - r; });
    var status = 'VALID', reasons = [];
    if (risk > a * 2.5) { status = 'LEWATI'; reasons.push(T('SL ' + (risk / a).toFixed(1) + '× ATR — terlalu lebar (batas 2,5×).', 'SL is ' + (risk / a).toFixed(1) + '× ATR — too wide (limit 2.5×).')); }
    else reasons.push(T('SL ' + (risk / a).toFixed(1) + '× ATR, masih dalam batas.', 'SL is ' + (risk / a).toFixed(1) + '× ATR, within the limit.'));
    reasons.push(T('Angka ini dari chart MT5 Bang sendiri, bukan feed aplikasi.', 'These numbers come from your own MT5 chart, not the app feed.'));
    renderResult({
      name: 'MANUAL', manual: true, meta: { digits: 2 },
      rows: [{ tf: '—', bias: dir, note: T('input manual', 'manual input'), atr: a, bars: 0 }],
      plan: { symbol: T('MANUAL', 'MANUAL'), price: price, bias: dir, status: status, reasons: reasons, entry: price, sl: sl, tps: tps, rr: 3, riskPct: risk / price * 100, atr15: a, lot: null }
    });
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
      if (lastRes) renderResult(lastRes);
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
      mounted = true;
      var run = $('scanRun'); if (run) run.addEventListener('click', function () { scan($('scanSymbol').value); });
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

  window.PPKScanner = { mount: mount, scan: scan, analyze: analyzePair, allowed: allowed, gate: gate };
})();
