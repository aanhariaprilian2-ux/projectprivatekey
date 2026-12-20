/* ProjectPrivateKey — tabbed app views: Home, Chart, Signals, Stats, Analyzer.
   Semua angka statistik dihitung dari sinyal yang benar-benar terlacak di perangkat ini. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const app = () => window.memberApp || null;
  const EN = () => document.documentElement.lang === 'en';
  const T = (id, en) => (EN() ? en : id);

  const PIP = 0.10; // bawaan emas, dipakai hanya untuk catatan lama yang belum menyimpan simbol
  // v91: pip bergantung simbol. XAU 0,10 · BTC 1 · US100 1 poin indeks.
  // Setiap catatan menyimpan simbolnya sendiri jadi pips tidak tercampur antar instrumen.
  const SYMBOL_PIP = { XAUUSD: 0.10, BTCUSD: 1, USTEC: 1 };
  const SYMBOL_SCALE = { XAUUSD: 1, BTCUSD: 20, USTEC: 2 };
  const SYMBOL_LABEL = { XAUUSD: 'XAU', BTCUSD: 'BTC', USTEC: 'US100' };
  const currentSymbol = () => (window.memberApp && window.memberApp.symbol) || 'XAUUSD';
  const symbolOf = (r) => (r && SYMBOL_PIP[r.sym] ? r.sym : 'XAUUSD');
  const pipOf = (r) => SYMBOL_PIP[symbolOf(r)];
  // v196: label risiko zona — satu aturan di semua tempat (jarak SL, bukan lebar zona):
  // ≤40 pips LOW · ≤80 pips MID · di atas 80 pips HIGH.
  const SL_TIER = { low: 40, mid: 80 };
  const gradeOf = (s) => {
    if (!s) return '';
    const pip = SYMBOL_PIP[s.symbol] || SYMBOL_PIP[s.sym] || PIP;
    const entry = Number(s.entry), sl = Number(s.sl);
    if (!isFinite(entry) || !isFinite(sl) || !pip || entry === sl) return '';
    const pips = Math.abs(entry - sl) / pip;
    if (!(pips > 0)) return '';
    return pips > SL_TIER.mid ? 'HIGH RISK' : pips > SL_TIER.low ? 'MID RISK' : 'LOW RISK';
  };
  const gradePips = (s) => {
    if (!s) return 0;
    const pip = SYMBOL_PIP[s.symbol] || SYMBOL_PIP[s.sym] || PIP;
    const entry = Number(s.entry), sl = Number(s.sl);
    if (!isFinite(entry) || !isFinite(sl) || !pip) return 0;
    return Math.round(Math.abs(entry - sl) / pip) || 0;
  };
  const gradeClass = (g) => (g === 'LOW RISK' ? 'low' : g === 'MID RISK' ? 'mid' : 'high');
  const scaleOf = (r) => SYMBOL_SCALE[symbolOf(r)] || 1;
  const symbolLabel = (sym) => SYMBOL_LABEL[sym] || sym || 'XAU';
  // v82: konstanta 50/50-250 dulu dipakai sebagai hasil akhir, sehingga sinyal dengan
  // SL 19 pips tetap dicatat -50 pips. Sekarang pips selalu dihitung dari level nyata
  // (entry, sl, tps) milik record itu sendiri; konstanta hanya cadangan data lama.
  const SL_PIPS = 50;
  const TP_PIPS = [50, 100, 150, 200, 250];
  const recordSlPips = (r) => {
    const entry = num(r && r.entry), sl = num(r && r.sl);
    if (entry == null || sl == null) return SL_PIPS;
    const d = Math.round(Math.abs(entry - sl) / pipOf(r));
    return d > 0 ? d : SL_PIPS;
  };
  const KEY = 'ppk.signal-log.v1';
  const MAX_KEEP = 400;
  const ACTIVE_MAX_MS = 12 * 60 * 60 * 1000; // sinyal intraday kedaluwarsa setelah 12 jam

  /* ---------------------------------------------------------------- util */
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  const px = (v) => (Number.isFinite(Number(v)) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
  const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('en-US');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const timeShort = (ms) => {
    if (!ms) return '—';
    const d = new Date(ms);
    return d.toLocaleString(EN() ? 'en-GB' : 'id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };
  const pipsAt = (r, idx) => {
    const tp = num((r.tps || [])[idx]);
    const entry = num(r.entry);
    return tp == null || entry == null ? TP_PIPS[idx] * scaleOf(r) : Math.round(Math.abs(tp - entry) / pipOf(r));
  };

  const startOfToday = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };

  /* --------------------------------------------------------------- store */
  let log = [];

  /* v98 — SINYAL SERVER (satu sumber untuk semua member).
     Mesin di Edge Function menghitung sinyal lalu menyimpannya di `ppk_signals`.
     Semua perangkat membaca tabel yang sama, jadi sinyal admin = sinyal member.
     Kalau tabel belum dibuat / kosong, aplikasi kembali memakai mesin lokal dan
     mengatakannya terus terang di tab Signals. */
  let serverSignals = [];
  let serverState = 'idle';   // idle | ok | empty | error
  let serverError = '';
  let serverFetchedAt = 0;
  const SERVER_POLL_MS = 30000;

  function mapServerRow(row) {
    if (!row) return null;
    const entry = num(row.entry), sl = num(row.sl);
    if (entry == null || sl == null) return null;
    return {
      id: row.id,
      sym: row.symbol,
      dir: row.dir === 'SELL' ? 'SELL' : 'BUY',
      mode: row.mode || 'zone',
      tf: row.tf || 'M5',
      kind: row.kind || 'Intraday',
      createdAt: Date.parse(row.created_at) || Date.now(),
      entry, sl,
      tps: Array.isArray(row.tps) ? row.tps.map(Number) : [],
      zone: row.zone && typeof row.zone === 'object' ? row.zone : null,
      reason: typeof row.reason === 'string' ? row.reason : '',
      status: ['active', 'won', 'lost', 'expired'].includes(row.status) ? row.status : 'active',
      claimed: row.claimed == null ? null : Number(row.claimed),
      pips: row.pips == null ? null : Number(row.pips),
      hits: Array.isArray(row.hits) ? row.hits : [],
      closedAt: row.closed_at ? (Date.parse(row.closed_at) || null) : null,
      baseline: -1,
      server: true,
      closedBy: 'server',
    };
  }

  async function loadServerSignals(force) {
    const api = app();
    const client = api && api.client;
    if (!client || !api.session) return false;
    if (!force && Date.now() - serverFetchedAt < SERVER_POLL_MS) return false;
    serverFetchedAt = Date.now();
    try {
      const { data, error } = await client.from('ppk_signals').select('*').order('created_at', { ascending: false }).limit(80);
      if (error) {
        const msg = error.message || String(error);
        // v195: tabel sinyal server memang belum dipakai untuk daftar sinyal (mesin di perangkat
        // yang menghitung). Dulu ini ditampilkan sebagai galat merah "Signal server not active",
        // padahal tidak ada yang rusak bagi member. Sekarang diperlakukan sebagai "belum ada".
        if (/does not exist|schema cache|Could not find the table|relation .* does not exist/i.test(msg)) {
          serverState = 'empty'; serverError = ''; serverSignals = []; return false;
        }
        serverState = 'error'; serverError = msg; return false;
      }
      serverSignals = (data || []).map(mapServerRow).filter(Boolean);
      serverState = serverSignals.length ? 'ok' : 'empty';
      serverError = '';
      return true;
    } catch (err) {
      serverState = 'error';
      serverError = (err && err.message) || String(err);
      return false;
    }
  }

  function usingServer() { return serverState === 'ok' && serverSignals.length > 0; }

  /* v100 — KELUHAN MEMBER: "kok signal gak muncul di dashboard".
     Sekarang kalau belum ada sinyal, aplikasi menjelaskan penyebabnya: batas 2 SL harian,
     jeda setelah SL, atau syarat teknikal yang belum terpenuhi (dari mesin). */
  function engineStatus() {
    try { return (window.PPKEngineStatus && window.PPKEngineStatus()) || null; } catch (err) { return null; }
  }
  function emptyWhyCard() {
    const st = engineStatus();
    if (!st) return '';
    const lines = [];
    if (st.dailyStop) lines.push(T(`Batas harian tersentuh (${st.slToday}/${st.maxSl} SL hari ini) — sinyal ${st.symbol} lanjut besok pagi WIB.`, `Daily limit reached (${st.slToday}/${st.maxSl} SL today) — ${st.symbol} signals resume tomorrow (WIB).`));
    else if (st.cooldownMin > 0) lines.push(T(`Jeda ${st.cooldownMin} menit lagi setelah SL terakhir.`, `Cooling down for another ${st.cooldownMin} min after the last SL.`));
    if (st.live && st.live.status === 'armed') lines.push(T(`Ada setup SIAP ${st.live.dir} di zona — entry ${st.live.armPips || 0} pip dari harga sekarang. Kartu berubah AKTIF saat harga menyentuh entry.`, `A ${st.live.dir} setup is READY at a zone — entry is ${st.live.armPips || 0} pips from the current price. The card turns ACTIVE when price touches the entry.`));
    else if (st.live) lines.push(T(`Ada sinyal ${st.live.dir} berjalan — cek kartu di atas.`, `A ${st.live.dir} signal is running — see the card above.`));
    if (st.blocker) lines.push(st.blocker);
    const meta = [];
    if (st.sens) meta.push(T(`mode ${st.sens}`, `${st.sens} mode`));
    if (st.atrPips) meta.push(`ATR M5 ${st.atrPips}p`);
    if (st.minRiskEff) meta.push(T(`SL minimal ${st.minRiskEff}p`, `min SL ${st.minRiskEff}p`));
    if (st.maxSlPips) meta.push(T(`SL maks ${st.maxSlPips}p`, `max SL ${st.maxSlPips}p`));
    if (!lines.length) lines.push(T('Mesin sedang menunggu setup yang lolos semua syarat.', 'The engine is waiting for a setup that passes every rule.'));
    return `<div class="empty-card small" style="margin-bottom:10px">
      <b>${T('Kenapa belum ada sinyal?', 'Why no signal yet?')}</b>
      ${lines.map((l) => `<p style="margin:6px 0 0">• ${esc(l)}</p>`).join('')}
      ${meta.length ? `<p class="view-note small" style="margin:8px 0 0">${esc(meta.join(' · '))}</p>` : ''}
    </div>`;
  }
  // Dipakai index.html untuk menampilkan sinyal resmi server di kartu hero,
  // supaya arah server dan arah mesin lokal tidak tampil bertentangan tanpa keterangan.
  window.PPKServerSignal = (sym) => {
    if (!usingServer()) return null;
    const rows = serverSignals
      .filter((r) => r.sym === (sym || currentSymbol()) && r.status === 'active')
      .sort((a, b) => b.createdAt - a.createdAt);
    const r = rows[0];
    return r ? { dir: r.dir, entry: r.entry, sl: r.sl, tps: r.tps, mode: r.mode, id: r.id } : null;
  };
  // Semua tampilan statistik/daftar memakai catatan server kalau tersedia.
  function recordsAll() { return usingServer() ? serverSignals : log; }
  function sourceNote() {
    if (usingServer()) {
      const t = serverFetchedAt ? new Date(serverFetchedAt).toLocaleTimeString(EN() ? 'en-GB' : 'id-ID', { hour: '2-digit', minute: '2-digit' }) : '';
      return T(`Sumber: server (sama untuk semua member) · ${t}`, `Source: server (identical for every member) · ${t}`);
    }
    if (serverState === 'error') return T(`Server sinyal belum aktif (${serverError.slice(0, 70)}) — memakai mesin lokal di perangkat ini`, `Signal server not active (${serverError.slice(0, 70)}) — using this device's local engine`);
    if (serverState === 'empty') return T('Server aktif tapi belum ada sinyal — memakai mesin lokal sampai sinyal pertama terbit', 'Server is live but has no signals yet — using the local engine until the first signal');
    return T('Mesin lokal di perangkat ini (server belum tersambung)', 'Local engine on this device (server not connected yet)');
  }

  function loadLog() {
    try {
      const raw = localStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      const plausible = (r) => {
        const e = num(r.entry), sl = num(r.sl);
        if (e == null) return false;
        const b = r.dir === 'BUY';
        if (sl != null && (b ? sl >= e : sl <= e)) return false;
        const tps = Array.isArray(r.tps) ? r.tps.map(num) : [];
        if (tps.length) {
          if (tps.some((v) => v != null && (b ? v <= e : v >= e))) return false;
          if (tps.some((v) => v == null)) return false;
        }
        return true;
      };
      log = Array.isArray(parsed) ? parsed.filter((r) => r && Number.isFinite(r.id) && plausible(r)) : [];
    } catch (err) {
      log = [];
    }
    // v82: perbaiki catatan lama yang hasilnya dulu dipaksa -50/+50 pips,
    // sekarang dihitung dari level nyata (entry, sl, tps) milik record itu.
    let fixed = false;
    for (const r of log) {
      if (r.status === 'lost') {
        const v = -recordSlPips(r);
        if (num(r.pips) !== v) { r.pips = v; fixed = true; }
      } else if (r.status === 'won' && r.claimed != null) {
        const v = pipsAt(r, r.claimed);
        if (num(r.pips) !== v) { r.pips = v; fixed = true; }
      }
    }
    if (fixed) saveLog();
    return log;
  }

  function saveLog() {
    try {
      localStorage.setItem(KEY, JSON.stringify(log.slice(-MAX_KEEP)));
    } catch (err) {
      /* penyimpanan penuh atau diblokir: statistik tetap jalan di memori */
    }
  }

  function nextId() {
    const highest = log.reduce((m, r) => Math.max(m, r.id || 0), 0);
    return highest + 1;
  }

  function createRecord(zs) {
    // v103 — setup SIAP (armed) BELUM jadi sinyal: harga belum menyentuh entry.
    // Jangan dicatat ke riwayat/statistik supaya win-rate tetap jujur.
    if (zs && (zs.armed || zs.status === 'armed')) return null;
    const sym = currentSymbol();
    const S_PIP = SYMBOL_PIP[sym] || 0.10;
    const S_SCALE = SYMBOL_SCALE[sym] || 1;
    const dir = zs.dir;
    const entry = num(zs.entry);
    if (!dir || entry == null) return null;
    // Pengaman: satu waktu hanya boleh ada satu sinyal aktif. Kalau masih ada yang berjalan,
    // pakai catatan itu (jangan buat ID baru di area/arah yang sama).
    const running = log.filter((r) => r.status === 'active' && Date.now() - r.createdAt < ACTIVE_MAX_MS);
    if (running.length) {
      const nearest = running
        .slice()
        .sort((a, b) => Math.abs(num(a.entry) - entry) - Math.abs(num(b.entry) - entry))[0];
      const gap = Math.abs(num(nearest.entry) - entry);
      if (nearest.dir === dir && gap <= 40 * S_PIP * S_SCALE) return nearest;
      return null;
    }
    const seed = `${dir}|${entry.toFixed(2)}`;
    const now = Date.now();
    const fresh = log.find((r) => {
      if (r.seed !== seed) return false;
      if (r.status === 'active') return now - r.createdAt < ACTIVE_MAX_MS;
      return r.closedAt ? now - r.closedAt < 15 * 60 * 1000 : false;
    });
    if (fresh) return fresh;

    // Level wajib konsisten dengan arah. Kalau dari mesin datang tidak konsisten
    // (BUY tapi SL di atas harga / TP di bawah harga), hitung ulang dari entry.
    const buySide = dir === 'BUY';
    const sign = buySide ? 1 : -1;
    const rawSl = num(zs.sl);
    const rawTps = Array.isArray(zs.tps) ? zs.tps.map(num).filter((v) => v != null) : [];
    const slOk = rawSl != null && (buySide ? rawSl < entry : rawSl > entry) && Math.abs(rawSl - entry) <= 200 * S_PIP * S_SCALE;
    const tpsOk = rawTps.length === TP_PIPS.length && rawTps.every((v, i) => (buySide ? v > entry : v < entry) && (i === 0 || (buySide ? v > rawTps[i - 1] : v < rawTps[i - 1])));
    const sl = slOk ? rawSl : entry - sign * 50 * S_PIP * S_SCALE;
    const tps = tpsOk ? rawTps : TP_PIPS.map((pp) => entry + sign * pp * S_PIP * S_SCALE);
    const record = {
      id: nextId(),
      sym,
      dir,
      kind: 'Intraday',
      tf: 'M5',
      createdAt: Date.now(),
      entry,
      zone: { top: num(zs.entryZone && zs.entryZone.top), bottom: num(zs.entryZone && zs.entryZone.bottom) },
      sl,
      tps,
      status: 'active',
      hits: [],
      claimed: null,
      pips: null,
      closedAt: null,
      reason: typeof zs.reason === 'string' ? zs.reason : '',
      baseline: Number.isFinite(Number(zs.baseline)) ? Number(zs.baseline) : -1,
      mode: zs.mode === 'trend' ? 'trend' : 'zone',
      seed,
    };
    log.push(record);
    saveLog();
    /* v159: beri tahu aplikasi bahwa ada sinyal BARU terbit (untuk notifikasi
       HIGH / MID / LOW RISK). Tingkat risiko memakai aturan kartu sinyal: jarak SL dalam pip. */
    try {
      const slPips = Math.round(recordSlPips(record));
      const risk = slPips >= 80 ? 'HIGH' : slPips >= 40 ? 'MID' : 'LOW';
      window.dispatchEvent(new CustomEvent('ppk-new-signal', {
        detail: { id: record.id, sym: record.sym, dir: record.dir, entry: record.entry, sl: record.sl, slPips, risk, mode: record.mode },
      }));
    } catch (err) { }
    return record;
  }

  // API kecil supaya mesin sinyal bisa melihat catatan tanpa membuka variabel internal.
  // v139: pip per simbol dipakai modul Rem Saldo untuk mengubah jarak harga jadi pips.
  window.PPKSymbolPip = (sym) => SYMBOL_PIP[sym] || 0.1;
  window.PPKLog = {
    reconcileCandles,
    auditClosed,
    // alat uji/diagnostik: kosongkan catatan lokal perangkat ini
    reset: () => { try { log.length = 0; saveLog(); return true; } catch (err) { return false; } },
    active: () => log.filter((r) => r.status === 'active' && Date.now() - r.createdAt < ACTIVE_MAX_MS),
    lastClosed: () => log.filter((r) => r.status !== 'active').sort((a, b) => (b.closedAt || 0) - (a.closedAt || 0))[0] || null,
    all: () => log.slice(),
  };

  function resolveRecord(record, status, meta) {
    record.status = status;
    record.closedAt = Date.now();
    if (meta && num(meta.px) != null) record.closePx = num(meta.px);
    record.closedBy = (meta && meta.by) || 'mid';
    // v99: SL yang ditutup pelacak (harga/candle) juga harus tercatat di mesin.
    // Tanpa ini jeda setelah SL dan batas 2 SL/hari bisa lolos tanpa terlihat.
    if (status === 'lost' && !record.slReported) {
      record.slReported = true;
      try { window.PPKEngineSl?.(record.dir); } catch (err) {}
    }
    if (status === 'won') {
      record.pips = record.claimed == null ? 0 : pipsAt(record, record.claimed);
    } else if (status === 'lost') {
      record.pips = -recordSlPips(record);
    } else {
      record.pips = record.claimed == null ? 0 : pipsAt(record, record.claimed);
    }
  }

  /* Cek TP/SL terhadap harga terkini; dipanggil setiap kali feed update. */
  function reconcile(price, sym) {
    const mid = num(price);
    if (mid == null) return false;
    const mine = sym || currentSymbol();
    let changed = false;
    const now = Date.now();
    for (const record of log) {
      if (record.status !== 'active') continue;
      // v96: harga hanya boleh menilai sinyal dengan simbol yang sama. Dulu harga BTC dipakai
      // menilai sinyal XAU (ganti simbol), jadi semua TP "kena" dalam sekali tick.
      if (symbolOf(record) !== mine) continue;
      const entryPx = num(record.entry);
      if (entryPx != null && entryPx > 0 && (mid > entryPx * 2 || mid < entryPx * 0.5)) continue;
      const buy = record.dir === 'BUY';
      const tps = Array.isArray(record.tps) ? record.tps : [];

      const baseline = Number.isFinite(Number(record.baseline)) ? Number(record.baseline) : -1;
      for (let i = 0; i < tps.length; i++) {
        const tp = num(tps[i]);
        if (tp == null) continue;
        if (i <= baseline) continue; // sudah terlewati sebelum sinyal lahir
        if (record.hits.some((h) => h.i === i)) continue;
        const hit = buy ? mid >= tp : mid <= tp;
        if (hit) {
          record.hits.push({ i, at: now, price: mid });
          record.claimed = Math.max(record.claimed == null ? -1 : record.claimed, i);
          changed = true;
        }
      }

      if (tps.length && record.claimed === tps.length - 1) {
        resolveRecord(record, 'won', { px: mid, by: 'mid' });
        changed = true;
        continue;
      }

      const sl = num(record.sl);
      if (sl != null) {
        const slHit = buy ? mid <= sl : mid >= sl;
        if (slHit) {
          // Aturan pengguna: jika TP sudah pernah kena, klaim di TP terakhir yang tercapai.
          resolveRecord(record, record.claimed != null ? 'won' : 'lost', { px: mid, by: 'mid' });
          changed = true;
          continue;
        }
      }

      if (now - record.createdAt > ACTIVE_MAX_MS) {
        resolveRecord(record, 'expired', { by: 'expiry' });
        changed = true;
      }
    }
    if (changed) saveLog();
    return changed;
  }

  /* v95: kejar ketinggalan pakai candle yang sudah tutup.
     Kalau anggota menutup aplikasi (atau HP mati) tepat saat TP kena, dulu status tidak pernah
     berubah karena pengecekan hanya pakai harga live. Sekarang setiap update candle, riwayat
     M1/M5 sejak sinyal lahir dicek ulang: TP mana yang kena, SL kena atau tidak. */
  function claimTp(record, i, at, price) {
    if ((record.hits || []).some((h) => h.i === i)) return false;
    record.hits = record.hits || [];
    record.hits.push({ i, at, price });
    record.claimed = Math.max(record.claimed == null ? -1 : record.claimed, i);
    return true;
  }
  function checkBar(record, bar) {
    const buy = record.dir === 'BUY';
    const tps = Array.isArray(record.tps) ? record.tps : [];
    const baseline = Number.isFinite(Number(record.baseline)) ? Number(record.baseline) : -1;
    const sl = num(record.sl);
    let tpIdx = -1;
    for (let i = 0; i < tps.length; i++) {
      if (i <= baseline) continue;
      const tp = num(tps[i]);
      if (tp == null) continue;
      if (buy ? bar.high >= tp : bar.low <= tp) tpIdx = Math.max(tpIdx, i);
    }
    const slHit = sl != null && (buy ? bar.low <= sl : bar.high >= sl);
    let changed = false;
    if (tpIdx >= 0 && slHit) {
      // TP dan SL kena di candle yang sama: ambil yang lebih dekat ke harga buka (konservatif).
      const tpP = num(tps[tpIdx]);
      const open = num(bar.open) != null ? num(bar.open) : tpP;
      changed = Math.abs(tpP - open) <= Math.abs(open - sl) ? claimTp(record, tpIdx, bar.time, tpP) : false;
      if (!changed) { resolveRecord(record, record.claimed != null ? 'won' : 'lost', { px: bar.close, by: 'candle' }); return true; }
    } else if (tpIdx >= 0) {
      changed = claimTp(record, tpIdx, bar.time, num(tps[tpIdx]));
    } else if (slHit) {
      resolveRecord(record, record.claimed != null ? 'won' : 'lost', { px: bar.close, by: 'candle' });
      return true;
    }
    if (record.claimed === tps.length - 1 && tps.length) { resolveRecord(record, 'won', { px: bar.close, by: 'candle' }); return true; }
    return changed;
  }
  // Ambil candle yang lahir SESUDAH sinyal dibuat, dari seri terbaik yang tersedia.
  // M1 paling presisi tapi cakupannya pendek; sinyal lama pakai M5.
  function candleWindow(record, series) {
    const m1 = (series && series.M1) || [];
    const m5 = (series && series.M5) || [];
    const clean = (arr) => (Array.isArray(arr) ? arr : [])
      .filter((b) => b && !b.isOpen && Number.isFinite(b.time) && Number.isFinite(b.high) && Number.isFinite(b.low))
      .sort((a, b) => a.time - b.time);
    const start = record.createdAt;
    const fresh = Date.now() - record.createdAt <= 4 * 3600000;
    const pick = clean((fresh && m1.length) ? m1 : (m5.length ? m5 : m1))
      // v96: candle yang OPEN sebelum sinyal lahir tidak dipakai — high/low-nya bisa terjadi
      // sebelum sinyal ada, sehingga TP/SL bisa "kena" mundur.
      .filter((b) => b.time >= start);
    return pick;
  }
  function reconcileCandles(series, sym) {
    const m1 = (series && series.M1) || [];
    const m5 = (series && series.M5) || [];
    if (!Array.isArray(m1) && !Array.isArray(m5)) return false;
    if (!m1.length && !m5.length) return false;
    const mine = sym || currentSymbol();
    let changed = false;
    for (const record of log) {
      if (record.status !== 'active') continue;
      if (symbolOf(record) !== mine) continue;
      const list = candleWindow(record, series);
      for (const bar of list) {
        if (record.status !== 'active') break;
        if (checkBar(record, bar)) changed = true;
      }
      if (record.status === 'active' && Date.now() - record.createdAt > ACTIVE_MAX_MS) {
        resolveRecord(record, 'expired'); changed = true;
      }
    }
    if (changed) saveLog();
    return changed;
  }

  /* v96 · AUDIT CATATAN LAMA
     Bug nyata yang dilaporkan member: ID-0047 "TP5 +321 pips" padahal sejak sinyal lahir harga
     XAU cuma sampai 3.781,50 (TP1). Penyebabnya harga BTC dipakai menilai sinyal XAU saat pindah
     simbol. Fungsi ini memutar ulang candle simbol aslinya; kalau hasil tersimpan tidak cocok
     dengan candle (TP tidak pernah tersentuh / SL tidak pernah tersentuh / harga penutup ngawur),
     catatan dikembalikan ke keadaan sebenarnya. Tidak ada catatan yang dibuat "menang" tanpa bukti. */
  function replayRecord(record, bars) {
    const copy = Object.assign({}, record, { hits: [], claimed: null, pips: null, closedAt: null, status: 'active', closePx: null, closedBy: null });
    for (const bar of bars) {
      if (copy.status !== 'active') break;
      checkBar(copy, bar);
    }
    return copy;
  }
  function auditClosed(series, sym) {
    const mine = sym || currentSymbol();
    let fixed = 0;
    for (const record of log) {
      if (record.status === 'active') continue;
      if (symbolOf(record) !== mine) continue;
      const bars = candleWindow(record, series);
      if (bars.length < 2) continue;
      const first = bars[0].time;
      const last = bars[bars.length - 1].time;
      // Data candle harus menutup seluruh umur sinyal; kalau tidak, jangan disentuh.
      if (first > record.createdAt + 3 * 60000) continue;
      if (record.closedAt && record.closedAt - last > 30 * 60000) continue;
      const buy = record.dir === 'BUY';
      const entryPx = num(record.entry);
      const hi = Math.max.apply(null, bars.map((b) => b.high));
      const lo = Math.min.apply(null, bars.map((b) => b.low));
      const claimedTp = record.claimed != null ? num((record.tps || [])[record.claimed]) : null;
      const sl = num(record.sl);
      const tpTouched = claimedTp != null && (buy ? hi >= claimedTp : lo <= claimedTp);
      const slTouched = sl != null && (buy ? lo <= sl : hi >= sl);
      const wildPx = record.closePx != null && entryPx > 0 && (record.closePx > entryPx * 2 || record.closePx < entryPx * 0.5);
      const inconsistent = wildPx
        || (record.claimed != null && !tpTouched)
        || (record.status === 'won' && !tpTouched)
        || (record.status === 'lost' && !slTouched);
      if (!inconsistent) continue;
      const fresh = replayRecord(record, bars);
      record.hits = fresh.hits;
      record.claimed = fresh.claimed;
      record.status = fresh.status;
      record.pips = fresh.pips;
      record.closedAt = fresh.closedAt;
      record.closePx = fresh.closePx;
      record.closedBy = fresh.closedBy || 'repair';
      record.repairedAt = Date.now();
      fixed++;
    }
    if (fixed) saveLog();
    return fixed;
  }

  /* --------------------------------------------------------------- stats */
  function summarize(records) {
    const closed = records.filter((r) => r.status !== 'active');
    const wins = closed.filter((r) => r.status === 'won');
    const losses = closed.filter((r) => r.status === 'lost');
    const expired = closed.filter((r) => r.status === 'expired');
    const running = records.filter((r) => r.status === 'active');
    const grossWin = wins.reduce((s, r) => s + Math.max(0, num(r.pips) || 0), 0);
    const grossLoss = Math.abs(losses.reduce((s, r) => s + Math.min(0, num(r.pips) || 0), 0));
    const net = closed.reduce((s, r) => s + (num(r.pips) || 0), 0);
    const locked = running.reduce((s, r) => s + (r.claimed == null ? 0 : pipsAt(r, r.claimed)), 0);
    const totalNet = net + locked;
    const decided = wins.length + losses.length;
    return {
      closedCount: closed.length,
      wins: wins.length,
      losses: losses.length,
      expired: expired.length,
      running: running.length,
      net,
      locked,
      totalNet,
      grossWin,
      grossLoss,
      winRate: decided ? Math.round((wins.length / decided) * 100) : null,
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? null : null,
      avgWin: wins.length ? Math.round(grossWin / wins.length) : null,
      avgLoss: losses.length ? Math.round(grossLoss / losses.length) : null,
      total: records.length,
    };
  }

  /* ------------------------------------------------------- diagnostik sinyal */
  function diagRows() {
    const d = app()?.signalDiag || {};
    const bias = (v) => (v === 'BUY' ? 'BUY' : v === 'SELL' ? 'SELL' : T('netral', 'neutral'));
    return [
      [T('Harga feed', 'Feed quote'), d.quote ? T('siap', 'ready') : T('menunggu', 'waiting'), !!d.quote],
      [T('Candle M5 tertutup', 'Closed M5 candles'), String(d.m5 == null ? 0 : d.m5), (d.m5 || 0) >= 5],
      // v78: tampilkan jumlah candle HTF supaya jelas kalau datanya masih tipis.
      ['Bias D1', bias(d.biasD1) + (d.d1Bars != null ? ` · ${d.d1Bars} ${T('candle', 'candles')}` : ''), d.biasD1 === 'BUY' || d.biasD1 === 'SELL'],
      ['Bias H4', bias(d.biasH4) + (d.h4Bars != null ? ` · ${d.h4Bars} ${T('candle', 'candles')}` : ''), d.biasH4 === 'BUY' || d.biasH4 === 'SELL'],
      [T('Pembalikan arah (pagar jebol)', 'Direction flip (guard broken)'), d.reversal ? T('ya', 'yes') : T('belum', 'not yet'), !!d.reversal],
      [T('Arah yang dipakai', 'Direction in use'),
        d.biasSource === 'FLIP' ? T('pembalikan struktur (ikut arah baru)', 'structure flip (following the new direction)')
          : d.biasSource === 'M15' ? T('struktur M15 (HTF tipis)', 'M15 structure (thin HTF)')
          : d.biasSource === 'HTF' ? T('bias D1/H4', 'D1/H4 bias') : '—',
        d.biasSource === 'FLIP' ? true : d.biasSource === 'HTF' ? d.bias === d.biasD1 || d.bias === d.biasH4 : d.biasSource === 'M15'],
      [T('Zona demand / supply', 'Demand / supply zones'), `${d.demand || 0} / ${d.supply || 0}`, (d.demand || 0) + (d.supply || 0) > 0],
      [T('Kandidat lolos syarat awal', 'Candidates passing first filters'), String(d.valid == null ? 0 : d.valid), (d.valid || 0) > 0],
      [T('Setup SIAP (menunggu harga di entry)', 'Armed setups (waiting for price at entry)'), String(d.armedCount == null ? 0 : d.armedCount), (d.armedCount || 0) > 0],
      [T('Mode sinyal', 'Signal mode'), d.mode === 'trend' ? T('harga pasar', 'at market') : d.mode === 'zone' ? T('zona', 'zone') : '—', !!d.mode],
      [T('Sinyal berjalan', 'Running signal'), d.adopted ? 'ID-' + String(d.adopted).padStart(4, '0') + ' ' + T('(dilanjutkan)', '(continued)') : '—', !!d.adopted],
    ];
  }

  function diagHtml() {
    const d = app()?.signalDiag || null;
    if (!d) return '';
    const rows = diagRows().map(([label, value, ok]) => `<div class="diag-row"><span>${esc(label)}</span><b class="${ok ? 'ok' : 'wait'}">${esc(value)}</b></div>`).join('');
    return `<div class="diag-box">
      <div class="diag-head">${T('KENAPA BELUM ADA SINYAL', 'WHY NO SIGNAL YET')}<span>${d.at ? timeShort(Date.parse(d.at)) : ''}</span></div>
      ${rows}
      ${d.blocker ? `<p class="diag-blocker">⛔ ${esc(d.blocker)}</p>` : (d.armedCount || 0) > 0
        ? `<p class="diag-ok">◷ ${T('Setup SIAP di zona terdekat — kartu jadi AKTIF begitu harga menyentuh entry. Level tidak bergeser.', 'Setup is READY at the nearest zone — the card turns ACTIVE once price touches the entry. Levels do not move.')}</p>`
        : `<p class="diag-ok">◷ ${T('Mesin belum menemukan zona/level yang layak. Tidak ada sinyal dipaksakan.', 'The engine has not found a usable zone or level yet. No signal is forced.')}</p>`}
    </div>`;
  }

  /* ------------------------------------------------------------- ring SVG */
  const RING_C = 2 * Math.PI * 52;

  function ringSvg(pct, tone) {
    const frac = pct == null ? 0 : Math.max(0, Math.min(100, pct)) / 100;
    const offset = RING_C * (1 - frac);
    const color = tone || (pct == null ? 'var(--dim)' : pct >= 55 ? 'var(--green)' : pct >= 45 ? 'var(--yellow)' : 'var(--red)');
    return `<svg class="ring" viewBox="0 0 120 120" role="img" aria-label="${pct == null ? 'belum ada data' : pct + '% win rate'}">
      <circle cx="60" cy="60" r="52" class="ring-bg"></circle>
      <circle cx="60" cy="60" r="52" class="ring-fg" stroke="${color}" stroke-dasharray="${RING_C.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 60 60)"></circle>
      <text x="60" y="58" class="ring-num">${pct == null ? '—' : pct + '%'}</text>
      <text x="60" y="76" class="ring-label">WIN RATE</text>
    </svg>`;
  }

  function donutSvg(s) {
    const total = s.wins + s.losses + s.expired;
    const segments = [
      { v: s.wins, c: 'var(--green)' },
      { v: s.losses, c: 'var(--red)' },
      { v: s.expired, c: '#5b5f6b' },
    ];
    let start = 0;
    const circles = segments
      .map((seg) => {
        if (!total || !seg.v) return '';
        const len = (seg.v / total) * RING_C;
        const circle = `<circle cx="60" cy="60" r="52" stroke="${seg.c}" stroke-width="16" fill="none" stroke-dasharray="${len.toFixed(1)} ${(RING_C - len).toFixed(1)}" stroke-dashoffset="${(-start).toFixed(1)}" transform="rotate(-90 60 60)"></circle>`;
        start += len;
        return circle;
      })
      .join('');
    return `<svg class="ring donut" viewBox="0 0 120 120" role="img" aria-label="komposisi hasil sinyal">
      <circle cx="60" cy="60" r="52" stroke="rgba(255,255,255,.07)" stroke-width="16" fill="none"></circle>
      ${circles}
      <text x="60" y="58" class="ring-num">${s.winRate == null ? '—' : s.winRate + '%'}</text>
      <text x="60" y="76" class="ring-label">WIN RATE</text>
    </svg>`;
  }

  /* ------------------------------------------------------------- render home */
  function renderHome() {
    const view = $('viewHome');
    if (!view) return;
    const today = startOfToday();
    // Hari ini = sinyal yang ditutup hari ini + sinyal yang masih berjalan (untuk pips terkunci).
    const sym = currentSymbol();
    const mine = recordsAll().filter((r) => symbolOf(r) === sym); // v91: pips hanya untuk simbol yang sedang dilihat
    const todayRecords = mine.filter((r) => (r.status !== 'active' && r.closedAt && r.closedAt >= today) || r.status === 'active');
    const s = summarize(todayRecords);
    const all = summarize(mine);
    // v98: kalau server punya sinyal berjalan untuk simbol ini, itu yang ditampilkan
    // sebagai sinyal resmi (sama di semua perangkat).
    const serverActive = usingServer()
      ? serverSignals.filter((r) => r.sym === sym && r.status === 'active').sort((a, b) => b.createdAt - a.createdAt)[0]
      : null;
    const localZone = app()?.zoneSignal || null;
    const zoneSignal = serverActive
      ? { dir: serverActive.dir, sl: serverActive.sl, entry: serverActive.entry, tps: serverActive.tps, mode: serverActive.mode, reason: serverActive.reason, server: true }
      : localZone;
    const mid = num(app()?.quote?.mid);

    // v85: rincian per jenis sinyal — dihitung dari catatan di perangkat ini.
    const MODE_LABEL = { ob: 'ZONA OB', zone: 'ZONA SND', snr: 'SNR', sweep: 'SWEEP', trend: T('IKUT TREN', 'TREND') };
    const modeRows = Object.keys(MODE_LABEL).map((key) => {
      const rows = mine.filter((r) => (r.mode || 'zone') === key);
      if (!rows.length) return null;
      const ss = summarize(rows);
      return `<div class="bd-line"><span>${esc(MODE_LABEL[key])}</span><span>${ss.winRate == null ? '—' : ss.winRate + '%'}</span><b class="${ss.net > 0 ? 'up' : ss.net < 0 ? 'down' : ''}">${signed(ss.net)}p</b><span class="muted">${ss.wins}W·${ss.losses}L</span></div>`;
    }).filter(Boolean);
    const modeCard = modeRows.length ? `<article class="card breakdown">
        <div class="bd-head"><b>${T('Per jenis sinyal', 'By signal type')}</b><span>${T('CATATAN LOKAL', 'LOCAL LOG')}</span></div>
        ${modeRows.join('')}
      </article>` : '';

    const signalBlock = zoneSignal
      ? `<article class="card mini-signal ${zoneSignal.dir === 'BUY' ? 'buy' : 'sell'}">
          <div class="mini-signal-top">
            <span class="tag-dir ${zoneSignal.dir === 'BUY' ? 'buy' : 'sell'}">${zoneSignal.dir}</span>
            <span class="mini-signal-meta">${({ ob: T('Zona OB', 'OB zone'), snr: 'SNR', sweep: T('Sweep likuiditas', 'Liquidity sweep'), trend: T('Sinyal pasar', 'Market signal') }[zoneSignal.mode] || T('Zona SND', 'SND zone'))} · SL ${px(zoneSignal.sl)} · ${zoneSignal.server ? T('SERVER', 'SERVER') : T('LOKAL', 'LOCAL')}</span>
          </div>
          ${(() => { const g = gradeOf(zoneSignal);
            return g ? `<div class="risk-chip ${gradeClass(g)}">${T('ZONA', 'ZONE')} ${g} · ${gradePips(zoneSignal)} pips</div>` : ''; })()}
          <div class="mini-signal-body">
            <div><small>ENTRY</small><b>${px(zoneSignal.entry)}</b></div>
            <div><small>TP1</small><b class="ok">${px(zoneSignal.tps?.[0])}</b></div>
            <div><small>TP5</small><b class="ok">${px(zoneSignal.tps?.[4])}</b></div>
          </div>
          <button class="mini-link" type="button" data-goto="signals">${T('Lihat detail sinyal', 'View signal detail')} →</button>
        </article>`
      : (() => {
          const st = engineStatus() || {};
          const why = st.dailyStop
            ? T(`Batas harian ${st.slToday}/${st.maxSl} SL — sinyal lanjut besok (WIB).`, `Daily limit ${st.slToday}/${st.maxSl} SL — signals resume tomorrow (WIB).`)
            : st.cooldownMin > 0
              ? T(`Jeda ${st.cooldownMin} menit setelah SL terakhir.`, `Cooling down ${st.cooldownMin} min after the last SL.`)
              : (st.blocker || T('Menunggu setup yang lolos semua syarat.', 'Waiting for a setup that passes every rule.'));
          return `<article class="card empty-card">
          <b>${T('Belum ada sinyal aktif', 'No active signal')}</b>
          <p>${esc(why)}</p>
          ${diagHtml()}
        </article>`;
        })();

    view.innerHTML = `
      <div class="news-risk-banner hidden"></div>

      <article class="card today-card">
        <div class="today-head">
          <b>${T('Hari ini', 'Today')} <span class="today-sym">${esc(symbolLabel(currentSymbol()))}</span></b>
          <span class="today-date">${new Date().toLocaleDateString(EN() ? 'en-GB' : 'id-ID', { day: 'numeric', month: 'short' })}</span>
        </div>
        <div class="today-body">
          <div class="today-ring">${ringSvg(s.winRate)}</div>
          <div class="today-stats">
            <div><small>NET PIPS</small><b class="${s.totalNet > 0 ? 'up' : s.totalNet < 0 ? 'down' : ''}">${signed(s.totalNet)}</b></div>
            <div><small>CLOSED</small><b>${s.closedCount}</b></div>
            <div><small>AI ENGINE</small><b class="rec">${s.wins}W - ${s.losses}L</b></div>
            <div><small>ACTIVE</small><b>${all.running}</b></div>
          </div>
        </div>
        <div class="today-foot">
          <div><small>WINS</small><b class="up">${s.wins}</b></div>
          <div><small>LOSSES</small><b class="down">${s.losses}</b></div>
          <div><small>RUNNING</small><b>${all.running}</b></div>
        </div>
        <div class="alltime">DI PERANGKAT INI · <b class="${all.net > 0 ? 'up' : all.net < 0 ? 'down' : ''}">${all.winRate == null ? '—' : all.winRate + '% WR'}</b> · <b class="${all.totalNet > 0 ? 'up' : all.totalNet < 0 ? 'down' : ''}">${signed(all.totalNet)} pips</b> · ${all.total} ${T('sinyal', 'signals')} <span class="hint">${T('(catatan di HP ini, bukan rekor semua anggota)', '(recorded on this phone, not the whole group)')}</span></div>
        <div class="pip-split">${T('Sudah tutup', 'Closed')} <b class="${s.net > 0 ? 'up' : s.net < 0 ? 'down' : ''}">${signed(s.net)}p</b> · ${T('Terkunci di TP', 'Locked at TP')} <b class="up">${signed(s.locked)}p</b></div>
      </article>

      ${signalBlock}

      ${modeCard}

      <p class="view-note">${T('Statistik dihitung dari sinyal yang terlacak di perangkat ini. Status TP/SL diperiksa dari candle feed aplikasi (ScoreCM/BiQuote), bukan harga eksekusi JustMarkets — angkanya bisa beda tipis dengan MT5. Bukan jaminan hasil.', 'Stats are computed from signals tracked on this device. TP/SL status is checked against the app feed candles (ScoreCM/BiQuote), not JustMarkets execution prices — it can differ slightly from MT5. Not a guarantee of results.')}</p>
    `;
    try { window.PPKNews?.updateRiskBanner?.(); } catch (err) {}
  }

  /* ---------------------------------------------------------- render signals */
  function signalStatusLabel(r) {
    if (r.status === 'active') {
      return r.claimed != null
        ? `<span class="sig-pill hit">TP${r.claimed + 1} +${pipsAt(r, r.claimed)}p</span>`
        : `<span class="sig-pill live">${T('AKTIF', 'ACTIVE')}</span>`;
    }
    if (r.status === 'won') return `<span class="sig-pill hit">TP${(r.claimed == null ? 0 : r.claimed) + 1} +${num(r.pips) || 0}p</span>`;
    if (r.status === 'lost') return `<span class="sig-pill lost">SL ${num(r.pips) || -recordSlPips(r)}p</span>`;
    return `<span class="sig-pill exp">${T('KEDALUWARSA', 'EXPIRED')}</span>`;
  }

  function progressOf(r) {
    if (r.status === 'won') return 1;
    if (r.status === 'lost' || r.status === 'expired') return 0;
    const mid = num(app()?.quote?.mid);
    const from = num(r.entry);
    const to = num((r.tps || [])[4]);
    if (mid == null || from == null || to == null || to === from) return 0.02;
    return Math.max(0.02, Math.min(0.98, (mid - from) / (to - from)));
  }

  // v96: angka pips saja menyesatkan ("kok 321 pips?"). Setiap angka pips sekarang
  // disertai jarak harga sebenarnya, karena 1 pip beda per instrumen.
  function distText(r, pipsValue) {
    const v = Math.abs(Number(pipsValue) || 0) * pipOf(r);
    const dec = v >= 100 ? 0 : v >= 10 ? 1 : 2;
    const txt = v.toLocaleString(EN() ? 'en-US' : 'id-ID', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    return `${txt} ${T('poin harga', 'price pts')}`;
  }
  function resultText(r) {
    const pips = num(r.pips) || 0;
    if (r.status === 'won') return `<p class="sig-result up">${T('Hasil', 'Result')}: <b>+${pips} pips</b> <i>(${distText(r, pips)})</i></p>`;
    if (r.status === 'lost') return `<p class="sig-result down">${T('Hasil', 'Result')}: <b>${pips} pips</b> <i>(${distText(r, pips)})</i></p>`;
    if (r.status === 'expired') return `<p class="sig-result muted">${T('Kedaluwarsa tanpa TP/SL', 'Expired without TP/SL')}</p>`;
    if (r.claimed != null) return `<p class="sig-result up">${T('Berjalan', 'Running')}: <b>+${pipsAt(r, r.claimed)} pips</b> <i>(${distText(r, pipsAt(r, r.claimed))})</i> · TP${r.claimed + 1} ${T('tercapai', 'reached')}</p>`;
    const mid = num(app()?.quote?.mid);
    const floating = mid != null && num(r.entry) != null ? Math.round(((mid - r.entry) / pipOf(r)) * (r.dir === 'BUY' ? 1 : -1)) : null;
    return `<p class="sig-result">${T('Berjalan', 'Running')}${floating == null ? '' : `: <b>${floating > 0 ? '+' : ''}${floating} pips</b>`}</p>`;
  }

  function signalItem(r) {
    const buy = r.dir === 'BUY';
    const flatZone = r.zone && r.zone.top != null && r.zone.bottom != null && Math.abs(Number(r.zone.top) - Number(r.zone.bottom)) < 0.005;
    const zone = flatZone ? px(r.entry) : r.zone && r.zone.top != null && r.zone.bottom != null ? `${px(r.zone.bottom)} – ${px(r.zone.top)}` : '—';
    const slPips = Math.abs((num(r.entry) || 0) - (num(r.sl) || 0)) / pipOf(r);
    const tp1Pips = Math.abs((num((r.tps || [])[0]) || 0) - (num(r.entry) || 0)) / pipOf(r);
    const rr = slPips > 0 ? (tp1Pips / slPips) : 1;
    // v196 — SATU aturan label risiko untuk semua tempat: jarak SL ke entry.
    // ≤40 pips LOW RISK · ≤80 pips MID RISK · di atas 80 pips HIGH RISK.
    const riskLabel = slPips > 80 ? T('ZONA HIGH RISK', 'HIGH RISK ZONE') : slPips > 40 ? T('ZONA MID RISK', 'MID RISK ZONE') : T('ZONA LOW RISK', 'LOW RISK ZONE');
    const riskClass = slPips > 80 ? 'high' : slPips > 40 ? 'mid' : 'low';
    const fill = progressOf(r);
    const tps = (r.tps || []).map((tp, i) => {
      const hitInfo = (r.hits || []).find((h) => h.i === i);
      return `<div class="sig-tp ${hitInfo ? 'hit' : ''}">
        <small>TP${i + 1}${hitInfo ? ' ✓' : ''}</small>
        <b>${px(tp)}</b>
        <i>+${pipsAt(r, i)}p</i>
        <em>${hitInfo ? timeShort(hitInfo.at) : '—'}</em>
      </div>`;
    }).join('');

    return `<article class="sig-item ${buy ? 'buy' : 'sell'}">
      <div class="sig-head">
        <span class="tag-dir ${buy ? 'buy' : 'sell'}">${r.dir}</span>
        <div class="sig-idwrap"><b>ID-${String(r.id).padStart(4, '0')}</b><span>${esc(r.tf)} · ${esc(r.kind)} · ${({ ob: T('Zona OB', 'OB zone'), snr: 'SNR', sweep: 'Sweep', trend: T('Ikut tren', 'Trend follow') }[r.mode] || T('Zona SND', 'SND zone'))}</span></div>
        ${signalStatusLabel(r)}
      </div>
      <div class="sig-row">
        <div class="sig-box"><small>${flatZone ? T('ENTRY · HARGA PASAR', 'ENTRY · AT MARKET') : T('ENTRY ZONE', 'ENTRY ZONE')} ${r.status !== 'active' || r.claimed != null ? '✓' : ''}</small><b>${zone}</b><i>${flatZone ? T('sinyal mengikuti tren', 'trend signal') : T('entry', 'entry') + ' ' + px(r.entry)}</i></div>
        <div class="sig-box"><small>SL</small><b class="down">${px(r.sl)}</b><i>−${Math.round(slPips)}p</i></div>
      </div>
      <div class="sig-tps">${tps}</div>
      ${r.reason ? `<p class="sig-note">${esc(r.reason)}</p>` : ''}
      ${resultText(r)}
      ${r.repairedAt ? `<p class="sig-fix" style="margin:6px 0 0;font-size:11px;line-height:1.5;opacity:.75">${T('Dikoreksi otomatis: hasil lama dihitung dari harga instrumen lain, sekarang dicek ulang dari candle simbol ini.', 'Auto-corrected: the old result was computed from another instrument\'s price, now re-checked against this symbol\'s candles.')}</p>` : ''}
      <div class="sig-progress" role="img" aria-label="progres sinyal"><span class="sig-progress-fill" style="width:${(fill * 100).toFixed(1)}%"></span><i class="sig-progress-mark" style="left:${(fill * 100).toFixed(1)}%"></i></div>
      <div class="sig-foot">
        <span><b class="risk-chip ${riskClass}">${riskLabel} · ${Math.round(slPips)} pips</b> · R:R TP1 1:${rr.toFixed(1)}${(() => { const t5 = num((r.tps || [])[4]); if (t5 == null || !slPips) return ''; const r5 = Math.abs(t5 - (num(r.entry) || 0)) / pipOf(r) / slPips; return ` · TP5 1:${r5.toFixed(1)}`; })()}</span>
        <span>${T('Dibuat', 'Created')} ${timeShort(r.createdAt)}${r.closedAt ? ` · ${T('tutup', 'closed')} ${timeShort(r.closedAt)}` : ''}</span>
      </div>
    </article>`;
  }

  let signalFilter = 'all';

  function renderSignalList() {
    const host = $('signalList');
    if (!host) return;
    const rows = recordsAll();
    const filtered = rows
      .filter((r) => (signalFilter === 'all' ? true : r.status === signalFilter))
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt);

    document.querySelectorAll('#signalFilters .chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === signalFilter);
    });

    // Tombol audit: satu ketuk menyalin keadaan mesin (feed, bias, jeda, catatan, server)
    // supaya member bisa mengirimkannya tanpa membuka konsol.
    const banner = `<div style="display:flex;gap:8px;align-items:flex-start;margin:0 0 10px">`
      + `<p class="view-note small" id="signalSourceNote" style="margin:0;flex:1">${esc(sourceNote())}</p>`
      + `<button type="button" class="chip" data-audit style="white-space:nowrap">${T('Salin audit', 'Copy audit')}</button></div>`;
    host.innerHTML = banner + (filtered.length
      ? filtered.map(signalItem).join('')
      : (signalFilter === 'all' ? '' : emptyWhyCard()) + `<div class="empty-card small"><b>${T('Belum ada sinyal di kategori ini', 'No signals in this category yet')}</b><p>${T('Riwayat tersimpan otomatis di perangkat ini setiap kali sinyal zona terbentuk.', 'History is saved automatically on this device whenever a zone signal forms.')}</p>${signalFilter === 'all' ? diagHtml() : ''}</div>`);
  }

  function renderZones() {
    const host = $('zoneList');
    if (!host) return;
    const zones = app()?.chartZones || [];
    const mid = num(app()?.quote?.mid);
    const badge = $('zoneCountBadge');
    if (badge) badge.textContent = `(${zones.length})`;
    if (!zones.length) {
      host.innerHTML = `<div class="empty-card small"><b>${T('Belum ada zona', 'No zones yet')}</b><p>${T('Zona demand/supply dibentuk dari swing M5 tertutup.', 'Demand/supply zones are built from closed M5 swings.')}</p></div>`;
      return;
    }
    host.innerHTML = zones
      .slice()
      .sort((a, b) => (b.strength || 0) - (a.strength || 0))
      .map((z) => {
        const buy = z.type === 'demand';
        let distTxt = '—';
        if (mid != null && Number.isFinite(Number(z.top)) && Number.isFinite(Number(z.bottom))) {
          if (mid > z.top) distTxt = T(`harga ${Math.round((mid - z.top) / PIP)}p di atas zona`, `price ${Math.round((mid - z.top) / PIP)}p above zone`);
          else if (mid < z.bottom) distTxt = T(`harga ${Math.round((z.bottom - mid) / PIP)}p di bawah zona`, `price ${Math.round((z.bottom - mid) / PIP)}p below zone`);
          else distTxt = T('harga di dalam zona', 'price inside zone');
        }
        return `<article class="zone-item ${buy ? 'buy' : 'sell'}">
          <div class="zone-head">
            <span class="tag-dir ${buy ? 'buy' : 'sell'}">${buy ? 'BUY' : 'SELL'}</span>
            <span class="zone-kind">${buy ? T('Demand', 'Demand') : T('Supply', 'Supply')}</span>
            <span class="zone-dist">${distTxt}</span>
          </div>
          <div class="zone-range"><b>${px(z.bottom)}</b><span>–</span><b>${px(z.top)}</b></div>
          <div class="zone-foot">${T('Kekuatan', 'Strength')} ${z.strength ? px(z.strength) : '—'} · ${timeShort(z.time)}</div>
        </article>`;
      })
      .join('');
  }

  /* ------------------------------------------------------------- render stats */
  function renderStats() {
    const host = $('viewStats');
    if (!host) return;
    const symNow = currentSymbol();
    const mine = recordsAll().filter((r) => symbolOf(r) === symNow); // v91: statistik per instrumen
    const s = summarize(mine);
    const pf = s.profitFactor;
    const breakdown = ['M5', 'M15', 'M30', 'H1'].map((tf) => {
      const rows = mine.filter((r) => r.tf === tf);
      const ss = summarize(rows);
      return { tf, ...ss };
    }).filter((b) => b.total > 0);

    host.innerHTML = `
      <div class="stats-head">
        <h2>Stats</h2>
        <p>${usingServer() ? T('Terlacak dari sinyal server (sama untuk semua member).', 'Tracked from server signals (identical for every member).') : T('Terlacak dari sinyal di perangkat ini.', 'Tracked from signals on this device.')} · <b>${esc(symbolLabel(symNow))}</b> <span class="muted">(${T('1 pip = ', '1 pip = ')}${(SYMBOL_PIP[symNow] || 0.1).toString().replace('.', EN() ? '.' : ',')})</span></p>
      </div>

      <article class="card stats-hero">
        ${donutSvg(s)}
        <div class="stats-legend">
          <div><span class="ldot up"></span>${T('Menang', 'Wins')}<b>${s.wins}</b></div>
          <div><span class="ldot down"></span>${T('Kalah', 'Losses')}<b>${s.losses}</b></div>
          <div><span class="ldot gray"></span>${T('Kedaluwarsa', 'Expired')}<b>${s.expired}</b></div>
        </div>
      </article>

      <div class="metric-grid">
        <article class="card metric"><small>NET PIPS</small><b class="${s.totalNet > 0 ? 'up' : s.totalNet < 0 ? 'down' : ''}">${signed(s.totalNet)}</b></article>
        <article class="card metric"><small>PROFIT FACTOR</small><b class="gold">${pf == null ? '—' : pf.toFixed(2) + '×'}</b></article>
        <article class="card metric"><small>${T('SINYAL TERLACAK', 'SIGNALS TRACKED')}</small><b>${s.total}</b></article>
        <article class="card metric"><small>AVG WIN / LOSS</small><b>${s.avgWin == null ? '—' : s.avgWin + 'p'} <span class="sep">/</span> ${s.avgLoss == null ? '—' : s.avgLoss + 'p'}</b></article>
      </div>

      <article class="card breakdown">
        <div class="bd-head"><b>Pip P&amp;L ${T('rincian', 'breakdown')}</b><span>AGGREGATE</span></div>
        <div class="bd-row">
          <div><small>WON</small><b class="up">${signed(s.grossWin)}p</b></div>
          <div><small>LOST</small><b class="down">−${Math.round(s.grossLoss)}p</b></div>
        </div>
        <div class="bd-line"><span>${T('Terkunci di TP (sinyal berjalan)', 'Locked at TP (running)')}</span><b class="up">${signed(s.locked)}p</b><span class="muted">${s.running}</span></div>
      </article>

      ${breakdown.length ? `<article class="card breakdown">
        <div class="bd-head"><b>${T('Per timeframe', 'By timeframe')}</b><span>${breakdown.length} TF</span></div>
        ${breakdown.map((b) => `<div class="bd-line"><span>${esc(b.tf)}</span><span>${b.winRate == null ? '—' : b.winRate + '%'}</span><b class="${b.net > 0 ? 'up' : b.net < 0 ? 'down' : ''}">${signed(b.net)}p</b><span class="muted">${b.total}</span></div>`).join('')}
      </article>` : ''}

      <p class="view-note small">${T('Skala pip di aplikasi: XAUUSD 1 pip = 0,10 · BTCUSD 1 pip = 1 · US100 1 pip = 1. Jadi 321 pips di XAU = 32,1 dolar per ons, bukan 321 dolar.', 'Pip scale in this app: XAUUSD 1 pip = 0.10 · BTCUSD 1 pip = 1 · US100 1 pip = 1. So 321 pips on XAU = $32.1 per ounce, not $321.')}</p>
      <p class="view-note small">${T('Sinyal dihitung di perangkat ini dari feed ScoreCM/BiQuote, memakai pengaturan mode sinyal dan catatan lokal perangkat. Karena itu perangkat lain bisa berbeda 1 candle atau berbeda mode — bukan sinyal yang sama dari server.', 'Signals are computed on this device from the ScoreCM/BiQuote feed, using this device\'s signal mode and local log. Another device may therefore differ by one candle or by mode — these are not server-published signals.')}</p>
      <p class="view-note">${T('Win rate dihitung dari sinyal yang sudah selesai (TP/SL), tanpa sinyal kedaluwarsa. Aturan klaim: bila TP sudah tercapai lalu harga berbalik kena SL, hasil dicatat di TP terakhir yang tercapai.', 'Win rate is computed from finished signals (TP/SL) without expired ones. Claim rule: if a TP was reached and price later hit SL, the result is booked at the last TP reached.')}</p>
      <button class="ghost-btn" id="resetLogBtn" type="button">${T('Hapus riwayat & statistik di perangkat ini', 'Clear local history & stats')}</button>
    `;
  }

  /* --------------------------------------------------- chart extras (panel) */
  function initChartExtras(chartCard) {
    if (!chartCard || $('chartExtras') || !chartCard.parentElement) return;
    const wrap = document.createElement('div');
    wrap.id = 'chartExtras';
    wrap.className = 'chart-extras';
    wrap.innerHTML = `
      <article class="card act-panel">
        <button class="act-head" id="activePanelToggle" type="button" aria-expanded="true">
          <span id="activeCountLabel">0 ${T('SINYAL AKTIF', 'ACTIVE SIGNAL')}</span>
          <span class="act-caret" id="activeCaret">⌃</span>
        </button>
        <div class="act-body" id="activeBody"></div>
      </article>
      <article class="card key-panel">
        <div class="key-head"><span>KEY LEVELS</span><span id="keyLevelNote">FIB D1</span></div>
        <div class="key-chips" id="keyChips"></div>
      </article>`;
    chartCard.parentElement.insertBefore(wrap, chartCard.nextSibling);
  }

  function renderChartExtras() {
    const body = $('activeBody');
    if (!body) return;
    const active = log.filter((r) => r.status === 'active').slice().sort((a, b) => b.createdAt - a.createdAt);
    const label = $('activeCountLabel');
    if (label) label.textContent = `${active.length} ${active.length === 1 ? T('SINYAL AKTIF', 'ACTIVE SIGNAL') : T('SINYAL AKTIF', 'ACTIVE SIGNALS')}`;

    body.innerHTML = active.length
      ? active.map((r) => {
        const buy = r.dir === 'BUY';
        return `<div class="act-row ${buy ? 'buy' : 'sell'}">
          <div class="act-left">
            <span class="tag-dir ${buy ? 'buy' : 'sell'}">${r.dir}</span>
            <div><b>ID-${String(r.id).padStart(4, '0')}</b><span>${esc(r.tf)} · ${esc(r.kind)} · ${timeShort(r.createdAt)}</span></div>
          </div>
          <div class="act-levels">
            <div class="act-tp"><small>TP1</small><b>${px((r.tps || [])[0])}</b></div>
            <div class="act-tp"><small>TP2</small><b>${px((r.tps || [])[1])}</b></div>
            <div class="act-entry"><small>ENTRY</small><b>${px(r.entry)}</b><small class="down">SL ${px(r.sl)}</small></div>
          </div>
        </div>`;
      }).join('')
      : `<p class="act-empty">${T('Tidak ada sinyal aktif. Sinyal muncul otomatis saat ada zona valid.', 'No active signal. Signals appear automatically once a valid zone exists.')}</p>${diagHtml()}`;

    const chips = $('keyChips');
    if (chips) {
      const levels = app()?.keyLevels || [];
      chips.innerHTML = levels.length
        ? levels.map((lv) => `<span class="key-chip"><b>${esc(lv.label)}</b> ${px(lv.price)}</span>`).join('')
        : `<span class="key-chip muted">${T('menunggu candle D1/H4', 'waiting for D1/H4 candles')}</span>`;
    }
  }

  /* --------------------------------------------------------------- layout */
  function moveInto(panelId, nodes) {
    const panel = $(panelId);
    if (!panel) return;
    nodes.forEach((node) => {
      if (node && node.parentElement !== panel) panel.appendChild(node);
    });
  }

  function prependInto(panelId, node) {
    const panel = $(panelId);
    if (!panel || !node) return;
    panel.insertBefore(node, panel.firstChild);
  }

  function initLayout() {
    const quoteCard = $('mainPrice')?.closest('.card');
    const chartCard = $('chart')?.closest('.card');
    const conditionsCard = $('cD1')?.closest('.card');
    const feedCard = document.querySelector('.card.feed-info');
    const warning = document.querySelector('#dashboard > .warning');

    const kicker = $('signalKicker');
    if (kicker) kicker.textContent = T('SINYAL LIVE · ZONA OTOMATIS', 'LIVE SIGNAL · AUTO ZONE');

    // v117: chart candle lama DIHAPUS dari tampilan — diganti chart live multi-TF (market.js).
    // Kartunya disembunyikan saja supaya mesin sinyal lama tetap berjalan tanpa error.
    if (chartCard) chartCard.classList.add('hidden');
    // kartu ringkasan scanner chart lama ikut hilang bersama chart-nya
    if ($('chartScannerCard')) $('chartScannerCard').classList.add('hidden');
    moveInto('viewChart', [quoteCard, warning]);
    // urutan tab Market: chart live → kartu harga → panel scanner
    const scanPanel = $('scanPanel');
    if (quoteCard && scanPanel && scanPanel.parentElement) scanPanel.parentElement.insertBefore(quoteCard, scanPanel);
    prependInto('signalsPane', $('signalCard'));
    moveInto('signalsPane', [$('signalHistoryCard')]);
    moveInto('viewAnalyzer', [$('advCard'), conditionsCard, feedCard, $('guideCard'), $('adminCard')]);

    // Baru sembunyikan tata letak lama kalau pemindahan kartu berhasil.
    const grid = document.querySelector('#dashboard > .grid');
    if (grid && !grid.querySelector('.left > .card, .right > .card')) grid.classList.add('hidden');
    $('views')?.classList.remove('hidden');
    $('tabBar')?.classList.remove('hidden');
  }

  const VIEWS = ['home', 'chart', 'live', 'signals', 'stats', 'news', 'analyzer', 'market'];
  let currentView = 'home';
  window.PPKShowView = (n) => showView(n);

  // v187: modul berat dimuat saat tabnya benar-benar dibuka (bukan saat login).
  function lazyModule(src, after) {
    try {
      if (window.PPKLazy) window.PPKLazy(src, { n: after });
      else if (typeof after === 'function') after();
    } catch (err) { try { if (typeof after === 'function') after(); } catch (e2) { } }
  }
  function showView(name, opts) {
    // Tab Scanner boleh dibuka siapa saja untuk MELIHAT tampilannya; isi & datanya
    // tetap dikunci (lihat PPKScanner: layar "Hayo Langganan Dulu" untuk non-VVIP).
    const target = VIEWS.includes(name) ? name : 'home';
    currentView = target;
    // v126: tandai tab aktif di <body> supaya CSS bisa menyembunyikan ringkasan pasar
    // di tab selain Home (layar tidak penuh kartu yang sama berulang).
    try { document.body.dataset.view = target; } catch (err) { }
    VIEWS.forEach((v) => {
      const el = $('view' + v.charAt(0).toUpperCase() + v.slice(1));
      if (el) el.classList.toggle('hidden', v !== target);
    });
    document.querySelectorAll('#tabBar .tab').forEach((btn) => {
      const active = btn.dataset.view === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (target === 'chart') {
      try { window.PPKMarket?.mount?.(); window.PPKMarket?.refresh?.(); } catch (err) {}
      // v187: mesin pindai (38 KB gz) diunduh saat tab Chart dibuka, bukan saat login.
      if (window.PPKScanner) { try { window.PPKScanner.mount?.(); } catch (err) {} }
      else lazyModule('scanner.js', () => {
        try { window.PPKScanner?.mount?.(); } catch (err) {}
        // setelah mesin pindai siap, gambar ulang chart supaya lapisan VVIP langsung muncul
        try { window.PPKMarket?.refresh?.(); } catch (err) {}
      });
      initChartExtras($('chart')?.closest('.card'));
      renderChartExtras();
      requestAnimationFrame(() => {
        try { app()?.redraw?.(); } catch (err) {}
        window.dispatchEvent(new Event('resize'));
      });
    }
    // v175: tab Chart Live dihapus (Bang: kurang berguna). Chart biasa yang dipakai.
    if (target === 'home') renderHome();
    if (target === 'signals') { renderSignalList(); renderZones(); }
    if (target === 'stats') renderStats();
    if (target === 'news') {
      // v187: news.js baru diunduh di sini, bukan saat login.
      const paintNews = () => { try { window.PPKNews?.mount?.(); window.PPKNews?.refreshCalendar?.(); window.PPKNews?.renderResult?.($('newsResult')); } catch (err) {} };
      if (window.PPKNews) paintNews(); else lazyModule('news.js', paintNews);
    }
    // tab Scanner sudah dilebur ke tab Chart (v117) — tidak ada lagi view sendiri.
    if (target === 'chart') {
      // v130: jangan biarkan chart tertutup bilah navigasi bawah — begitu tab Chart
      // dibuka, kartu market langsung diposisikan penuh di layar.
      requestAnimationFrame(() => {
        const card = $('mkCard');
        if (!card) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
        const y = card.getBoundingClientRect().top + window.scrollY - 10;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (opts && opts.seg === 'zones') setSignalSeg('zones');
    else if (target === 'signals') setSignalSeg(signalSeg);
  }

  let signalSeg = 'signals';

  function setSignalSeg(seg) {
    signalSeg = seg === 'zones' ? 'zones' : 'signals';
    $('signalsPane')?.classList.toggle('hidden', signalSeg !== 'signals');
    $('zonesPane')?.classList.toggle('hidden', signalSeg !== 'zones');
    $('segSignals')?.classList.toggle('active', signalSeg === 'signals');
    $('segZones')?.classList.toggle('active', signalSeg === 'zones');
    if (signalSeg === 'zones') renderZones();
  }

  /* ---------------------------------------------------------------- sync */
  let lastRenderAt = 0;

  function refreshAll(force) {
    const now = Date.now();
    if (!force && now - lastRenderAt < 900) return;
    lastRenderAt = now;
    reconcile(app()?.quote?.mid, app()?.quote?.symbol || currentSymbol());
    if (currentView === 'home') renderHome();
    if (currentView === 'signals') { renderSignalList(); renderZones(); }
    if (currentView === 'stats') renderStats();
    if (currentView === 'chart') renderChartExtras();
    syncSignalState();
  }

  function syncSignalState() {
    const zs = app()?.zoneSignal;
    if (zs) createRecord(zs);
    const active = log.find((r) => r.status === 'active');
    const label = active ? 'ID-' + String(active.id).padStart(4, '0') : '';
    if (window.__ppkActiveSignalId !== label) {
      window.__ppkActiveSignalId = label;
      try { app()?.redraw?.(); } catch (err) {}
    }
    const card = document.querySelector('.mini-signal');
    if (!card) renderHomeIfEmpty();
  }

  function renderHomeIfEmpty() {
    if (currentView === 'home' && !$('viewHome')?.querySelector('.today-card')) renderHome();
  }

  /* ----------------------------------------------------------------- boot */
  function boot() {
    loadLog();
    initLayout();

    document.addEventListener('click', (event) => {
      const goto = event.target.closest('[data-goto]');
      if (goto) {
        const seg = goto.dataset.seg;
        showView(goto.dataset.goto, seg ? { seg } : null);
        return;
      }
      const tab = event.target.closest('#tabBar .tab');
      if (tab) { showView(tab.dataset.view); return; }
      if (event.target.closest('#activePanelToggle')) {
        const body = $('activeBody');
        const caret = $('activeCaret');
        const btn = $('activePanelToggle');
        if (body) {
          const open = body.classList.toggle('hidden') === false;
          btn?.setAttribute('aria-expanded', open ? 'true' : 'false');
          if (caret) caret.textContent = open ? '⌃' : '⌄';
        }
        return;
      }
      if (event.target.closest('#segSignals')) { setSignalSeg('signals'); return; }
      if (event.target.closest('#segZones')) { setSignalSeg('zones'); return; }
      const auditBtn = event.target.closest('[data-audit]');
      if (auditBtn) {
        (async () => {
          let text = '{}';
          try { text = window.PPKAuditText ? window.PPKAuditText() : JSON.stringify(window.PPKAudit ? window.PPKAudit() : {}); } catch (err) {}
          try { await navigator.clipboard.writeText(text); } catch (err) {
            try { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } catch (err2) {}
          }
          auditBtn.textContent = T('Audit tersalin ✓', 'Audit copied ✓');
          setTimeout(() => { auditBtn.textContent = T('Salin audit', 'Copy audit'); }, 2600);
        })();
        return;
      }
      const chip = event.target.closest('#signalFilters .chip');
      if (chip) { signalFilter = chip.dataset.filter; renderSignalList(); return; }
      if (event.target.closest('#resetLogBtn')) {
        const ok = window.confirm(T('Hapus seluruh riwayat sinyal & statistik di perangkat ini? Tindakan ini tidak bisa dibatalkan.', 'Delete all signal history & stats on this device? This cannot be undone.'));
        if (ok) { log = []; saveLog(); renderStats(); showView('stats'); }
      }
    });

    window.addEventListener('ppk-signal-eval', () => {
      reconcile(app()?.quote?.mid, app()?.quote?.symbol || currentSymbol());
      syncSignalState();
      if (currentView === 'home') renderHome();
      if (currentView === 'signals') { renderSignalList(); renderZones(); }
      if (currentView === 'stats') renderStats();
      if (currentView === 'chart') renderChartExtras();
    });

    window.addEventListener('member-locale-change', () => showView(currentView, { force: true }));
    window.addEventListener('member-symbol-change', () => showView(currentView, { force: true })); // v91: label & statistik ikut simbol
    window.addEventListener('member-dashboard-open', () => showView('home'));

    setInterval(() => {
      if (!app()?.session) return;
      if (document.hidden) return;
      refreshAll(false);
    }, 5000);

    // v98: sinyal server — muat saat mulai, lalu tiap 30 detik dan saat tab dibuka lagi.
    const pullServer = async (force) => {
      if (!app()?.session) return;
      if (document.hidden) return;
      const ok = await loadServerSignals(force);
      if (!ok) return;
      syncSignalState();
      if (currentView === 'home') renderHome();
      if (currentView === 'signals') { renderSignalList(); renderZones(); }
      if (currentView === 'stats') renderStats();
    };
    setInterval(() => pullServer(false), SERVER_POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pullServer(false); });
    window.addEventListener('member-dashboard-open', () => pullServer(true));
    pullServer(true);

    reconcile(app()?.quote?.mid, app()?.quote?.symbol || currentSymbol());
    renderHome();
    setSignalSeg('signals');

    /* v176: panaskan chart di latar belakang supaya tab Chart langsung terisi.
       Candle tersimpan digambar dulu, jadi tidak perlu menunggu jaringan. */
    const warmChart = () => { try { window.PPKMarket?.prefetch?.(); } catch (err) {} };
    setTimeout(warmChart, 900);
    window.addEventListener('member-dashboard-open', () => setTimeout(warmChart, 400), { once: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
