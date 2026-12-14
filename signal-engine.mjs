/* ProjectPrivateKey — mesin sinyal server (v98)
 *
 * Tujuan: satu sumber sinyal untuk semua member. Mesin ini dijalankan oleh Supabase Edge
 * Function (jadwal tiap menit), bukan di HP member, lalu hasilnya disimpan di tabel
 * `ppk_signals`. Aplikasi member hanya MEMBACA, jadi sinyal admin = sinyal member.
 *
 * Mesin ini sengaja tanpa DOM dan tanpa localStorage supaya bisa jalan di Deno/Node.
 * Aturan yang dipakai sama dengan aplikasi:
 *   • urutan prioritas kandidat: OB → zona SND → SNR → sweep → ikut tren
 *   • harga wajib sudah masuk zona/level (v97) dan entry = harga pasar saat itu
 *   • TP selalu kelipatan risiko (1R..5R, OB 1R..8R) → R:R minimal 1:1
 *   • batas risiko mode Normal: 12–90 pip, DIBATASI per instrumen oleh v102:
 *     GOLD 60 pip · BTC 100 pip · US100 100 pip (SL lebih lebar → setup dilewati)
 *   • penghenti harian: 4 loss atau 2 SL → tidak menerbitkan sinyal baru hari itu
 *   • tidak ada auto-order, tidak ada janji hasil.
 */

export const SYMBOLS = {
  XAUUSD: { pip: 0.1, scale: 1, maxRiskPips: 60, label: 'GOLD / USD' },
  BTCUSD: { pip: 1, scale: 20, maxRiskPips: 100, label: 'BTC / USD' },
  USTEC: { pip: 1, scale: 2, maxRiskPips: 100, label: 'NASDAQ 100 / USD' },
};

// Mode "Normal". Server memakai satu mode tetap supaya semua perangkat identik.
// v104 — KUALITAS SL. Hasil ukur 204 trade (3 instrumen, 289 bar M5), winrate TP1 kena dulu:
//   SL 0,4–0,8× ATR M5 → 37%   | 0,8–1,2× → 39% | ≥1,2× → 66–72%
// Artinya SL yang berdiri DI DALAM noise satu candle M5 adalah penyebab utama loss,
// bukan zonanya. Karena itu tebal minimum SL sekarang 1,0× ATR M5 (bukan 0,4×).
// riskAtrMult / obAtrMult diukur dalam ATR M5, bukan pip.
// v193 — diselaraskan dengan app (mode Normal v191): jangkauan zona 0,8 → 2,0× ATR M5.
// Alasan: replay 14 Des menunjukkan blokir teratas "harga 100–230 pip dari zona",
// jadi mesin server yang lebih sempit membuat notifikasi hampir tidak pernah keluar.
export const MODE = { minGrade: 2, nearMult: 2.4, reject: 3, maxVisits: 8, minRisk: 12, maxRisk: 90, riskAtrMult: 1, obAtrMult: 1.2 };

export const LIMITS = {
  zoneMaxPips: 30, zoneMinPips: 4, zonePipBuffer: 1, zoneMaxZones: 6, zonePerType: 3,
  dailyMaxLosses: 4, dailyMaxSl: 2, activeMaxMs: 12 * 3600 * 1000, zoneMaxAgeMs: 8 * 3600 * 1000,
};

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const r4 = (v) => Math.round(v * 10000) / 10000;
// Level dibulatkan ke tick instrumen supaya "netap" (bukan 3.781,4872).
const qz = (v, pip) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const d = pip >= 1 ? 1 : 2;
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
};

/* ------------------------------------------------------------------ struktur */

export function pivots(bars, left = 2, right = 2) {
  const highs = [], lows = [];
  for (let i = left; i < bars.length - right; i++) {
    const b = bars[i];
    let hi = true, lo = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (bars[j].high >= b.high) hi = false;
      if (bars[j].low <= b.low) lo = false;
    }
    if (hi) highs.push({ index: i, price: b.high, time: b.time });
    if (lo) lows.push({ index: i, price: b.low, time: b.time });
  }
  return { highs, lows };
}

// Dua swing terakhir: HH+HL = BULL, LH+LL = BEAR.
export function structureBias(bars) {
  if (!bars || bars.length < 8) return 'NEUTRAL';
  const p = pivots(bars);
  if (p.highs.length < 2 || p.lows.length < 2) return 'NEUTRAL';
  const h1 = p.highs[p.highs.length - 2], h2 = p.highs[p.highs.length - 1];
  const l1 = p.lows[p.lows.length - 2], l2 = p.lows[p.lows.length - 1];
  if (h2.price > h1.price && l2.price > l1.price) return 'BULL';
  if (h2.price < h1.price && l2.price < l1.price) return 'BEAR';
  return 'NEUTRAL';
}

// BOS terakhir pada satu TF: candle tutup melewati pivot high/low sebelumnya.
export function lastBos(bars) {
  if (!bars || bars.length < 8) return null;
  const p = pivots(bars);
  for (let i = bars.length - 1; i >= Math.max(3, bars.length - 40); i--) {
    const prevHighs = p.highs.filter((h) => h.index < i - 1);
    const prevLows = p.lows.filter((l) => l.index < i - 1);
    const hi = prevHighs[prevHighs.length - 1], lo = prevLows[prevLows.length - 1];
    if (hi && bars[i].close > hi.price) return { dir: 'BULL', level: hi.price, time: bars[i].time, index: i };
    if (lo && bars[i].close < lo.price) return { dir: 'BEAR', level: lo.price, time: bars[i].time, index: i };
  }
  return null;
}

export function atr(bars, period = 14) {
  if (!bars || bars.length < 3) return null;
  const slice = bars.slice(-Math.min(bars.length, period + 1));
  let sum = 0, n = 0;
  for (let i = 1; i < slice.length; i++) {
    const prev = slice[i - 1], cur = slice[i];
    sum += Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    n++;
  }
  return n ? sum / n : null;
}

/* --------------------------------------------------------------------- zona */

function clampZoneSpan(bottom, top, type, pip) {
  const maxSpan = LIMITS.zoneMaxPips * pip, minSpan = LIMITS.zoneMinPips * pip;
  let b = bottom, t = top;
  if (!Number.isFinite(b) || !Number.isFinite(t) || t <= b) { b = Number.isFinite(b) ? b : 0; t = b + minSpan; }
  if (t - b > maxSpan) { if (type === 'demand') t = b + maxSpan; else b = t - maxSpan; }
  if (t - b < minSpan) { if (type === 'demand') t = b + minSpan; else b = t - minSpan; }
  return { bottom: b, top: t };
}

// Zona SND: order block sempit di ujung swing (dipakai sama seperti aplikasi).
export function detectZones(bars, pip, maxZones = LIMITS.zoneMaxZones) {
  if (!bars || bars.length < LIMITS.zoneMinPips + 4) return [];
  const p = pivots(bars);
  const all = pivots(bars);
  const swings = [...all.highs.map((h) => ({ ...h, type: 'high' })), ...all.lows.map((l) => ({ ...l, type: 'low' }))]
    .sort((a, b) => a.index - b.index);
  const zones = [];
  const buffer = LIMITS.zonePipBuffer * pip;
  for (let i = 0; i < swings.length - 1; i++) {
    const a = swings[i], b = swings[i + 1];
    const origin = bars[a.index];
    if (!origin) continue;
    if (a.type === 'low' && b.type === 'high' && b.price > a.price) {
      const z = clampZoneSpan(Math.min(origin.open, origin.close) - buffer, Math.max(origin.open, origin.close) + buffer, 'demand', pip);
      zones.push({ type: 'demand', top: z.top, bottom: z.bottom, time: b.time, index: b.index, strength: b.price - a.price });
    }
    if (a.type === 'high' && b.type === 'low' && b.price < a.price) {
      const z = clampZoneSpan(Math.min(origin.open, origin.close) - buffer, Math.max(origin.open, origin.close) + buffer, 'supply', pip);
      zones.push({ type: 'supply', top: z.top, bottom: z.bottom, time: b.time, index: b.index, strength: a.price - b.price });
    }
  }
  zones.sort((a, b) => b.strength - a.strength);
  const out = [], perType = { demand: 0, supply: 0 };
  const perTypeMax = Math.max(1, Math.floor(maxZones / LIMITS.zonePerType));
  for (const z of zones) {
    if (perType[z.type] >= perTypeMax) continue;
    if (out.some((e) => !(z.bottom > e.top || e.bottom > z.top))) continue;
    out.push(z); perType[z.type]++;
    if (out.length >= maxZones) break;
  }
  if (!out.length && zones.length) out.push(zones[0]);
  // status zona: tertembus / sudah berapa kali diuji setelah terbentuk
  const lastBar = bars[bars.length - 1];
  for (const z of out) {
    const after = bars.filter((b) => b.time > z.time);
    // Tertembus dianggap batal hanya kalau harga tidak kembali masuk zona (sama seperti aplikasi).
    let broken = false;
    for (const b of after) {
      const beyond = z.type === 'demand' ? b.close < z.bottom : b.close > z.top;
      const inside = b.close >= z.bottom && b.close <= z.top;
      if (beyond) broken = true;
      else if (inside && broken) broken = false;
    }
    z.broken = broken;
    z.ageMs = lastBar && z.time ? Math.max(0, lastBar.time - z.time) : null;
    z.visits = after.filter((b) => b.low <= z.top && b.high >= b.bottom).length;
    z.gradePips = (z.top - z.bottom) / pip;
    z.gradeRank = z.gradePips <= 12 ? 3 : z.gradePips <= 20 ? 2 : 1;
  }
  return out;
}

// Order block M15/M30 (wick + body) dari candle berlawanan sebelum BOS.
export function obZones(bars, pip, tf) {
  if (!bars || bars.length < 12) return [];
  const bos = lastBos(bars);
  if (!bos) return [];
  const buy = bos.dir === 'BULL';
  const from = Math.max(0, bos.index - 6);
  let origin = null;
  for (let i = bos.index - 1; i >= from; i--) {
    const b = bars[i];
    const opposite = buy ? b.close < b.open : b.close > b.open;
    if (opposite) { origin = b; break; }
  }
  if (!origin) return [];
  const buffer = Math.max(2 * pip, 6 * pip * 0.12);
  const bodyTop = Math.max(origin.open, origin.close), bodyBottom = Math.min(origin.open, origin.close);
  const z = clampZoneSpan(bodyBottom - buffer, bodyTop + buffer, buy ? 'demand' : 'supply', pip);
  return [{
    tf, type: buy ? 'demand' : 'supply', top: z.top, bottom: z.bottom,
    proximal: buy ? z.top : z.bottom, distal: buy ? z.bottom : z.top,
    time: origin.time, widthPips: Math.round((z.top - z.bottom) / pip),
  }];
}

// Level SNR: pivot yang disentuh minimal 2× dan muncul di beberapa TF.
export function snrLevels(series, pip) {
  const pool = [];
  for (const tf of ['M5', 'M15', 'M30']) {
    const bars = series[tf] || [];
    if (bars.length < 10) continue;
    const p = pivots(bars);
    for (const h of p.highs) pool.push({ price: h.price, tf });
    for (const l of p.lows) pool.push({ price: l.price, tf });
  }
  const tol = 3 * pip;
  const levels = [];
  for (const item of pool) {
    const near = pool.filter((x) => Math.abs(x.price - item.price) <= tol);
    if (near.length < 2) continue;
    const price = near.reduce((s, x) => s + x.price, 0) / near.length;
    const existing = levels.find((l) => Math.abs(l.price - price) <= tol);
    if (existing) { existing.touches += 1; existing.tfs = [...new Set([...existing.tfs, ...near.map((n) => n.tf)])]; continue; }
    levels.push({ price, touches: near.length, tfs: [...new Set(near.map((n) => n.tf))] });
  }
  return levels.filter((l) => l.touches >= 2);
}

/* ------------------------------------------------------------------ kandidat */

export function computeSignal({ symbol, series, mid, dayLosses = 0, daySl = 0, now = Date.now() }) {
  const cfg = SYMBOLS[symbol];
  if (!cfg) return { signal: null, diag: { blocker: 'simbol tidak dikenal' } };
  const pip = cfg.pip;
  const px = num(mid);
  const diag = { symbol, at: new Date(now).toISOString(), blocker: '', candidates: 0 };
  if (px == null) return { signal: null, diag: { ...diag, blocker: 'harga feed tidak ada' } };

  if (dayLosses >= LIMITS.dailyMaxLosses || daySl >= LIMITS.dailyMaxSl) {
    return { signal: null, diag: { ...diag, blocker: `penghenti harian aktif (${dayLosses} loss / ${daySl} SL)` } };
  }

  const clean = (arr) => (Array.isArray(arr) ? arr : [])
    .filter((b) => b && !b.isOpen && Number.isFinite(b.time) && Number.isFinite(b.high) && Number.isFinite(b.low))
    .sort((a, b) => a.time - b.time);
  const m5 = clean(series.M5), m15 = clean(series.M15), m30 = clean(series.M30);
  if (m5.length < 20) return { signal: null, diag: { ...diag, blocker: 'candle M5 belum cukup' } };

  const d1 = structureBias(clean(series.D1)), h4 = structureBias(clean(series.H4));
  diag.biasD1 = d1; diag.biasH4 = h4;

  // v100 — ARAH IKUT STRUKTUR, bukan cuma D1.
  // Dulu arah = D1 walau H4 dan struktur M15/M30 sudah berlawanan, sehingga mesin mencari
  // zona demand yang jauh sementara pasar jelas turun — hasilnya tidak pernah ada sinyal.
  const toSide = (v) => (v === 'BULL' ? 'BUY' : v === 'BEAR' ? 'SELL' : null);
  const st15 = lastBos(m15), st30 = lastBos(m30);
  const structSide = toSide(st15 && st15.dir) || toSide(st30 && st30.dir);
  const htfSide = (d1 !== 'NEUTRAL' && d1 === h4) ? toSide(d1) : (toSide(h4) || toSide(d1));
  const dir = structSide || htfSide;
  const bias = dir === 'BUY' ? 'BULL' : dir === 'SELL' ? 'BEAR' : 'NEUTRAL';
  diag.bias = bias;
  diag.structSide = structSide; diag.htfSide = htfSide;
  diag.aligned = !!(structSide && htfSide && structSide === htfSide);
  if (!dir) return { signal: null, diag: { ...diag, blocker: 'arah pasar belum terbentuk (D1/H4 & struktur belum jelas)' } };
  const buy = dir === 'BUY';
  // Melawan HTF: hanya zona/level yang benar-benar fresh & dekat yang boleh dipakai.
  const counter = !diag.aligned;

  const atrM5 = atr(m5) || 0;
  const atrPips = atrM5 / pip;
  // v102 — BATAS ATAS SL PER INSTRUMEN: GOLD 60 pip, BTC 100 pip, US100 100 pip.
  // Batas MENGIKAT: setup yang butuh SL lebih lebar DILEWATI (bukan dipersempit),
  // karena SL yang dipersempit berdiri di dalam noise dan kena hampir pasti.
  const E = {
    minRisk: Math.min(Math.round(MODE.minRisk * cfg.scale), Math.round((cfg.maxRiskPips || 999) * 0.4)),
    maxRisk: Math.min(Math.round(MODE.maxRisk * cfg.scale), cfg.maxRiskPips || 999),
    maxRiskPips: cfg.maxRiskPips || null,
  };
  // SL tidak dilebarkan; setup dengan SL lebih tipis dari noise (0,4× ATR M5) dilewati.
  // v104: dari 0,4× ATR (v99) → 1,0× ATR M5. SL lebih tipis dari satu candle M5 = kena hampir pasti.
  // v104 — kalau ATR M5 lebih lebar dari batas SL instrumen (mis. BTC: ATR $140 vs batas 100),
  // SL dipasang di BATAS dan setup hanya diterbitkan sebagai SIAP (tidak dihitung statistik),
  // dengan catatan kualitasnya lebih rendah. Tidak ada sinyal AKTIF dengan SL di dalam noise.
  const wantRisk = Math.max(E.minRisk, Math.round(atrPips * MODE.riskAtrMult));
  const capLimited = wantRisk > E.maxRisk;
  const minRiskEff = capLimited ? E.maxRisk : wantRisk;
  E.minRiskEff = minRiskEff;
  E.capLimited = capLimited;
  diag.atrPips = Math.round(atrPips);
  diag.limits = E;
  if (capLimited) diag.note = `ATR M5 ${Math.round(atrPips)} pip > batas SL ${E.maxRisk} pip — setup hanya SIAP`;

  const m5closed = m5.filter((b) => b && !b.isOpen);
  const rejBars = m5closed.slice(-MODE.reject);
  const rejection = buy ? rejBars.some((b) => b.close > b.open) : rejBars.some((b) => b.close < b.open);
  diag.rejection = rejection;

  const zones = detectZones(m5closed, pip);
  const obs = [...obZones(m15, pip, 'M15'), ...obZones(m30, pip, 'M30')]
    .filter((z) => (z.type === 'demand' ? 'BUY' : 'SELL') === dir);
  const snr = snrLevels(series, pip);

  const cands = [];
  const zoneTol = Math.max(2 * pip, atrM5 * 0.1);

  // 1) zona OB (wick + body) — didahulukan
  const lastM5 = m5closed[m5closed.length - 1];
  for (const z of obs) {
    if (lastM5 && z.time && lastM5.time - z.time > LIMITS.zoneMaxAgeMs) continue;
    const otol = Math.max(2 * pip, atrM5 * 0.15);
    if (px > z.top + otol || px < z.bottom - otol) continue;
    const buffer = Math.max(2 * pip, atrM5 * 0.12);
    const entryPx = qz(z.proximal == null ? px : z.proximal, pip);
    const sl = buy ? z.distal - buffer : z.distal + buffer;
    // v101: risiko dihitung dari LEVEL entry (bukan harga berjalan) → TP/SL tidak bergeser.
    const riskPips = Math.abs(entryPx - sl) / pip;
    if (riskPips > E.maxRisk) { diag.fWideSl = (diag.fWideSl || 0) + 1; continue; }
    // v104 — zona OB paling buruk di uji: 1W/8L (11%). Tetap ada di urutan prioritas, tapi
    // wajib SL ≥1,2× ATR M5 supaya ekornya tidak ditembus noise. Gagal → setup dilewati.
    const obMin = Math.max(minRiskEff, Math.round(atrPips * MODE.obAtrMult));
    if (riskPips < obMin) { diag.fThinRisk = (diag.fThinRisk || 0) + 1; continue; }
    cands.push({ mode: 'ob', dir, entry: qz(z.proximal == null ? px : z.proximal, pip), sl: qz(sl, pip), riskPips, zone: { top: z.top, bottom: z.bottom }, ob: z, reason: `${dir} · zona OB ${z.tf} wick+body (lebar ${z.widthPips} pips) · entry saat harga masuk zona · SL ${Math.round(riskPips)} pips di balik ekor` });
  }

  // 2) zona SND (harga wajib sudah di dalam zona, entry = harga pasar)
  for (const z of zones) {
    const zdir = z.type === 'demand' ? 'BUY' : 'SELL';
    if (zdir !== dir) continue;
    if (z.broken) continue;
    // v103 — umur zona diukur dalam candle timeframe asalnya (maks 48 candle), bukan 8 jam
    // untuk semua TF. Zona H1 yang wajar berumur belasan jam dulu ikut dibuang sebagai "basi".
    const tfMsZ = { M5: 3e5, M15: 9e5, M30: 1.8e6, H1: 3.6e6, H4: 1.44e7, D1: 8.64e7 }[z.tf] || 3e5;
    if (Number(z.ageMs) / tfMsZ > 96) { diag.fStale = (diag.fStale || 0) + 1; continue; }
    if (z.gradeRank < MODE.minGrade) continue;
    if (counter && (z.gradeRank < 3 || (Number(z.visits) || 0) > 0)) continue;
    if ((Number(z.visits) || 0) > Math.max(MODE.maxVisits, 8)) { diag.fUsed = (diag.fUsed || 0) + 1; continue; }
    // v103 — status SIAP: harga belum masuk zona tapi sudah dekat tepinya (≤ armBand).
    // Entry tetap di tepi zona; kartu ditandai "SIAP", tidak dihitung sinyal berjalan,
    // dan baru menjadi AKTIF saat harga benar-benar menyentuh zona.
    // v193b: diselaraskan dengan app mode Normal (armAtr 2,8) — dulu 0,9× ATR M5
    // membuat "SIAP" hampir tidak pernah muncul padahal app sudah menganggap dekat.
    const armBand = Math.max(8 * pip, atrM5 * 2.8);
    const inside = px >= z.bottom - zoneTol && px <= z.top + zoneTol;
    const farPx = px > z.top ? px - z.top : px < z.bottom ? z.bottom - px : 0;
    const armed = !inside && farPx <= armBand;
    if (!inside && !armed) continue;
    const buffer = Math.max(atrM5 * 0.5, 6 * pip);
    // v103 — SL di balik tepi jauh zona + buffer noise (bukan high/low 3 candle terakhir,
    // yang bisa membuat SL membengkak lalu setup ditolak batas pip instrumen).
    const swing = buy ? z.bottom : z.top;
    const entryPx = qz(buy ? z.top : z.bottom, pip);
    const sl = buy ? swing - buffer : swing + buffer;
    const riskPips = Math.abs(entryPx - sl) / pip;
    if (riskPips > E.maxRisk) { diag.fWideSl = (diag.fWideSl || 0) + 1; continue; }
    if (riskPips < minRiskEff) { diag.fThinRisk = (diag.fThinRisk || 0) + 1; continue; }
    cands.push({ armed, mode: 'zone', dir, entry: qz(buy ? z.top : z.bottom, pip), sl: qz(sl, pip), riskPips, zone: { top: z.top, bottom: z.bottom }, reason: `${dir} · zona ${z.type} ${Math.round(z.gradePips)} pips ${z.bottom.toFixed(2)}–${z.top.toFixed(2)} · retest + candle penolakan · SL ${Math.round(riskPips)} pips (struktur)` });
  }

  // 3) SNR (level harus benar-benar disentuh candle M5 terakhir)
  if (!cands.length) {
    const buffer = Math.max(atrM5 * 0.5, 6 * pip);
    const tol = Math.max(atrM5 * 0.35, 5 * pip);
    for (const lv of snr) {
      if (Math.abs(px - lv.price) > tol) continue;
      if (buy && lv.price > px) continue;
      if (!buy && lv.price < px) continue;
      const win = m5closed.slice(-20);
      if (buy && !win.some((b) => b.close > lv.price)) continue;
      if (!buy && !win.some((b) => b.close < lv.price)) continue;
      const touchedNow = m5closed.slice(-2).some((b) => (buy ? b.low <= lv.price + tol * 0.25 : b.high >= lv.price - tol * 0.25));
      if (!touchedNow) continue;
      const entryPx = qz(lv.price, pip);
      const sl = buy ? lv.price - buffer : lv.price + buffer;
      const riskPips = Math.abs(entryPx - sl) / pip;
      if (riskPips > E.maxRisk) { diag.fWideSl = (diag.fWideSl || 0) + 1; continue; }
      if (riskPips < minRiskEff) { diag.fThinRisk = (diag.fThinRisk || 0) + 1; continue; }
      cands.push({ mode: 'snr', dir, entry: qz(lv.price, pip), sl: qz(sl, pip), riskPips, zone: { top: px, bottom: px }, level: lv.price, reason: `${dir} · pantulan level SNR ${lv.price.toFixed(2)} (${lv.touches}× disentuh, TF ${lv.tfs.join('/')}) · entry di harga pasar · SL ${Math.round(riskPips)} pips` });
    }
  }

  // 4) sweep likuiditas
  if (!cands.length) {
    const buffer = Math.max(atrM5 * 0.5, 6 * pip);
    const p = pivots(m5closed);
    const recent = m5closed.slice(-3);
    if (buy) {
      const sw0 = p.lows.filter((l) => l.index < m5closed.length - 3).pop();
      const sw = sw0 && recent.find((b) => b.low < sw0.price - buffer * 0.2 && b.close > sw0.price);
      if (sw) {
        const level = sw0.price;
        const entryPx = qz(px, pip);
        const sl = Math.min(sw.low, level) - buffer;
        const riskPips = Math.abs(entryPx - sl) / pip;
        if (riskPips >= minRiskEff && riskPips <= E.maxRisk) {
          cands.push({ mode: 'sweep', dir, entry: entryPx, sl: qz(sl, pip), riskPips, zone: { top: px, bottom: px }, level, reason: `${dir} · sweep likuiditas: ekor menembus ${level.toFixed(2)} lalu candle M5 tutup balik · SL ${Math.round(riskPips)} pips di balik ekor` });
        }
      }
    } else {
      const sh0 = p.highs.filter((h) => h.index < m5closed.length - 3).pop();
      const sw = sh0 && recent.find((b) => b.high > sh0.price + buffer * 0.2 && b.close < sh0.price);
      if (sw) {
        const level = sh0.price;
        const entryPx = qz(px, pip);
        const sl = Math.max(sw.high, level) + buffer;
        const riskPips = Math.abs(entryPx - sl) / pip;
        if (riskPips >= minRiskEff && riskPips <= E.maxRisk) {
          cands.push({ mode: 'sweep', dir, entry: entryPx, sl: qz(sl, pip), riskPips, zone: { top: px, bottom: px }, level, reason: `${dir} · sweep likuiditas: ekor menembus ${level.toFixed(2)} lalu candle M5 tutup balik · SL ${Math.round(riskPips)} pips di balik ekor` });
        }
      }
    }
  }

  // 5) ikut tren saat level BOS baru jebol
  if (!cands.length) {
    const st = st15 || st30;
    const last = m5closed[m5closed.length - 1];
    if (st && last) {
      const lvl = st.level;
      // v182: 3 candle M5 terakhir boleh menembus level (dulu hanya candle terakhir),
      // selama harga masih dekat level (maxChase di bawah).
      const brokeNow = m5closed.slice(-3).some((bb) => (buy ? bb.close > lvl : bb.close < lvl));
      const dist = Math.abs(px - lvl);
      // v193c: 1,5× ATR / 12 pip terlalu ketat untuk NOTIFIKASI — harga sering sudah
      // bergerak 15–20 pip dari level sebelum pemindaian 5 menit berikutnya, sehingga
      // pengumuman tidak pernah terkirim. Uji replay 3 instrumen/11,7 jam:
      // 45 → 60 sinyal per hari, tanpa mengubah batas SL, R:R, atau syarat arah.
      const maxChase = Math.max(atrM5 * 2.5, 16 * pip);
      if (brokeNow && dist <= maxChase) {
        const buffer = Math.max(atrM5 * 0.5, 6 * pip);
        const swing = buy ? Math.min(lvl, last.low) : Math.max(lvl, last.high);
        const entryPx = qz(px, pip);
        const sl = buy ? swing - buffer : swing + buffer;
        const riskPips = Math.abs(entryPx - sl) / pip;
        if (riskPips >= minRiskEff && riskPips <= E.maxRisk) {
          cands.push({ mode: 'trend', dir, entry: entryPx, sl: qz(sl, pip), riskPips, zone: { top: px, bottom: px }, level: lvl, reason: `${dir} · level ${st15 ? 'M15' : 'M30'} ${lvl.toFixed(2)} baru ditembus dan candle M5 TUTUP di ${buy ? 'atas' : 'bawah'} level · entry harga pasar · SL ${Math.round(riskPips)} pips di balik level` });
        }
      }
    }
  }

  diag.candidates = cands.length;
  if (!cands.length) {
    return { signal: null, diag: { ...diag, blocker: 'harga belum masuk zona/level mana pun' } };
  }
  // v103 — kandidat aktif selalu menang; kalau tidak ada, setup SIAP tetap diterbitkan.
  // Candle penolakan yang belum muncul hanya menurunkan status jadi SIAP, bukan membuang setup.
  const order = { ob: 0, zone: 1, snr: 2, sweep: 3, trend: 4 };
  cands.sort((a, b) => ((a.armed ? 1 : 0) - (b.armed ? 1 : 0)) || (order[a.mode] - order[b.mode]));
  const pick = cands[0];
  const state = (!rejection || capLimited) ? 'armed' : (pick.armed ? 'armed' : 'active');
  diag.armedCount = cands.filter((c) => c.armed).length;
  diag.state = state;
  const riskPips = Math.max(minRiskEff, Math.min(E.maxRisk, pick.riskPips));
  const mults = [1, 2, 3, 4, 5];   // v179: TP1..TP5 = 1R..5R untuk semua mode
  // v101: semua level dibulatkan ke tick instrumen supaya tidak bergeser tiap tick.
  const tps = mults.map((m) => qz(pick.entry + (buy ? 1 : -1) * m * riskPips * pip, pip));
  const slOut = qz(buy ? pick.entry - riskPips * pip : pick.entry + riskPips * pip, pip);

  return {
    signal: {
      symbol, dir, mode: pick.mode, tf: 'M5', kind: 'Intraday',
      entry: r4(pick.entry), sl: slOut, tps,
      risk_pips: Math.round(riskPips),
      zone: pick.zone, level: pick.level == null ? null : r4(pick.level),
      reason: pick.reason + ` · TP 1R–${mults[mults.length - 1]}R` + (state === 'armed' ? ' · SIAP: menunggu harga menyentuh entry' : '') + (capLimited ? ` · SL di batas ${E.maxRisk} pip (ATR M5 ${Math.round(atrPips)} pip)` : ''),
      status: state === 'armed' ? 'armed' : 'active', state, claimed: null, pips: null,
      created_at: new Date(now).toISOString(),
      engine: 'server-v98', bias,
    },
    diag,
  };
}

/* --------------------------------------------- penilaian TP/SL dari candle M5 */

export function trackRecord(record, bars, now = Date.now()) {
  if (!record || record.status !== 'active') return { record, changed: false };
  const cfg = SYMBOLS[record.symbol] || SYMBOLS.XAUUSD;
  const pip = cfg.pip;
  const buy = record.dir === 'BUY';
  const created = Date.parse(record.created_at || record.createdAt || 0);
  const sl = num(record.sl);
  const tps = (record.tps || []).map(Number);
  const hits = Array.isArray(record.hits) ? record.hits.slice() : [];
  let claimed = Number.isFinite(Number(record.claimed)) ? Number(record.claimed) : null;
  let status = 'active', pips = null, closedAt = null;
  const list = (bars || []).filter((b) => b && !b.isOpen && b.time >= created).sort((a, b) => a.time - b.time);

  for (const bar of list) {
    if (status !== 'active') break;
    let tpIdx = -1;
    for (let i = 0; i < tps.length; i++) {
      if (!Number.isFinite(tps[i])) continue;
      if (i <= (claimed == null ? -1 : claimed)) continue;
      if (buy ? bar.high >= tps[i] : bar.low <= tps[i]) tpIdx = Math.max(tpIdx, i);
    }
    const slHit = sl != null && (buy ? bar.low <= sl : bar.high >= sl);
    if (tpIdx >= 0 && slHit) {
      const open = num(bar.open) != null ? num(bar.open) : tps[tpIdx];
      const tpFirst = Math.abs(tps[tpIdx] - open) <= Math.abs(open - sl);
      if (tpFirst) {
        hits.push({ i: tpIdx, at: bar.time, price: tps[tpIdx] });
        claimed = Math.max(claimed == null ? -1 : claimed, tpIdx);
        if (claimed === tps.length - 1) { status = 'won'; pips = pipsAt(record, claimed, pip); closedAt = bar.time; }
      } else if (claimed == null) { status = 'lost'; pips = -Math.round(Math.abs(record.entry - sl) / pip); closedAt = bar.time; }
      else { status = 'won'; pips = pipsAt(record, claimed, pip); closedAt = bar.time; }
    } else if (tpIdx >= 0) {
      hits.push({ i: tpIdx, at: bar.time, price: tps[tpIdx] });
      claimed = Math.max(claimed == null ? -1 : claimed, tpIdx);
      if (claimed === tps.length - 1) { status = 'won'; pips = pipsAt(record, claimed, pip); closedAt = bar.time; }
    } else if (slHit) {
      if (claimed == null) { status = 'lost'; pips = -Math.round(Math.abs(record.entry - sl) / pip); }
      else { status = 'won'; pips = pipsAt(record, claimed, pip); }
      closedAt = bar.time;
    }
  }
  if (status === 'active' && now - created > LIMITS.activeMaxMs) {
    status = 'expired';
    pips = claimed == null ? 0 : pipsAt(record, claimed, pip);
    closedAt = now;
  }
  const changed = status !== record.status || claimed !== (record.claimed == null ? null : Number(record.claimed)) || hits.length !== (record.hits || []).length;
  return {
    record: { ...record, status, claimed, hits, pips, closed_at: closedAt ? new Date(closedAt).toISOString() : null },
    changed,
  };
}

function pipsAt(record, i, pip) {
  const entry = num(record.entry), tp = num((record.tps || [])[i]);
  if (entry == null || tp == null) return 0;
  return Math.round(Math.abs(tp - entry) / pip);
}
