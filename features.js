(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const app = () => window.memberApp;
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* optional preference */ } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* optional preference */ } },
  };
  let locale = store.get('ppk-locale') === 'en' ? 'en' : 'id';
  let deferredInstall = null;
  let profile = null;
  let members = [];
  let loadingFeatures = false;
  let signalHistoryRows = [], signalHistoryOwner = null, signalHistoryCurrentState = null, signalToastTimer = null, signalAudioContext = null;
  let signalAlertSound = store.get('ppk-signal-alert-sound') === '1';
  const copy = {
    id: {
      profile: 'Profil', guide: 'Panduan', lang: 'ID / EN', compact: 'Ringkas', install: 'Pasang app', logout: 'Keluar', refreshTitle: 'Segarkan data',
      setupTitle: 'Login anggota belum dikonfigurasi.',
      setupBody: 'Owner perlu mengisi URL project dan anon/publishable key Supabase di <code>config.js</code>, lalu mengunggah ulang folder ini ke Netlify. Jangan pernah memakai service-role key di situs publik.',
      setupFooter: 'Situs sengaja dikunci sampai auth anggota siap. API harga eksternal tidak akan dipanggil sebelum anggota login.',
      loginSub: 'Daftar dengan email aktif, ID akun JustMarkets yang masih aktif, dan sandi buatanmu sendiri. Admin menyetujui dulu sebelum kamu bisa masuk. Sudah punya akun? Ketuk Masuk.', loginFooter: 'Sudah punya akun? Ketuk Masuk lalu isi email dan sandimu. Jangan pernah mengirim password broker/MT4-MT5 di sini.',
      emailLabel: 'Email anggota', rememberEmailLabel: 'Ingat email di perangkat ini', brokerIdLabel: 'ID akun JustMarkets (wajib)', brokerIdHint: 'Masukkan nomor akun/login MT4/MT5, bukan password broker. Admin meninjau ID secara manual; tidak ada verifikasi otomatis dari JustMarkets.', passwordLabel: 'Password ProjectPrivateKey', showPassword: 'Lihat', hidePassword: 'Sembunyikan', showPasswordAria: 'Tampilkan password', hidePasswordAria: 'Sembunyikan password', login: 'Masuk ke dashboard', loginBusy: 'Memeriksa…', forgot: 'Lupa password?',
      recoveryLabel: 'Password baru', recoverySave: 'Simpan password baru', recoveryCancel: 'Kembali ke login',
      feedWarningTitle: 'Feed eksternal, bukan feed JustMarkets.',
      feedWarningBody: 'Harga dari feed eksternal (ScoreCM via BiQuote), bisa beda dari JustMarkets. Sinyal = referensi teknikal, bukan jaminan hasil.',
      quoteTagGold: 'GOLD / USD', quoteTagFeed: 'FEED REFERENSI', quoteCaption: 'HARGA MID · DATA EKSTERNAL · BUKAN HARGA EKSEKUSI JM', pipQuote: '1 pip = 0.10', quoteWaiting: 'Menunggu feed…',
      chartHeading: 'CANDLE · FEED EKSTERNAL', chartWaiting: 'Menunggu candle…', closedCandleNote: 'Candle tertutup', chartInteractionHint: 'Seret · pinch zoom', chartZoomOut: 'Perkecil chart', chartZoomIn: 'Perbesar chart', chartReset: 'Live', chartOverlayOn: 'BOS/OB: Nyala', chartOverlayOff: 'BOS/OB: Mati', candleCountdownLabel: 'HITUNG MUNDUR CANDLE (PERKIRAAN)', atrMetricLabel: 'ATR(14) · RENTANG RATA-RATA', chartMetricsNote: 'Hitung mundur dan ATR hanya ditampilkan saat data feed segar; ATR memakai 14 candle tertutup dan bukan prediksi arah/target.', chartOverlayLimitNote: 'OB visual maks. 100 pip/20 candle; S/R swing H1/M30; aturan sinyal tetap.', dailyRangeLabel: 'HIGH / LOW D1 · FEED', chartSROn: 'Auto S/R: Nyala', chartSROff: 'Auto S/R: Mati', chartScannerHeading: 'SCANNER CHART · MULTI-TIMEFRAME', chartScanNow: 'Scan ulang', chartScanNote: 'Ringkasan per timeframe dari candle tertutup — bukan sinyal baru.',
      signalKicker: 'SINYAL OTOMATIS', noAutoOrder: 'TANPA AUTO-ORDER', copySignal: 'Salin rencana',
      entryLabel: 'REFERENSI ENTRY', entryHint: 'harga mid', slLabel: 'STOP LOSS', slHint: '50 pips', targetLabel: 'TARGET AKHIR', targetHint: 'TP5 · 250 pips',
      signalDisclaimer: 'Acuan teknikal. Entry, SL, TP diisi manual di MT5 — tanpa auto-order. Level dikunci per candle M5. Batas SL: GOLD, BTC & US100 maksimal 100 pip (zona lebar > 100 pip dilewati, bukan dipersempit). TP1–TP5 = 1R, 2R, 3R, 4R, 5R. SL minimal 1× ATR M5 (mode Normal) supaya tidak kena noise — setup yang SL-nya lebih tipis dilewati, bukan dipersempit.',
      conditionsHeading: 'KONFLUENSI ATURAN', condD1: 'Bias struktur D1', condH4: 'Bias struktur H4', condH1: 'BOS/CHOCH + OB H1/M30 · minimal satu', condM15: 'Trendline break/retest M15/M5 · minimal satu', condOB: 'Retest zona OB M5', condFeed: 'Kesegaran data',
      legendPass: 'LOLOS', legendWait: 'MENUNGGU', legendFail: 'GAGAL', rulesDetails: 'Penjelasan status tiap aturan', ruleWaiting: 'Menunggu data feed dan candle tertutup.',
      rulesetHeading: 'RULESET YANG DIPAKAI',
      rulesetStructure: '<b>Struktur:</b> swing 2 candle kiri/kanan; bias bullish = higher high + higher low, bearish = lower high + lower low. D1 dan H4 harus searah.',
      rulesetOB: '<b>SMC/OB:</b> BOS/CHOCH = candle close melewati swing terakhir; OB = high–low candle berlawanan terakhir sebelum break. Cukup satu timeframe H1/M30 yang searah; retest zona OB pada candle tertutup M5 tetap wajib.',
      rulesetTrend: '<b>Trendline:</b> dari dua swing terakhir; cukup satu timeframe M15/M5 yang close menembus garis, retest maksimal 5 candle, dan close konfirmasi searah.',
      guideHeading: 'PANDUAN SINGKAT', guideReadSummary: 'Cara membaca dashboard', guideRiskSummary: 'Aturan teknikal dan risiko',
      guideReadSteps: '<li>Badge feed harus LIVE; harga dari BiQuote, bukan JustMarkets.</li><li>WAIT = ada syarat belum cocok — cek panel aturan.</li><li>BUY/SELL = acuan; order diisi manual di MT5.</li>',
      guideRiskSteps: '<li>D1/H4 harus searah; swing butuh 2 candle kiri dan kanan.</li><li>Risiko maksimal 1% per trade, SL wajib.</li><li>Bukan jaminan hasil; periksa spread dan biaya di broker.</li>',
      adminHeading: 'ADMIN · ANGGOTA', adminHint: 'Undang anggota, setujui ID JustMarkets, cabut akses bila perlu. Persetujuan = tinjauan manual admin, bukan verifikasi broker.', inviteEmailLabel: 'Email anggota baru', invite: 'Kirim undangan', reloadMembers: 'Muat ulang anggota', idPending: 'MENUNGGU TINJAUAN', idApproved: 'DISETUJUI ADMIN', idRejected: 'DITOLAK', bindId: 'Setujui & ikat ID', changeBinding: 'Ubah binding ID', rejectId: 'Tolak ID', bindIdPlaceholder: 'ID angka untuk diikat', idStatusLabel: 'Status ID JustMarkets', awaitMemberId: 'Menunggu anggota mengajukan ID akun.',
      dashboardFooter: 'Dihitung di perangkat ini saat halaman terbuka · tanpa auto-order · risiko 1% per trade, SL wajib.',
      profileTitle: 'Profil anggota', profileHint: 'Email akun digunakan untuk masuk. Jangan gunakan password MT5.', profileEmailLabel: 'Email', profileNameLabel: 'Nama tampilan', profilePasswordLabel: 'Password baru (opsional)', profileNamePlaceholder: 'Nama yang ingin ditampilkan', profilePasswordPlaceholder: 'Kosongkan jika tidak ingin mengganti', profileSave: 'Simpan profil', close: 'Tutup',
      alertOn: 'Bunyi: Nyala', alertOff: 'Bunyi: Mati', signalHistoryHeading: 'RIWAYAT SINYAL', signalHistoryStorage: 'Disimpan di perangkat ini', signalHistoryHint: 'Catatan lokal perangkat ini.', historyActive: 'SINYAL AKTIF', historyWait: 'KEMBALI WAIT', historyEmpty: 'Belum ada perubahan sinyal.',
      chartTrendline: 'Garis tren', chartLevel: 'Level harga', chartClear: 'Hapus gambar', chartStatusNormal: 'Gambar tersimpan di perangkat ini', chartStatusTrendline: 'Garis: ketuk dua titik', chartStatusLevel: 'Level: ketuk chart', chartCleared: 'Gambar pada timeframe ini dihapus.',
      adminNotReady: 'Fungsi admin belum dikonfigurasi. Pastikan Edge Function admin-members sudah dideploy.',
    },
    en: {
      profile: 'Profile', guide: 'Guide', lang: 'EN / ID', compact: 'Compact', install: 'Home screen', logout: 'Sign out', refreshTitle: 'Refresh data',
      setupTitle: 'Member login is not configured.',
      setupBody: 'The site owner must add the Supabase Project URL and anon/publishable key in <code>config.js</code>, then upload the folder to Netlify again. Never put a service-role key in a public site.',
      setupFooter: 'The site stays locked until member authentication is configured. External price data is not requested before sign-in.',
      loginSub: 'Register with an active email, your active JustMarkets account ID, and your own password. An admin approves you before you can sign in. Already registered? Tap Sign in.', loginFooter: 'Already registered? Tap Sign in and use your email and password. Never send your broker/MT4-MT5 password here.',
      emailLabel: 'Member email', rememberEmailLabel: 'Remember email on this device', brokerIdLabel: 'JustMarkets account ID (required)', brokerIdHint: 'Enter the MT4/MT5 account/login number, not a broker password. An admin reviews the ID manually; JustMarkets does not verify it automatically.', passwordLabel: 'ProjectPrivateKey password', showPassword: 'Show', hidePassword: 'Hide', showPasswordAria: 'Show password', hidePasswordAria: 'Hide password', login: 'Sign in to dashboard', loginBusy: 'Checking…', forgot: 'Forgot password?',
      recoveryLabel: 'New password', recoverySave: 'Save new password', recoveryCancel: 'Back to sign in',
      feedWarningTitle: 'External feed, not a JustMarkets feed.',
      feedWarningBody: 'Price comes from an external feed (ScoreCM via BiQuote) and may differ from JustMarkets. Signals are technical references, not a guarantee.',
      quoteTagGold: 'GOLD / USD', quoteTagFeed: 'REFERENCE FEED', quoteCaption: 'MID PRICE · EXTERNAL DATA · NOT A JM EXECUTION QUOTE', pipQuote: '1 pip = 0.10', quoteWaiting: 'Waiting for feed…',
      chartHeading: 'CANDLE · EXTERNAL FEED', chartWaiting: 'Waiting for candles…', closedCandleNote: 'Closed candles', chartInteractionHint: 'Drag · pinch zoom', chartZoomOut: 'Zoom out', chartZoomIn: 'Zoom in', chartReset: 'Live', chartOverlayOn: 'BOS/OB: On', chartOverlayOff: 'BOS/OB: Off', candleCountdownLabel: 'CANDLE CLOSE COUNTDOWN (EST.)', atrMetricLabel: 'ATR(14) · AVERAGE RANGE', chartMetricsNote: 'Countdown and ATR are shown only while feed data is fresh; ATR uses 14 closed candles and is not a direction/target forecast.', chartOverlayLimitNote: 'OB visual max 100 pips/20 bars; H1/M30 swing S/R; signal rules unchanged.', dailyRangeLabel: 'D1 HIGH / LOW · FEED', chartSROn: 'Auto S/R: On', chartSROff: 'Auto S/R: Off', chartScannerHeading: 'MULTI-TIMEFRAME CHART SCAN', chartScanNow: 'Rescan', chartScanNote: 'Per-timeframe summary from closed candles — not a new signal.',
      signalKicker: 'AUTOMATIC SIGNAL', noAutoOrder: 'NO AUTO-ORDER', copySignal: 'Copy plan',
      entryLabel: 'ENTRY REF.', entryHint: 'mid price', slLabel: 'STOP LOSS', slHint: '50 pips', targetLabel: 'FINAL TARGET', targetHint: 'TP5 · 250 pips',
      signalDisclaimer: 'Technical reference. Entry, SL and TP are placed manually in MT5 — no auto-orders. Levels are locked per M5 candle. SL cap: GOLD, BTC & US100 up to 100 pips (zones wider than 100 pips are skipped, not squeezed). TP1–TP5 = 1R, 2R, 3R, 4R, 5R. Minimum SL is 1× M5 ATR (Normal mode) so it does not sit inside the noise — setups with a thinner SL are skipped, never squeezed.',
      conditionsHeading: 'RULE CONFLUENCE', condD1: 'D1 structure bias', condH4: 'H4 structure bias', condH1: 'H1/M30 BOS/CHOCH + OB · at least one', condM15: 'M15/M5 trendline break/retest · at least one', condOB: 'M5 order-block retest', condFeed: 'Feed freshness',
      legendPass: 'PASS', legendWait: 'WAIT', legendFail: 'FAIL', rulesDetails: 'Why each rule has this status', ruleWaiting: 'Waiting for feed and closed candles.',
      rulesetHeading: 'ACTIVE RULE SET',
      rulesetStructure: '<b>Structure:</b> swings use two candles on each side; bullish = higher high + higher low, bearish = lower high + lower low. D1 and H4 must agree.',
      rulesetOB: '<b>SMC/OB:</b> BOS/CHOCH = a candle closes beyond the latest swing; OB = the last opposing candle range before the break. One aligned H1/M30 timeframe is enough; an M5 closed candle must still retest the OB zone.',
      rulesetTrend: '<b>Trendline:</b> use the last two swings; one of M15/M5 must close through the line, retest within five candles, and close in the same direction.',
      guideHeading: 'QUICK GUIDE', guideReadSummary: 'How to read the dashboard', guideRiskSummary: 'Technical rules and risk',
      guideReadSteps: '<li>The feed badge must be LIVE; price is from BiQuote, not JustMarkets.</li><li>WAIT means a rule is unmet — check the rules panel.</li><li>BUY/SELL is a reference; place orders manually in MT5.</li>',
      guideRiskSteps: '<li>D1/H4 must agree; swings need 2 candles on each side.</li><li>Max 1% risk per trade, stop loss mandatory.</li><li>No guarantee of results; check spread and fees at your broker.</li>',
      adminHeading: 'ADMIN · MEMBERS', adminHint: 'Invite members, approve JustMarkets IDs, revoke access when needed. Approval is a manual admin review, not broker verification.', inviteEmailLabel: 'New member email', invite: 'Send invitation', reloadMembers: 'Reload members', idPending: 'AWAITING REVIEW', idApproved: 'ADMIN APPROVED', idRejected: 'REJECTED', bindId: 'Approve & bind ID', changeBinding: 'Change ID binding', rejectId: 'Reject ID', bindIdPlaceholder: 'Numeric ID to bind', idStatusLabel: 'JustMarkets ID status', awaitMemberId: 'Waiting for the member to submit an account ID.' ,
      dashboardFooter: 'Computed on this device while the page is open · no auto-orders · 1% risk per trade, stop loss mandatory.',
      profileTitle: 'Member profile', profileHint: 'Your account email is used to sign in. Never use your MT5 password here.', profileEmailLabel: 'Email', profileNameLabel: 'Display name', profilePasswordLabel: 'New password (optional)', profileNamePlaceholder: 'Name to display', profilePasswordPlaceholder: 'Leave blank to keep the current password', profileSave: 'Save profile', close: 'Close',
      alertOn: 'Sound: On', alertOff: 'Sound: Off', signalHistoryHeading: 'SIGNAL HISTORY', signalHistoryStorage: 'Stored on this device', signalHistoryHint: 'Local to this device.', historyActive: 'SIGNAL ACTIVE', historyWait: 'BACK TO WAIT', historyEmpty: 'No signal changes recorded yet.',
      chartTrendline: 'Trendline', chartLevel: 'Price level', chartClear: 'Clear drawings', chartStatusNormal: 'Drawings saved on this device', chartStatusTrendline: 'Line: tap two points', chartStatusLevel: 'Level: tap chart', chartCleared: 'Drawings on this timeframe were cleared.',
      adminNotReady: 'Admin function is not configured. Make sure the admin-members Edge Function has been deployed.',
    },
  };
  const msg = (id, text, isError = false) => {
    const el = $(id);
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('error', isError);
  };
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtDate = value => {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale === 'id' ? 'id-ID' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  };
  const displayValue = value => value === null || value === undefined || value === '' ? '—' : Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function setText(id, value) { const el = $(id); if (el) el.textContent = value; }
  function setHTML(id, value) { const el = $(id); if (el) el.innerHTML = value; }
  const REMEMBERED_EMAIL_KEY = 'ppk-member-email-v1';
  function restoreRememberedEmail() {
    const email = store.get(REMEMBERED_EMAIL_KEY);
    if (!email) return;
    if ($('emailInput')) $('emailInput').value = email;
    if ($('rememberEmailInput')) $('rememberEmailInput').checked = true;
  }
  function persistRememberedEmail() {
    const email = String($('emailInput')?.value || '').trim();
    if ($('rememberEmailInput')?.checked && email) store.set(REMEMBERED_EMAIL_KEY, email);
    else store.remove(REMEMBERED_EMAIL_KEY);
  }
  function updatePasswordToggle() {
    const input = $('passwordInput'), button = $('togglePasswordBtn');
    if (!input || !button) return;
    const visible = input.type === 'text';
    button.textContent = visible ? copy[locale].hidePassword : copy[locale].showPassword;
    button.setAttribute('aria-label', visible ? copy[locale].hidePasswordAria : copy[locale].showPasswordAria);
    button.setAttribute('aria-pressed', String(visible));
  }
  function togglePasswordVisibility() {
    const input = $('passwordInput'); if (!input) return;
    input.type = input.type === 'password' ? 'text' : 'password';
    updatePasswordToggle();
  }
  // Ganti bahasa aplikasi sekaligus panel Tanya AI (dipakai tombol ID/EN di mana pun).
  function setLocale(next) {
    locale = next === 'en' ? 'en' : 'id';
    applyLocale();
    syncAiLanguage();
  }
  function syncAiLanguage() {
    document.querySelectorAll('#aiLangSwitch [data-ai-lang]').forEach(b => b.classList.toggle('active', b.dataset.aiLang === locale));
    const input = $('aiInput');
    if (input) input.placeholder = locale === 'id' ? 'Tulis pertanyaan…' : 'Type your question…';
    aiRenderChips();
  }
  function applyLocale() {
    const d = copy[locale];
    const map = {
      profileBtn: d.profile, guideBtn: d.guide, langBtn: d.lang, compactBtn: d.compact, installBtn: d.install, logoutBtn: d.logout,
      aiOpenBtn: locale === 'id' ? 'Tanya AI' : 'Ask AI', aiTitle: locale === 'id' ? 'Tanya AI' : 'Ask AI',
      aiIntro: locale === 'id' ? 'Tanya soal sinyal, zona, BOS, risiko, atau istilah trading. AI menjelaskan — bukan meramal arah harga dan bukan saran investasi.' : 'Ask about signals, zones, BOS, risk, or trading terms. The AI explains — it does not predict direction and is not investment advice.',
      aiSendBtn: locale === 'id' ? 'Kirim' : 'Send',
      aiNote: locale === 'id' ? 'AI bisa salah. Selalu cek harga di MT5 dan pakai SL. Batas 2 SL per hari tetap berlaku.' : 'The AI can be wrong. Always check the price in MT5 and use a stop loss. The 2-SL daily limit still applies.',
      setupTitle: d.setupTitle, setupFooter: d.setupFooter, loginGateSub: d.loginSub, loginFooter: d.loginFooter, emailLabel: d.emailLabel, rememberEmailLabel: d.rememberEmailLabel, brokerIdLabel: d.brokerIdLabel, brokerIdHint: d.brokerIdHint, passwordLabel: d.passwordLabel,
      loginButton: d.login, forgotPasswordBtn: d.forgot, newPasswordLabel: d.recoveryLabel, saveNewPasswordBtn: d.recoverySave, cancelRecoveryBtn: d.recoveryCancel,
      feedWarningTitle: d.feedWarningTitle, feedWarningBody: d.feedWarningBody, quoteTagGold: d.quoteTagGold, quoteTagFeed: d.quoteTagFeed, quoteCaption: d.quoteCaption, pipQuote: d.pipQuote,
      chartHeading: d.chartHeading, closedCandleNote: d.closedCandleNote, chartInteractionHint: d.chartInteractionHint, chartZoomOutBtn: '−', chartZoomInBtn: '+', chartResetBtn: d.chartReset, candleCountdownLabel: d.candleCountdownLabel, atrMetricLabel: d.atrMetricLabel, chartMetricsNote: d.chartMetricsNote, chartOverlayLimitNote: d.chartOverlayLimitNote, dailyRangeLabel: d.dailyRangeLabel, chartScannerHeading: d.chartScannerHeading, chartScanNowBtn: d.chartScanNow, chartScanNote: d.chartScanNote, signalKicker: d.signalKicker, noAutoOrder: d.noAutoOrder, copySignalBtn: d.copySignal,
      entryLabel: d.entryLabel, entryHint: d.entryHint, slLabel: d.slLabel, slHint: d.slHint, targetLabel: d.targetLabel, targetHint: d.targetHint,
      signalDisclaimer: d.signalDisclaimer, conditionsHeading: d.conditionsHeading, condLabelD1: d.condD1, condLabelH4: d.condH4, condLabelH1: d.condH1, condLabelM15: d.condM15, condLabelOB: d.condOB, condLabelFeed: d.condFeed,
      ruleLegendPass: d.legendPass, ruleLegendWait: d.legendWait, ruleLegendFail: d.legendFail, rulesDetailsSummary: d.rulesDetails, rulesetHeading: d.rulesetHeading,
      guideHeading: d.guideHeading, guideReadSummary: d.guideReadSummary, guideRiskSummary: d.guideRiskSummary,
      adminHeading: d.adminHeading, adminHint: d.adminHint, inviteEmailLabel: d.inviteEmailLabel, inviteBtn: d.invite, reloadMembersBtn: d.reloadMembers,
      dashboardFooter: d.dashboardFooter, profileTitle: d.profileTitle, profileHint: d.profileHint, profileEmailLabel: d.profileEmailLabel, profileNameLabel: d.profileNameLabel, profilePasswordLabel: d.profilePasswordLabel,
      profileSaveBtn: d.profileSave, profileCancelBtn: d.close,
      signalAlertsBtn: signalAlertSound ? d.alertOn : d.alertOff, signalHistoryHeading: d.signalHistoryHeading, signalHistoryStorage: d.signalHistoryStorage, signalHistoryHint: d.signalHistoryHint,
      chartRuleOverlayBtn: app()?.chartOverlaysEnabled === false ? d.chartOverlayOff : d.chartOverlayOn,
      chartSRBtn: app()?.chartSupportResistanceEnabled === false ? d.chartSROff : d.chartSROn,
      chartTrendlineBtn: d.chartTrendline, chartLevelBtn: d.chartLevel, chartClearDrawingsBtn: d.chartClear, chartDrawStatus: d.chartStatusNormal,
    };
    Object.entries(map).forEach(([id, value]) => setText(id, value));
    if (typeof window.ppkRefreshGate === 'function') window.ppkRefreshGate();
    setHTML('setupBody', d.setupBody);
    setHTML('rulesetStructure', d.rulesetStructure); setHTML('rulesetOB', d.rulesetOB); setHTML('rulesetTrend', d.rulesetTrend);
    setHTML('guideReadSteps', d.guideReadSteps); setHTML('guideRiskSteps', d.guideRiskSteps);
    setText('quoteTime', app()?.quote ? $('quoteTime').textContent : d.quoteWaiting);
    setText('chartMeta', app()?.quote ? $('chartMeta').textContent : d.chartWaiting);
    if ($('profileCloseBtn')) $('profileCloseBtn').setAttribute('aria-label', d.close);
    if ($('refreshBtn')) $('refreshBtn').title = d.refreshTitle;
    if ($('chartZoomOutBtn')) { $('chartZoomOutBtn').title = d.chartZoomOut; $('chartZoomOutBtn').setAttribute('aria-label', d.chartZoomOut); }
    if ($('chartZoomInBtn')) { $('chartZoomInBtn').title = d.chartZoomIn; $('chartZoomInBtn').setAttribute('aria-label', d.chartZoomIn); }
    if ($('chartResetBtn')) $('chartResetBtn').title = d.chartReset;
    if ($('installBtn')) $('installBtn').setAttribute('aria-label', d.install);
    if ($('chart')) $('chart').setAttribute('aria-label', locale === 'id' ? 'Chart XAUUSD dari feed eksternal' : 'XAUUSD chart from the external feed');
    if ($('tfRow')) $('tfRow').setAttribute('aria-label', locale === 'id' ? 'Timeframe chart' : 'Chart timeframes');
    if ($('profileName')) $('profileName').placeholder = d.profileNamePlaceholder;
    if ($('profileNewPassword')) $('profileNewPassword').placeholder = d.profilePasswordPlaceholder;
    if ($('inviteEmail')) $('inviteEmail').placeholder = locale === 'id' ? 'anggota@email.com' : 'member@email.com';
    if ($('brokerIdInput')) $('brokerIdInput').placeholder = locale === 'id' ? 'contoh 12345678' : 'e.g. 12345678';
    const recoveryLabel = $('newPasswordInput'); if (recoveryLabel) recoveryLabel.placeholder = locale === 'id' ? 'Minimal 8 karakter' : 'At least 8 characters';
    if ($('setupBody')) $('setupBody').lang = locale;
    document.documentElement.lang = locale;
    store.set('ppk-locale', locale);
    if ($('textBtn')) {
      $('textBtn').title = locale === 'id' ? (document.body.classList.contains('text-large') ? 'Gunakan ukuran teks normal' : 'Perbesar teks') : (document.body.classList.contains('text-large') ? 'Use normal text size' : 'Increase text size');
      $('textBtn').setAttribute('aria-label', $('textBtn').title);
    }
    if ($('compactBtn')) $('compactBtn').setAttribute('aria-pressed', String(document.body.classList.contains('compact-mode')));
    updatePasswordToggle();
    renderSignalHistory(); updateSignalAlertButton(); renderMembers();
    window.dispatchEvent(new Event('member-locale-change'));
  }
  function updateProfileBadge() {
    const btn = $('profileBtn');
    if (btn) btn.title = profile?.display_name ? `${profile.display_name} · ${profile.role || 'member'}` : '';
    const isAdmin = !!profile && profile.role === 'admin' && profile.active !== false;
    const admin = $('adminCard');
    if (admin) admin.classList.toggle('hidden', !isAdmin);
    // Chip peran: bedakan tampilan admin dan member.
    const chip = $('roleBadge');
    if (chip) {
      if (!profile) { chip.classList.add('hidden'); chip.textContent = ''; }
      else {
        chip.classList.remove('hidden');
        chip.textContent = isAdmin ? 'ADMIN' : 'MEMBER';
        chip.classList.toggle('admin', isAdmin);
        chip.classList.toggle('member', !isAdmin);
        chip.title = isAdmin
          ? (locale === 'en' ? 'Admin: can approve members' : 'Admin: bisa menyetujui member')
          : (locale === 'en' ? 'Member account' : 'Akun member');
      }
    }
    const box = $('profileRoleBox');
    if (box) {
      if (!profile) { box.innerHTML = ''; box.className = 'profile-role'; }
      else {
        const idTxt = profile.justmarkets_id ? `${profile.justmarkets_id} · ${profile.justmarkets_id_status || 'pending'}` : (locale === 'en' ? 'not submitted' : 'belum diajukan');
        box.className = 'profile-role' + (isAdmin ? ' admin' : '');
        box.innerHTML = isAdmin
          ? `<b>ADMIN</b> · ${locale === 'en' ? 'you can invite members and approve JustMarkets IDs. Only admins can approve.' : 'bisa mengundang member dan menyetujui ID JustMarkets. Hanya admin yang bisa menyetujui.'}`
          : `<b>MEMBER</b> · ${locale === 'en' ? 'ID JustMarkets' : 'ID JustMarkets'}: ${idTxt}. ${locale === 'en' ? 'Approval is done by the admin only.' : 'Persetujuan hanya bisa dilakukan admin.'}`;
      }
    }
  }
  function siteLink() {
    const url = location.origin + location.pathname.replace(/index\.html?$/i, '');
    return url.replace(/\/$/, '') + '/';
  }

  function shareText() {
    const link = siteLink();
    return locale === 'en'
      ? `ProjectPrivateKey invite (XAUUSD signals)\n\n1. Open: ${link}\n2. Sign in with this email + your JustMarkets account ID (4–20 digits) + the password you created from the invitation email.\n3. The screen will say "waiting for approval". I approve manually, then tap "Check status again".\nDo not use your MT4/MT5 password here.`
      : `Undangan ProjectPrivateKey (sinyal XAUUSD)\n\n1. Buka: ${link}\n2. Masuk dengan email ini + ID akun JustMarkets (4–20 angka) + password yang kamu buat dari email undangan.\n3. Layar akan menampilkan "menunggu persetujuan". Saya setujui manual, lalu ketuk "Cek ulang status".\nJangan pakai password MT4/MT5 di aplikasi ini.`;
  }

  function initShare() {
    const urlEl = $('shareUrl');
    if (urlEl) urlEl.textContent = siteLink();
    const msg = (text, bad) => msg2(text, bad);
    const msg2 = (text, bad) => { const el = $('shareMsg'); if (el) { el.textContent = text; el.className = 'tool-msg' + (bad ? ' error' : ''); } };
    $('copyShareBtn')?.addEventListener('click', async () => {
      const link = siteLink();
      try {
        if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(link);
        else {
          const ta = document.createElement('textarea');
          ta.value = link; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        }
        msg2(locale === 'en' ? 'Link copied. Paste it into the member chat.' : 'Link tersalin. Tinggal tempel di chat member.');
      } catch (err) { msg2(locale === 'en' ? 'Could not copy. Copy it manually from the box above.' : 'Gagal menyalin. Salin manual dari kotak di atas.', true); }
    });
    $('waShareBtn')?.addEventListener('click', () => {
      const text = encodeURIComponent(shareText());
      window.open(`https://wa.me/?text=${text}`, '_blank');
    });
  }

  function openProfile() {
    const current = app()?.session?.user;
    if (!current) return;
    $('profileEmail').value = current.email || '';
    $('profileName').value = profile?.display_name || current.user_metadata?.display_name || '';
    $('profileNewPassword').value = '';
    msg('profileMsg', '');
    $('profileModal').classList.remove('hidden');
    $('profileName').focus();
  }
  function closeProfile() { $('profileModal').classList.add('hidden'); }
  async function loadProfile() {
    const api = app();
    if (!api?.client || !api.session?.user) return;
    let { data, error } = await api.client.from('member_profiles').select('user_id,display_name,role,active,plan,justmarkets_id,justmarkets_id_status,justmarkets_id_submitted_at,justmarkets_id_approved_at,created_at').eq('user_id', api.session.user.id).maybeSingle();
    // Kalau migrasi paket belum dijalankan, jangan bikin dashboard member rusak:
    // baca ulang tanpa kolom plan dan anggap paket gratis (scanner tetap terkunci).
    if (error && (error.code === '42703' || error.code === 'PGRST204')) {
      console.warn('Kolom member_profiles.plan belum ada. Jalankan supabase/scanner-plan.sql; scanner tetap terkunci.');
      ({ data, error } = await api.client.from('member_profiles').select('user_id,display_name,role,active,justmarkets_id,justmarkets_id_status,justmarkets_id_submitted_at,justmarkets_id_approved_at,created_at').eq('user_id', api.session.user.id).maybeSingle());
      if (data) data.plan = 'free';
    }
    if (error) {
      profile = null; updateProfileBadge();
      console.warn('Member profile unavailable; run the provided Supabase schema.', error.message);
      if (api.recheckAccess) { await api.recheckAccess(); return; }
      await api.lockForAccess?.(locale === 'id' ? 'Profil anggota atau status persetujuan ID tidak tersedia. Akses dikunci; minta admin memasang schema Supabase terbaru.' : 'Member profile or ID approval status is unavailable. Access is locked; ask an admin to apply the updated Supabase schema.');
      return;
    }
    if (!data || data.active === false || data.justmarkets_id_status !== 'approved' || !data.justmarkets_id || (api.profile?.justmarkets_id && data.justmarkets_id !== api.profile.justmarkets_id)) {
      profile = null; updateProfileBadge();
      // Belum disetujui / belum punya ID / dinonaktifkan: serahkan ke gerbang akses supaya
      // layar yang tepat muncul (wajib ID, menunggu, ditolak, atau akses dicabut).
      if (api.recheckAccess) { await api.recheckAccess(); return; }
      await api.lockForAccess?.(locale === 'id' ? 'Status ID JustMarkets tidak lagi disetujui. Dashboard dan feed dikunci sampai admin menyetujui binding.' : 'The JustMarkets ID is no longer approved. The dashboard and feed are locked until an admin approves the binding.');
      return;
    }
    profile = data;
    api.setProfile?.(profile); updateProfileBadge();
    // Paket bisa berubah (VVIP aktif/dicabut): segera perbarui gerbang tab Scanner.
    try { window.PPKScanner?.gate?.(); } catch (e) { }
  }
  async function saveProfile() {
    const api = app(), user = api?.session?.user;
    if (!api?.client || !user) return;
    const display_name = $('profileName').value.trim();
    if (display_name.length > 80) return msg('profileMsg', locale === 'id' ? 'Nama maksimal 80 karakter.' : 'Name must be 80 characters or fewer.', true);
    const nextPassword = $('profileNewPassword').value;
    if (nextPassword && nextPassword.length < 8) return msg('profileMsg', locale === 'id' ? 'Password minimal 8 karakter.' : 'Password must be at least 8 characters.', true);
    msg('profileMsg', locale === 'id' ? 'Menyimpan…' : 'Saving…');
    try {
      const { data: updatedProfile, error } = await api.client.from('member_profiles').update({ display_name }).eq('user_id', user.id).select('user_id').maybeSingle();
      if (error || !updatedProfile) return msg('profileMsg', `${locale === 'id' ? 'Profil belum tersimpan' : 'Profile was not saved'}${error ? `: ${error.message}` : ''}. ${locale === 'id' ? 'Pastikan schema Supabase sudah dipasang.' : 'Check that the Supabase schema is installed.'}`, true);
      if (nextPassword) {
        const { error: passwordError } = await api.client.auth.updateUser({ password: nextPassword });
        if (passwordError) return msg('profileMsg', `${locale === 'id' ? 'Profil tersimpan, tetapi password gagal diubah' : 'Profile saved, but the password could not be changed'}: ${passwordError.message}`, true);
      }
      profile = { ...profile, display_name }; api.setProfile?.(profile); updateProfileBadge();
      $('profileNewPassword').value = '';
      msg('profileMsg', locale === 'id' ? 'Profil berhasil disimpan.' : 'Profile saved.');
    } catch (error) { msg('profileMsg', `${locale === 'id' ? 'Gagal menyimpan profil' : 'Could not save profile'}: ${error.message || error}`, true); }
  }
  function signalHistoryKey(userId = app()?.session?.user?.id) { return userId ? `ppk-signal-history-v1:${userId}` : null; }
  function loadSignalHistory() {
    const userId = app()?.session?.user?.id, key = signalHistoryKey(userId);
    signalHistoryOwner = userId || null; signalHistoryRows = []; signalHistoryCurrentState = null;
    if (key) {
      try {
        const saved = JSON.parse(store.get(key) || '{}');
        signalHistoryRows = Array.isArray(saved.events) ? saved.events.filter(row => row && ['BUY','SELL','WAIT'].includes(row.status)).slice(0, 50) : [];
        signalHistoryCurrentState = ['BUY','SELL','WAIT'].includes(saved.currentState) ? saved.currentState : null;
      } catch { signalHistoryRows = []; signalHistoryCurrentState = null; }
    }
    renderSignalHistory();
  }
  function saveSignalHistory() {
    const key = signalHistoryKey(signalHistoryOwner);
    if (key) store.set(key, JSON.stringify({ currentState: signalHistoryCurrentState, events: signalHistoryRows.slice(0, 50) }));
  }
  function renderSignalHistory() {
    const root = $('signalHistoryList');
    if (!root) return;
    if (!signalHistoryRows.length) { root.innerHTML = `<span class="tool-copy">${escapeHTML(copy[locale].historyEmpty)}</span>`; return; }
    root.innerHTML = signalHistoryRows.slice(0, 15).map(row => {
      const ended = row.status === 'WAIT';
      const badge = ended ? `${copy[locale].historyWait}${row.previous ? ` · ${row.previous}` : ''}` : `${copy[locale].historyActive} · ${row.status}`;
      const extra = row.entry !== null && row.entry !== undefined && Number.isFinite(Number(row.entry)) ? ` · Entry ref ${displayValue(row.entry)}` : '';
      return `<article class="signal-history-item"><span class="signal-history-badge ${ended ? 'wait' : row.status.toLowerCase()}">${escapeHTML(badge)}</span><div><small>${escapeHTML(fmtDate(row.at))}</small><p>${escapeHTML(row.reason || '')}${escapeHTML(extra)}</p></div></article>`;
    }).join('');
  }
  function updateSignalAlertButton() {
    const btn = $('signalAlertsBtn'); if (!btn) return;
    btn.textContent = signalAlertSound ? copy[locale].alertOn : copy[locale].alertOff;
    btn.setAttribute('aria-pressed', String(signalAlertSound));
  }
  function playSignalTone(status) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      signalAudioContext = signalAudioContext || new AudioCtx();
      if (signalAudioContext.state === 'suspended') signalAudioContext.resume().catch(() => {});
      const now = signalAudioContext.currentTime, oscillator = signalAudioContext.createOscillator(), gain = signalAudioContext.createGain();
      oscillator.type = 'sine'; oscillator.frequency.value = status === 'BUY' ? 880 : 660;
      gain.gain.setValueAtTime(0.0001, now); gain.gain.exponentialRampToValueAtTime(0.12, now + 0.025); gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      oscillator.connect(gain); gain.connect(signalAudioContext.destination); oscillator.start(now); oscillator.stop(now + 0.3);
    } catch { /* sound is optional; the visual alert still appears */ }
  }
  // Notifikasi sistem (kalau diizinkan): muncul walau aplikasi sedang di latar belakang,
  // selama halaman masih hidup. Tidak menggantikan push notification.
  function systemNotify(row, isActive) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const title = isActive ? `SINYAL ${row.status} · XAUUSD` : `Sinyal selesai · ${row.status}`;
      const body = String(row.reason || '').slice(0, 160);
      new Notification(title, { body, tag: 'ppk-signal', icon: 'icon-192.png', badge: 'icon-192.png' });
    } catch (err) { /* notifikasi opsional */ }
  }
  function showSignalToast(row, isActive) {
    const toast = $('signalToast'); if (!toast) return;
    const detail = isActive
      ? `${copy[locale].historyActive}: ${row.status}${row.entry !== null && row.entry !== undefined && Number.isFinite(Number(row.entry)) ? ` · ${displayValue(row.entry)}` : ''}`
      : `${copy[locale].historyWait}${row.previous ? ` · ${row.previous}` : ''}`;
    toast.className = `signal-toast ${isActive ? row.status.toLowerCase() : 'wait'}`; toast.textContent = detail;
    toast.classList.remove('hidden');
    if (signalToastTimer) clearTimeout(signalToastTimer);
    signalToastTimer = setTimeout(() => toast.classList.add('hidden'), 6500);
    if (isActive && signalAlertSound) playSignalTone(row.status);
  }
  function notifAllowed() {
    try { return localStorage.getItem('ppk.signalnotif.v1') === '1'; } catch (err) { return false; }
  }
  function handleSignalTransition(event) {
    const userId = app()?.session?.user?.id, detail = event?.detail || {};
    if (!userId || !['BUY','SELL','WAIT'].includes(detail.status)) return;
    if (signalHistoryOwner !== userId) loadSignalHistory();
    const previous = signalHistoryCurrentState, status = detail.status;
    if (previous === status) return;
    const isActive = status === 'BUY' || status === 'SELL';
    const hasEnded = status === 'WAIT' && (previous === 'BUY' || previous === 'SELL');
    if (isActive || hasEnded) {
      const levels = detail.levels || {};
      const row = { status, previous, at: detail.at || new Date().toISOString(), reason: String(detail.reason || '').slice(0, 240), entry: Number.isFinite(Number(levels.entry)) ? Number(levels.entry) : null, sl: Number.isFinite(Number(levels.sl)) ? Number(levels.sl) : null };
      signalHistoryRows.unshift(row); signalHistoryRows = signalHistoryRows.slice(0, 50);
      // v184 — HORMATI SAKELAR "Notif sinyal": dulu jalur ini selalu memunculkan toast
      // dan notifikasi browser, jadi anggota yang memilih "Mati" tetap dibanjiri notifikasi
      // setiap kali sinyal sungguhan terbit. Sekarang sakelar yang sama dipakai di sini.
      if (notifAllowed()) { showSignalToast(row, isActive); systemNotify(row, isActive); }
    }
    signalHistoryCurrentState = status; saveSignalHistory(); renderSignalHistory();
  }
  function syncSignalHistoryWithDashboard() {
    loadSignalHistory();
    const api = app(), status = api?.activeSignal || 'WAIT';
    handleSignalTransition({ detail: { status, reason: $('signalReason')?.textContent || '', at: new Date().toISOString(), levels: api?.signalLevels } });
  }
  function toggleSignalAlerts() {
    signalAlertSound = !signalAlertSound; store.set('ppk-signal-alert-sound', signalAlertSound ? '1' : '0'); updateSignalAlertButton();
    if (signalAlertSound && 'Notification' in window && Notification.permission === 'default') {
      try { Notification.requestPermission().catch(() => {}); } catch (err) { /* diabaikan */ }
    }
    if (signalAlertSound) {
      try { const AudioCtx = window.AudioContext || window.webkitAudioContext; if (AudioCtx) { signalAudioContext = signalAudioContext || new AudioCtx(); signalAudioContext.resume().catch(() => {}); } } catch { /* optional */ }
    }
  }
  async function copySignal() {
    const api = app(), levels = api?.signalLevels;
    if (!levels || !api?.activeSignal) { msg('copySignalStatus', locale === 'id' ? 'Belum ada sinyal BUY/SELL terkonfirmasi untuk disalin.' : 'No confirmed BUY/SELL signal is available to copy.', true); return; }
    const q = api.quote;
    const localTime = q?.timestamp ? new Date(q.timestamp).toLocaleString(locale === 'id' ? 'id-ID' : 'en-GB', { timeZone: 'Asia/Jakarta' }) + ' WIB' : 'time unavailable';
    const disclaimer = locale === 'id' ? 'Tinjau manual. Bukan harga JustMarkets atau saran finansial. Tidak ada order yang dikirim.' : 'Manual review only. Not a JustMarkets quote or financial advice. No order was sent.';
    const text = [
      `ProjectPrivateKey · ${api.symbol || 'XAUUSD'} signal reference`,
      `${levels.dir} · ${api.selectedTf} chart · ${localTime}`,
      `Entry ref: ${displayValue(levels.entry)}`, `SL: ${displayValue(levels.sl)}`,
      ...levels.tps.map((p, i) => `TP${i + 1}: ${displayValue(p)}`),
      'Feed: ScoreCM via BiQuote', disclaimer,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      msg('copySignalStatus', locale === 'id' ? 'Ringkasan sinyal disalin. Tinjau harga broker sebelum entry manual.' : 'Signal summary copied. Verify your broker quote before manual entry.');
    } catch { window.prompt(locale === 'id' ? 'Salin ringkasan sinyal:' : 'Copy signal summary:', text); }
  }
  function inviteFunctionUrl() {
    const cfg = window.APP_CONFIG || {};
    if (cfg.adminFunctionUrl) return cfg.adminFunctionUrl;
    const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
    return base ? `${base}/functions/v1/admin-members` : '';
  }
  // v112: paket langganan punya fungsi sendiri (admin-plan) supaya set-plan tetap
  // jalan walau fungsi admin-members yang terpasang adalah versi lama.
  function planFunctionUrl() {
    const cfg = window.APP_CONFIG || {};
    if (cfg.planFunctionUrl) return cfg.planFunctionUrl;
    const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
    return base ? `${base}/functions/v1/admin-plan` : '';
  }
  const usesPlanFunction = (payload) => !!payload && (payload.action === 'set-plan' || payload.action === 'list-plans');
  async function adminRequest(payload) {
    const api = app(), url = usesPlanFunction(payload) ? planFunctionUrl() : inviteFunctionUrl();
    if (!url) throw new Error(locale === 'id' ? 'Supabase belum dikonfigurasi di config.js.' : 'Supabase is not configured in config.js.');
    const { data: authData, error: authError } = await api.client.auth.getSession();
    if (authError || !authData?.session?.access_token) throw new Error(locale === 'id' ? 'Sesi login tidak ditemukan.' : 'No signed-in session was found.');
    const cfg = window.APP_CONFIG || {};
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authData.session.access_token}`, 'apikey': cfg.supabaseAnonKey || '' },
      body: JSON.stringify({ ...payload, redirectTo: location.origin + location.pathname }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(result.error || `Request failed (${response.status})`);
      err.status = response.status;
      throw err;
    }
    return result;
  }
  async function inviteMember(ev) {
    ev.preventDefault();
    const email = $('inviteEmail').value.trim();
    if (!email) return;
    try {
      msg('adminMsg', locale === 'id' ? 'Mengirim undangan…' : 'Sending invitation…');
      await adminRequest({ action: 'invite', email });
      $('inviteForm').reset();
      msg('adminMsg', locale === 'id' ? 'Undangan terkirim melalui email.' : 'Invitation email sent.');
      await loadMembers();
    } catch (error) { msg('adminMsg', error.message || (locale === 'id' ? 'Gagal mengirim undangan.' : 'Could not send invitation.'), true); }
  }
  async function loadMembers() {
    if (!profile || profile.role !== 'admin' || profile.active === false) return;
    const root = $('memberList'); root.textContent = locale === 'id' ? 'Memuat daftar anggota…' : 'Loading members…';
    try {
      const result = await adminRequest({ action: 'list' });
      members = result.members || [];
      // v112: paket diambil dari fungsi admin-plan lalu digabung, karena versi
      // admin-members yang terpasang bisa jadi belum mengirim kolom plan.
      try {
        const plans = await adminRequest({ action: 'list-plans' });
        const byUser = new Map((plans.plans || []).map(row => [row.user_id, row.plan]));
        members.forEach(member => { member.plan = byUser.get(member.user_id) || member.plan || 'free'; });
      } catch (error) {
        console.warn('Daftar paket dari admin-plan tidak tersedia:', error && error.message);
        members.forEach(member => { if (!member.plan) member.plan = 'free'; });
      }
      renderMembers();
    } catch (error) { root.textContent = error.message || copy[locale].adminNotReady; }
  }
  let showRevoked = false;

  function renderMembers() {
    const root = $('memberList');
    if (!root) return;
    const revokedCount = members.filter(member => member.active === false).length;
    const toggle = $('toggleRevokedBtn');
    if (toggle) {
      toggle.textContent = showRevoked
        ? (locale === 'id' ? 'Sembunyikan akun dicabut' : 'Hide revoked accounts')
        : (locale === 'id' ? `Tampilkan akun dicabut (${revokedCount})` : `Show revoked accounts (${revokedCount})`);
      toggle.classList.toggle('hidden', revokedCount === 0 && !showRevoked);
    }
    if (!members.length) { root.innerHTML = `<span class="tool-copy">${locale === 'id' ? 'Belum ada profil anggota. Jalankan schema SQL dan muat ulang.' : 'No member profiles found. Apply the SQL schema and reload.'}</span>`; return; }
    const d = copy[locale];
    // Antrean pendaftaran mandiri: belum aktif + ID masih menunggu persetujuan.
    const isPendingReg = member => member.active === false && (member.justmarkets_id_status === 'pending' || !member.justmarkets_id_status);
    const pendingRegs = members.filter(isPendingReg);
    // v65: penanda jumlah pendaftaran pada tab Analyzer supaya admin tidak melewatkan antrean.
    const navAnalyzer = document.querySelector('#tabBar [data-view="analyzer"]');
    if (navAnalyzer) {
      if (pendingRegs.length) { navAnalyzer.setAttribute('data-badge', String(pendingRegs.length)); navAnalyzer.classList.add('has-badge'); }
      else { navAnalyzer.removeAttribute('data-badge'); navAnalyzer.classList.remove('has-badge'); }
    }
    const queue = $('pendingQueue');
    if (queue) {
      queue.classList.remove('hidden');
      if (!pendingRegs.length) {
        queue.innerHTML = `<div class="pending-queue-title">${locale === 'id' ? 'PENDAFTARAN MENUNGGU PERSETUJUAN (0)' : 'REGISTRATIONS WAITING FOR APPROVAL (0)'}</div>
          <p class="pending-empty">${locale === 'id'
            ? 'Belum ada pendaftaran baru. Data hanya muncul di sini setelah member menekan “Kirim pendaftaran ke admin” pada fungsi register-member yang sudah aktif.'
            : 'No new registrations yet. Data appears here only after a member taps “Send registration to admin” on the active register-member function.'}</p>`;
      }
      else {
        queue.innerHTML = `<div class="pending-queue-title">${locale === 'id' ? `PENDAFTARAN MENUNGGU PERSETUJUAN (${pendingRegs.length})` : `REGISTRATIONS WAITING FOR APPROVAL (${pendingRegs.length})`}</div>` +
          pendingRegs.map(member => {
            const userId = escapeHTML(member.user_id || '');
            return `<div class="member-row pending-row">
              <div class="member-row-top"><strong>${escapeHTML(member.email || member.display_name || (member.user_id || '').slice(0, 8))}</strong><span class="status-badge">${locale === 'id' ? 'BARU' : 'NEW'}</span></div>
              <small>${escapeHTML(member.email || '')} · ${escapeHTML((member.user_id || '').slice(0, 8))} · ${escapeHTML(fmtDate(member.created_at))}</small>
              <div class="member-id-meta"><small>${locale === 'id' ? 'ID JustMarkets (nomor akun MT5)' : 'JustMarkets ID (MT5 account number)'}</small><code>${escapeHTML(member.justmarkets_id || (locale === 'id' ? 'belum diisi' : 'not provided'))}</code>${member.whatsapp ? `<small>WhatsApp: ${escapeHTML(member.whatsapp)}</small>` : ''}</div>
              <div class="member-controls"><button class="mini-primary" data-approve-reg="${userId}" type="button">${locale === 'id' ? 'SETUJUI & AKTIFKAN' : 'APPROVE & ACTIVATE'}</button><button class="mini-secondary danger-btn" data-reject-reg="${userId}" type="button">${locale === 'id' ? 'Tolak' : 'Reject'}</button></div>
            </div>`;
          }).join('');
      }
    }
    // Antrean tidak ikut ditampilkan dua kali di daftar utama.
    const visible = (showRevoked ? members : members.filter(member => member.active !== false))
      .filter(member => !isPendingReg(member));
    if (!visible.length) {
      root.innerHTML = `<span class="tool-copy">${locale === 'id' ? 'Semua akun anggota berstatus dicabut. Ketuk “Tampilkan akun dicabut” untuk melihat daftarnya.' : 'All member accounts are revoked. Tap “Show revoked accounts” to list them.'}</span>`;
      return;
    }
    root.innerHTML = visible.map(member => {
      const userId = escapeHTML(member.user_id || '');
      const activeLabel = member.active ? (locale === 'id' ? 'AKTIF' : 'ACTIVE') : (locale === 'id' ? 'NONAKTIF' : 'DISABLED');
      const idState = member.justmarkets_id_status || 'pending';
      const idLabel = idState === 'approved' ? d.idApproved : idState === 'rejected' ? d.idRejected : d.idPending;
      const role = `<select aria-label="${locale === 'id' ? 'Peran' : 'Role'}" data-role="${userId}"><option value="member" ${member.role === 'member' ? 'selected' : ''}>member</option><option value="admin" ${member.role === 'admin' ? 'selected' : ''}>admin</option></select>`;
      const plan = `<select aria-label="${locale === 'id' ? 'Paket' : 'Plan'}" data-plan="${userId}"><option value="free" ${member.plan !== 'vvip' ? 'selected' : ''}>free</option><option value="vvip" ${member.plan === 'vvip' ? 'selected' : ''}>vvip</option></select>`;
      const activeAction = `<button class="mini-secondary${member.active ? ' danger-btn' : ''}" data-active="${userId}" data-next="${!member.active}">${member.active ? (locale === 'id' ? 'Cabut akses' : 'Revoke access') : (locale === 'id' ? 'Beri akses' : 'Grant access')}</button>`;
      const bindingAction = idState !== 'approved' && !member.justmarkets_id ? `<div class="tool-copy">${escapeHTML(d.awaitMemberId)}</div>` : `<div class="member-id-controls"><input class="mini-field" type="text" inputmode="numeric" autocomplete="off" minlength="4" maxlength="20" pattern="[0-9]{4,20}" data-bind-id="${userId}" value="${escapeHTML(member.justmarkets_id || '')}" placeholder="${escapeHTML(d.bindIdPlaceholder)}" aria-label="${escapeHTML(d.idStatusLabel)}"><button class="mini-primary" type="button" data-id-approve="${userId}">${idState === 'approved' ? d.changeBinding : d.bindId}</button>${idState === 'approved' ? '' : `<button class="mini-secondary" type="button" data-id-reject="${userId}">${d.rejectId}</button>`}</div>`;
      return `<div class="member-row"><div class="member-row-top"><strong>${escapeHTML(member.display_name || member.email || (member.user_id || '').slice(0, 8))}</strong><span class="status-badge">${activeLabel}</span></div><small>${escapeHTML(member.email || '')} · ${escapeHTML((member.user_id || '').slice(0, 8))} · ${escapeHTML(fmtDate(member.created_at))}</small><div class="member-id-meta"><small>${escapeHTML(d.idStatusLabel)}: <code>${escapeHTML(member.justmarkets_id || (locale === 'id' ? 'belum diajukan' : 'not submitted'))}</code></small><span class="status-badge">${idLabel}</span></div>${bindingAction}<div class="member-controls">${role}${plan}${activeAction}<button class="mini-secondary" data-setpw="${userId}" data-email="${escapeHTML(member.email || '')}">${locale === 'id' ? 'Ganti password' : 'Set password'}</button><button class="mini-secondary danger-btn" data-delete="${userId}">${locale === 'id' ? 'Hapus akun' : 'Delete account'}</button></div></div>`;
    }).join('');
  }
  async function setMemberActive(userId, active) {
    try {
      await adminRequest({ action: 'set-active', userId, active });
      msg('adminMsg', active
        ? (locale === 'id' ? 'Akses diberikan. Anggota bisa masuk lagi (tetap perlu ID JustMarkets yang disetujui).' : 'Access granted. The member can sign in again (an approved JustMarkets ID is still required).')
        : (locale === 'id' ? 'Akses dicabut. Login anggota ini akan ditolak; dashboard yang sedang terbuka terkunci maksimal 5 menit setelah dibuka/disegarkan.' : 'Access revoked. This member\'s sign-in will be refused; an open dashboard locks within 5 minutes of being opened or refreshed.'));
      await loadMembers();
    } catch (error) { msg('adminMsg', error.message, true); }
  }
  function makeTempPassword() {
    const words = ['Emas', 'Zona', 'Sinyal', 'Pips', 'Trend', 'Level', 'Rally', 'Swing'];
    const w = words[Math.floor(Math.random() * words.length)];
    const n = String(Math.floor(1000 + Math.random() * 9000));
    return `Ppk-${w}${n}`;
  }

  async function createMemberDirect() {
    const email = ($('directEmail')?.value || '').trim().toLowerCase();
    const password = ($('directPassword')?.value || '').trim();
    const out = $('directMsg');
    const say = (text, bad) => { if (out) { out.textContent = text; out.className = 'tool-msg' + (bad ? ' error' : ''); } };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say(locale === 'id' ? 'Masukkan email yang valid.' : 'Enter a valid email.', true);
    if (password.length < 8) return say(locale === 'id' ? 'Password minimal 8 karakter.' : 'The password must be at least 8 characters.', true);
    const btn = $('createMemberBtn');
    if (btn) { btn.disabled = true; btn.textContent = locale === 'id' ? 'Membuat…' : 'Creating…'; }
    say(locale === 'id' ? 'Membuat akun…' : 'Creating the account…');
    try {
      await adminRequest({ action: 'create-member', email, password });
      say(locale === 'id'
        ? `Akun dibuat. Kirim ke anggota: email ${email} · password ${password}. Dia bisa langsung masuk dan akan diminta ID JustMarkets.`
        : `Account created. Send to the member: email ${email} · password ${password}. They can sign in right away and will be asked for the JustMarkets ID.`);
      if ($('directEmail')) $('directEmail').value = '';
      if ($('directPassword')) $('directPassword').value = '';
      await loadMembers();
    } catch (error) {
      say((locale === 'id' ? 'Gagal membuat akun: ' : 'Could not create the account: ') + error.message, true);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = locale === 'id' ? 'Buat akun + password' : 'Create account + password'; }
    }
  }

  async function setMemberPassword(userId, email) {
    const password = window.prompt(locale === 'id'
      ? `Password baru untuk ${email || 'anggota ini'} (minimal 8 karakter). Kirim ke anggota lewat WhatsApp.`
      : `New password for ${email || 'this member'} (at least 8 characters). Send it to the member over WhatsApp.`, makeTempPassword());
    if (!password) return;
    if (password.length < 8) return msg('adminMsg', locale === 'id' ? 'Password minimal 8 karakter.' : 'The password must be at least 8 characters.', true);
    try {
      await adminRequest({ action: 'set-member-password', userId, password });
      msg('adminMsg', locale === 'id'
        ? `Password diganti. Kirim ke anggota: ${password}`
        : `Password changed. Send to the member: ${password}`);
    } catch (error) {
      msg('adminMsg', (locale === 'id' ? 'Gagal mengganti password: ' : 'Could not change the password: ') + error.message, true);
    }
  }

  async function approveRegistration(userId) {
    const target = (members || []).find(m => String(m.user_id) === String(userId));
    const idNow = String(target?.justmarkets_id || '').trim();
    if (!/^[0-9]{4,20}$/.test(idNow)) {
      msg('adminMsg', locale === 'id'
        ? 'Pendaftaran ini belum punya ID JustMarkets, jadi tidak bisa diaktifkan. Minta member mengirim ID angka 4–20 digit dulu (menu ID baru), atau ketuk Tolak.'
        : 'This registration has no JustMarkets ID yet, so it cannot be activated. Ask the member to send a 4–20 digit ID first, or tap Reject.', true);
      return;
    }
    const btn = document.querySelector(`[data-approve-reg="${userId}"]`);
    if (btn) { btn.disabled = true; btn.textContent = locale === 'id' ? 'Menyetujui…' : 'Approving…'; }
    try {
      await adminRequest({ action: 'approve-registration', userId });
      msg('adminMsg', locale === 'id'
        ? 'Pendaftaran disetujui. Anggota sekarang bisa masuk dengan email dan sandinya sendiri.'
        : 'Registration approved. The member can now sign in with their own email and password.');
      await loadMembers();
      return;
    } catch (error) {
      const raw = String(error.message || '');
      const serverLama = error.status === 404 || /unknown action|not found|unexpected|authentication required/i.test(raw);
      if (!serverLama) {
        msg('adminMsg', (locale === 'id' ? 'Gagal menyetujui: ' : 'Could not approve: ') + raw, true);
        if (btn) { btn.disabled = false; btn.textContent = locale === 'id' ? 'Setujui & aktifkan' : 'Approve & activate'; }
        await loadMembers();
        return;
      }
      // Server masih versi lama: pakai aksi lama satu per satu (setujui ID + aktifkan).
      try {
        const member = (members || []).find(m => String(m.user_id) === String(userId));
        const jmId = member?.justmarkets_id;
        if (jmId) await adminRequest({ action: 'approve-id', userId, justmarketsId: jmId });
        await adminRequest({ action: 'set-active', userId, active: true });
        msg('adminMsg', locale === 'id'
          ? 'Pendaftaran disetujui lewat aksi lama (server belum diperbarui). Anggota sudah bisa masuk.'
          : 'Approved using the older actions (server not updated yet). The member can sign in now.');
        await loadMembers();
      } catch (fallbackError) {
        msg('adminMsg', (locale === 'id' ? 'Gagal menyetujui: ' : 'Could not approve: ') + fallbackError.message, true);
        if (btn) { btn.disabled = false; btn.textContent = locale === 'id' ? 'Setujui & aktifkan' : 'Approve & activate'; }
        await loadMembers();
      }
    }
  }
  // v66: hapus/tolak akun tahan-banting. Kalau Edge Function di server masih versi lama
  // (tidak kenal "delete-member"), akun TETAP dinonaktifkan + ID ditolak supaya hilang dari
  // antrean dan member tidak menggantung.
  function serverLama(error) {
    const raw = String((error && error.message) || '');
    return error?.status === 404 || /unknown action|not found|unexpected|authentication required|tidak dikenal|aksi tidak/i.test(raw);
  }
  async function deleteMember(userId) {
    try {
      await adminRequest({ action: 'delete-member', userId });
      msg('adminMsg', locale === 'id' ? 'Akun dihapus permanen. Email itu bisa didaftarkan lagi kapan saja.' : 'Account permanently deleted. That email can register again at any time.');
      await loadMembers();
      return;
    } catch (error) {
      if (!serverLama(error)) {
        msg('adminMsg', (locale === 'id' ? 'Gagal menghapus akun: ' : 'Could not delete the account: ') + (error.message || ''), true);
        await loadMembers();
        return;
      }
      // Server lama: pakai aksi yang sudah ada sejak dulu.
      try {
        await adminRequest({ action: 'reject-id', userId }).catch(() => null);
        await adminRequest({ action: 'set-active', userId, active: false });
        msg('adminMsg', locale === 'id'
          ? 'Akun dinonaktifkan dan pendaftarannya ditutup — sudah hilang dari antrean. Versi server masih lama, jadi belum terhapus permanen. Perbarui Edge Function admin-members supaya tombol ini menghapus total.'
          : 'Account disabled and registration closed — it is gone from the queue. The server is still on an older version, so it is not permanently deleted yet. Redeploy the admin-members Edge Function for full deletion.', true);
        await loadMembers();
      } catch (fallbackError) {
        msg('adminMsg', (locale === 'id' ? 'Gagal menolak: ' : 'Could not reject: ') + (fallbackError.message || '') + (locale === 'id' ? ' — Edge Function admin-members perlu diperbarui.' : ' — the admin-members Edge Function needs an update.'), true);
        await loadMembers();
      }
    }
  }
  async function setMemberRole(userId, role) {
    try {
      await adminRequest({ action: 'set-role', userId, role });
      msg('adminMsg', locale === 'id' ? 'Peran anggota diperbarui.' : 'Member role updated.');
      await loadMembers();
    } catch (error) { msg('adminMsg', error.message, true); await loadMembers(); }
  }
  async function setMemberPlan(userId, plan) {
    try {
      await adminRequest({ action: 'set-plan', userId, plan });
      msg('adminMsg', plan === 'vvip'
        ? (locale === 'id' ? 'Paket VVIP aktif. Member ini bisa membuka tab Scanner (tetap wajib ID JustMarkets disetujui).' : 'VVIP plan enabled. This member can open the Scanner tab (an approved JustMarkets ID is still required).')
        : (locale === 'id' ? 'Paket dikembalikan ke free. Tab Scanner akan terkunci di perangkat member.' : 'Plan set back to free. The Scanner tab locks for that member.'));
      await loadMembers();
    } catch (error) { msg('adminMsg', error.message, true); await loadMembers(); }
  }
  async function approveMemberId(userId) {
    const input = [...$('memberList').querySelectorAll('[data-bind-id]')].find(el => el.dataset.bindId === userId);
    const justmarketsId = input?.value.trim() || '';
    if (!/^[0-9]{4,20}$/.test(justmarketsId)) return msg('adminMsg', locale === 'id' ? 'Masukkan ID angka 4–20 digit yang telah ditinjau sebelum mengikatnya.' : 'Enter the reviewed 4–20 digit ID before binding it.', true);
    try {
      await adminRequest({ action: 'approve-id', userId, justmarketsId });
      msg('adminMsg', locale === 'id' ? 'ID diikat melalui persetujuan manual admin. Ini bukan verifikasi dari JustMarkets.' : 'ID bound by manual admin approval. This is not a verification by JustMarkets.');
      await loadMembers();
    } catch (error) { msg('adminMsg', error.message || copy[locale].adminNotReady, true); await loadMembers(); }
  }
  async function rejectMemberId(userId) {
    const prompt = locale === 'id' ? 'Tolak pengajuan ID ini? Akses anggota akan tetap terkunci.' : 'Reject this ID submission? The member will remain locked out.';
    if (!window.confirm(prompt)) return;
    try {
      await adminRequest({ action: 'reject-id', userId });
      msg('adminMsg', locale === 'id' ? 'Pengajuan ID ditolak; akses dashboard tetap terkunci.' : 'ID submission rejected; dashboard access remains locked.');
      await loadMembers();
    } catch (error) { msg('adminMsg', error.message || copy[locale].adminNotReady, true); await loadMembers(); }
  }
  function showRecovery() {
    app()?.pauseForRecovery?.();
    $('setupGate')?.classList.add('hidden'); $('dashboard')?.classList.add('hidden'); $('loginGate')?.classList.remove('hidden');
    $('passwordRecoveryPanel').classList.remove('hidden');
    $('saveNewPasswordBtn').focus();
    setText('resetRequestMsg', locale === 'id' ? 'Tautan pemulihan dibuka. Masukkan password baru.' : 'Recovery link accepted. Enter a new password.');
  }
  async function requestPasswordReset() {
    const email = $('emailInput').value.trim();
    if (!email) { setText('resetRequestMsg', locale === 'id' ? 'Masukkan email akunmu terlebih dahulu.' : 'Enter your account email first.'); $('emailInput').focus(); return; }
    const client = app()?.client;
    if (!client) return setText('resetRequestMsg', locale === 'id' ? 'Login Supabase belum dikonfigurasi.' : 'Supabase is not configured.');
    setText('resetRequestMsg', locale === 'id' ? 'Mengirim tautan pemulihan…' : 'Sending recovery link…');
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      setText('resetRequestMsg', error
        ? (/rate limit|too many/i.test(error.message)
          ? (locale === 'id'
            ? 'Batas kirim email Supabase sudah tercapai (rate limit). Tunggu sekitar satu jam, ATAU minta admin membuatkan password langsung dari panel Anggota → “Buat akun + password”.'
            : 'The Supabase email sending limit was reached (rate limit). Wait about an hour, OR ask the admin to set a password directly from the Members panel → “Create account + password”.')
          : `${locale === 'id' ? 'Gagal mengirim tautan:' : 'Could not send the recovery link:'} ${error.message}`)
        : (locale === 'id' ? 'Jika email terdaftar, tautan reset akan dikirim. Periksa kotak masuk dan spam.' : 'If the email is registered, a reset link was sent. Check your inbox and spam folder.'));
    } catch (error) { setText('resetRequestMsg', `${locale === 'id' ? 'Gagal mengirim tautan:' : 'Could not send the recovery link:'} ${error.message || error}`); }
  }
  async function saveRecoveredPassword() {
    const password = $('newPasswordInput').value;
    if (password.length < 8) { setText('resetRequestMsg', locale === 'id' ? 'Password minimal 8 karakter.' : 'Password must be at least 8 characters.'); return; }
    try {
      const api = app();
      const { error } = await api.client.auth.updateUser({ password });
      if (error) { setText('resetRequestMsg', `${locale === 'id' ? 'Tidak bisa menyimpan password:' : 'Could not save password:'} ${error.message}`); return; }
      window.memberPasswordRecovery = false;
      $('passwordRecoveryPanel').classList.add('hidden'); $('newPasswordInput').value = '';
      await api.client.auth.signOut({ scope: 'local' });
      setText('resetRequestMsg', locale === 'id' ? 'Password diperbarui. Masuk lagi dengan email, ID JustMarkets, dan password ProjectPrivateKey baru.' : 'Password updated. Sign in again with your email, JustMarkets ID, and new ProjectPrivateKey password.');
    } catch (error) { setText('resetRequestMsg', `${locale === 'id' ? 'Tidak bisa menyimpan password:' : 'Could not save password:'} ${error.message || error}`); }
  }
  async function cancelRecovery() {
    const api = app();
    $('passwordRecoveryPanel').classList.add('hidden'); $('newPasswordInput').value = '';
    window.memberPasswordRecovery = false;
    if (api?.client) await api.client.auth.signOut();
    setText('resetRequestMsg', '');
  }
  function toggleCompact() {
    const value = document.body.classList.toggle('compact-mode');
    store.set('ppk-compact', value ? '1' : '0');
    $('compactBtn').setAttribute('aria-pressed', String(value));
  }
  function toggleTextSize() {
    const value = document.body.classList.toggle('text-large');
    store.set('ppk-large-text', value ? '1' : '0');
    $('textBtn').setAttribute('aria-pressed', String(value));
    $('textBtn').title = value ? (locale === 'id' ? 'Gunakan ukuran teks normal' : 'Use normal text size') : (locale === 'id' ? 'Perbesar teks' : 'Increase text size');
  }
  function openGuide() {
    $('guideCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const first = $('guideCard')?.querySelector('details'); if (first) first.open = true;
  }
  function installHelp() {
    if (deferredInstall) {
      const prompt = deferredInstall; deferredInstall = null;
      prompt.prompt();
      prompt.userChoice.then(() => {}, () => {});
      return;
    }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
    const text = ios
      ? (locale === 'id' ? 'Di Safari: ketuk Bagikan (ikon kotak dengan panah), lalu pilih “Tambahkan ke Layar Utama”.' : 'In Safari: tap Share (the square-with-arrow icon), then choose “Add to Home Screen”.')
      : (locale === 'id' ? 'Buka menu browser (⋮), lalu pilih “Install app” atau “Tambahkan ke layar utama”. Jika belum muncul, pastikan situs dibuka lewat HTTPS dan muat ulang.' : 'Open the browser menu (⋮), then choose “Install app” or “Add to Home screen”. If unavailable, use HTTPS and reload the site.');
    window.alert(text);
  }
  function registerWorker() {
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      let swReloaded = false;
      // v194 — KENAPA LOGIN SERING "LAMA / GAGAL" SAAT SERVICE WORKER AKTIF:
      // pada kunjungan pertama, service worker baru mengambil kendali (clients.claim),
      // lalu controllerchange memicu location.reload() TEPAT saat permintaan login
      // berjalan — Supabase membalas ERR_ABORTED dan anggota kembali ke layar masuk.
      // Sekarang: kalau halaman ini belum punya pengendali sebelumnya, JANGAN reload.
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (swReloaded) return;
        swReloaded = true;
        if (!hadController) return;
        location.reload();
      });
      /* v217: registrasi service worker yang aman.
         Dulu reg.update() dipanggil tanpa .catch(), sehingga kegagalan update
         (mis. pendaftaran lama yang skripnya sudah tidak ada) menjadi promise
         yang tidak tertangani -> memunculkan kotak galat di layar anggota. */
      (function(){
        if (!('serviceWorker' in navigator)) return;
        // bersihkan pendaftaran lama yang skripnya bukan sw.js milik kita
        try {
          navigator.serviceWorker.getRegistrations().then(function (rs) {
            rs.forEach(function (r) {
              var w = r.active || r.waiting || r.installing;
              var u = (w && w.scriptURL) || '';
              if (u && u.indexOf('/sw.js') === -1) { try { r.unregister(); } catch (e) {} }
            });
          }).catch(function () {});
        } catch (e) {}
        navigator.serviceWorker.register('./sw.js').then(function (reg) {
          try { Promise.resolve(reg.update && reg.update()).catch(function () {}); } catch (e) {}
        }).catch(function (err) { try { console.warn('Offline shell registration failed', err); } catch (e) {} });
      })();
    }
    window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferredInstall = event; });
    window.addEventListener('appinstalled', () => { deferredInstall = null; $('installBtn')?.classList.add('hidden'); });
    $('installBtn')?.addEventListener('click', installHelp);
  }

  /* ================= v68: ASISTEN AI (tanya-jawab) ================= */
  // Semua permintaan diteruskan ke Edge Function "ai-helper". Kunci API tidak pernah
  // ada di browser: disimpan sebagai AI_KEY di Supabase Secrets.
  let aiBusy = false, aiHistory = [];
  const AI_LIMIT = 12;

  function aiEndpoint() {
    const cfg = window.APP_CONFIG || {};
    if (cfg.aiFunctionUrl) return String(cfg.aiFunctionUrl);
    const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
    return base ? base + '/functions/v1/ai-helper' : '';
  }

  function aiQuickQuestions() {
    return locale === 'id'
      ? ['Kenapa sinyal ini terbit?', 'Apa itu BOS dan CHoCH?', 'Cara hitung lot aman', 'Kenapa sering WAIT?', 'Apa arti zona MID RISK?']
      : ['Why did this signal fire?', 'What are BOS and CHoCH?', 'How to size a safe lot', 'Why so many WAITs?', 'What is a MID RISK zone?'];
  }

  // Ringkasan data aplikasi yang dikirim sebagai konteks. Tidak pernah berisi email/ID.
  function aiContext() {
    const m = app() || {};
    const q = m.quote || {};
    const sig = m.zoneSignal || null;
    const d = m.signalDiag || {};
    const modeBtn = document.querySelector('#signalSensBar [data-sens].active');
    let stats = null;
    try {
      const all = (window.PPKLog && window.PPKLog.all()) ? window.PPKLog.all() : [];
      const closed = all.filter(r => r.status === 'won' || r.status === 'lost');
      const wins = closed.filter(r => r.status === 'won').length;
      stats = {
        closed: closed.length, wins, losses: closed.length - wins,
        pips: Math.round(closed.reduce((t, r) => t + (Number(r.pips) || 0), 0)),
      };
    } catch { stats = null; }
    return {
      app: 'ProjectPrivateKey', symbol: 'XAUUSD', locale,
      price: Number.isFinite(Number(q.mid)) ? Number(q.mid) : null,
      feed: q.marketState || null,
      mode: modeBtn ? (modeBtn.dataset.sens || null) : null,
      bias: { d1: d.biasD1 || null, h4: d.biasH4 || null },
      structure: { trend: d.structTrend || null, bos: d.structBos || null, bosLevel: d.structBosLevel || null },
      zones: (m.chartZones || []).map(z => ({ type: z.type, top: z.top, bottom: z.bottom, grade: z.grade || null })),
      signal: sig ? { dir: sig.dir, entry: sig.entry, sl: sig.sl, tps: sig.tps, reason: sig.reason, status: sig.status } : null,
      whyNoSignal: zoneSignalBlocker(d),
      stats,
      rules: 'Entry hanya di retest zona searah BOS M15 + candle penolakan; SL struktural; TP = 1R-5R; maksimal 2 SL per hari.',
    };
  }
  function zoneSignalBlocker(d) {
    const b = d && d.blocker;
    return b || null;
  }

  function aiChip(text, cls) {
    const el = document.createElement('div');
    el.className = 'ai-msg ' + cls;
    el.textContent = text;
    const log = $('aiLog');
    if (log) log.appendChild(el);
    if (log) log.scrollTop = log.scrollHeight;
    return el;
  }
  function aiSetStatus(text, isError) {
    const el = $('aiStatus');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'tool-msg' + (isError ? ' error' : '');
  }
  function aiRenderChips() {
    const box = $('aiChips');
    if (!box) return;
    box.innerHTML = aiQuickQuestions().map(q => '<button type="button" data-ai-chip="' + q.replace(/"/g, '&quot;') + '">' + q + '</button>').join('');
    box.querySelectorAll('[data-ai-chip]').forEach(b => b.addEventListener('click', () => {
      const input = $('aiInput'); if (input) input.value = b.dataset.aiChip;
      aiAsk(b.dataset.aiChip);
    }));
  }
  function aiOpen() {
    const modal = $('aiModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    syncAiLanguage();
    if (!$('aiLog').children.length) {
      aiChip(locale === 'id'
        ? 'Halo! Tanya apa saja soal sinyal ini, zona, BOS, atau cara atur risiko. Mode lokal — gratis, tanpa internet dan tanpa biaya. Aku tidak meramal arah harga, tapi bisa bantu kamu paham apa yang mesin lihat.'
        : 'Hi! Ask anything about this signal, zones, BOS, or risk management. Local mode — free, no network, no cost. I do not predict price direction, but I can help you understand what the engine sees.', 'bot');
    }
    setTimeout(() => $('aiInput')?.focus(), 120);
  }
  function aiClose() { $('aiModal')?.classList.add('hidden'); }

  /* ---------- v69: jawaban LOKAL (gratis total, tanpa API) ---------- */
  // Dipakai sebagai mode bawaan. Tidak ada panggilan jaringan, tidak ada biaya.
  function aiRemoteEnabled() {
    const cfg = window.APP_CONFIG || {};
    return cfg.aiEnabled === true && !!aiEndpoint();
  }
  function localExplainBlocker(text) {
    const t = String(text || '').toLowerCase();
    const id = locale === 'id';
    if (/choch|tertembus balik|reversed/.test(t)) return id
      ? 'Harga sudah menembus balik struktur, jadi zona lama batal. Mesin menunggu BOS baru sebelum boleh entry lagi.'
      : 'Price has broken the structure back, so the old zones are void. The engine waits for a fresh break before any entry.';
    if (/belum ada bos|has no break|no bos/.test(t)) return id
      ? 'Belum ada candle yang menutup melewati swing terakhir. Tanpa BOS, belum ada alasan masuk.'
      : 'No candle has closed beyond the last swing yet. Without a break there is no reason to enter.';
    if (/basi|too old/.test(t)) return id
      ? 'BOS terakhir sudah terlalu lama. Setup basi rawan gagal, jadi mesin menunggu yang baru.'
      : 'The last break is too old. Stale setups fail more often, so the engine waits for a new one.';
    if (/penolakan|rejection/.test(t)) return id
      ? 'Harga sudah di zona, tapi belum ada candle yang menolak (berbalik) searah bias. Itu konfirmasi terakhir yang ditunggu.'
      : 'Price is at the zone but no candle has rejected it in the bias direction yet. That is the last confirmation being awaited.';
    if (/zona layak|qualifying/.test(t)) return id
      ? 'Ada zona, tapi tidak layak: terlalu lebar, sudah dipakai, atau dibuat setelah BOS. Mesin hanya memakai zona segar yang searah struktur.'
      : 'Zones exist but none qualify: too wide, already used, or created after the break. Only fresh zones aligned with structure are used.';
    if (/market tutup|market closed|basi/.test(t)) return id
      ? 'Market sedang tutup atau harga dari feed sudah basi, jadi tidak ada sinyal baru sampai feed segar lagi.'
      : 'The market is closed or the feed quote is stale, so no new signal until the feed is fresh again.';
    if (/2 sl|batas rugi|daily/.test(t)) return id
      ? 'Batas rugi harian tercapai (2 SL). Aplikasi sengaja berhenti sampai besok WIB supaya modal tidak habis dalam sehari.'
      : 'The daily loss limit is reached (2 SL). The app stops until tomorrow (WIB) on purpose, so the account is not drained in one day.';
    if (/bias|struktur m15/.test(t)) return id
      ? 'Bias D1/H4 dan struktur M15 belum searah. Mesin tidak mau entry melawan arah.'
      : 'The D1/H4 bias and the M15 structure do not agree yet. The engine will not enter against direction.';
    return '';
  }
  const LOCAL_NOISE = /\b(kontol|kontl|anjing|anjg|bangsat|bajingan|goblok|gblk|tolol|bego|asu|jancuk|tai|shit|fuck|damn)\b/g;
  function cleanQuery(raw) {
    return String(raw || '').toLowerCase().replace(LOCAL_NOISE, ' ').replace(/[^\p{L}\p{N}%\s.+-]/gu, ' ').replace(/\s+/g, ' ').trim();
  }
  /* v74: BANK PENGETAHUAN TRADING (lokal, tanpa internet) */
  // Dipakai HANYA kalau pertanyaan bukan soal kondisi aplikasi. Tiap jawaban:
  // penjelasan singkat + arahan praktis + pengingat risiko. Tidak ada janji profit.
  const LOCAL_KB = [
    { k: ['leverage', 'daya ungkit', 'margin call', 'margin', 'leverage', 'margin'],
      id: 'Leverage = uang pinjaman broker untuk memperbesar posisi. Contoh leverage 1:500 artinya dengan $100 kamu bisa buka posisi senilai $50.000. Efeknya dua arah: untung diperbesar, rugi juga diperbesar — dan margin call bisa datang cepat. Di aplikasi ini lot dihitung dari risiko (1% ekuitas), bukan dari leverage maksimum, supaya akun tidak cepat habis.',
      en: 'Leverage is broker money that multiplies your position size. With 1:500 leverage, $100 controls $50,000 of position. It cuts both ways: bigger gains, bigger losses, and margin calls arrive fast. Here the lot size comes from risk (1% of equity), not from maximum leverage, so the account survives longer.' },
    { k: ['spread', 'komisi', 'commission', 'biaya transaksi', 'spread', 'commission'],
      id: 'Spread = selisih harga bid dan ask, itu biaya masuk kamu. Di XAUUSD spread normal biasanya 15–30 poin di broker standar; saat berita besar bisa melebar jadi ratusan poin. Artinya: entry saat spread melebar hampir pasti langsung minus. Cek spread di MT5 sebelum klik, terutama jam NFP atau FOMC.',
      en: 'Spread is the gap between bid and ask — your entry cost. On XAUUSD it is usually 15–30 points at a standard broker, but can widen to hundreds during big news. Meaning: entering while the spread is wide puts you in the red immediately. Check spread in MT5 before clicking, especially around NFP or FOMC.' },
    { k: ['swap', 'overnight', 'bunga inap', 'inap', 'swap', 'overnight', 'rollover'],
      id: 'Swap adalah bunga harian karena posisi kamu menginap melewati jam tutup. Bisa plus atau minus tergantung arah dan broker. Untuk trading intraday gaya aplikasi ini (entry dan keluar di hari yang sama), swap hampir tidak berpengaruh. Kalau mau hold berhari-hari, hitung dulu swap-nya.',
      en: 'Swap is the daily interest charged when a position is held overnight. It can be positive or negative depending on direction and broker. For the intraday style in this app (in and out the same day), swap hardly matters. If you plan to hold for days, count the swap first.' },
    { k: ['pip itu', 'apa itu pip', 'pip value', 'nilai pip', 'point', 'poin', ' pip', 'pip ', 'pip value', 'point value'],
      id: 'Pip di XAUUSD = 0,1 dolar pergerakan harga. Jadi 1 lot standar (100 ons) bergerak 1 dolar untuk tiap 10 pip. Contoh: SL 30 pip = $3 pergerakan harga, dan dengan 1 lot itu berarti risiko $300. Dari situ lot dihitung: mau risiko $10? Pakai 0,03 lot.',
      en: 'One pip on XAUUSD = 0.1 dollar of price movement. One standard lot (100 oz) moves 1 dollar per 10 pips. Example: a 30-pip SL is a $3 price move, worth $300 at 1 lot. From there: to risk $10, use 0.03 lot.' },
    { k: ['kena stop loss terus', 'sl kena terus', 'sl kena', 'kena sl', 'kena terus', 'sl aku kena', 'sl kejemput', 'stop loss kena', 'stop hunt', 'sl kejemput', 'selalu kena sl', 'stopped out', 'stop hunt', 'stop loss keeps', 'sl keeps', 'keep getting stopped', 'stopped out again'],
      id: 'SL kena terus biasanya bukan karena apes, tapi tiga hal: (1) SL terlalu dekat, di dalam noise normal — emas gampang bergerak 50–100 pip dalam semenit; (2) entry di tengah range, bukan di zona; (3) lot terlalu besar sampai panik dan geser SL. Perbaikan paling cepat: lebarkan SL sesuai struktur (di balik swing), lalu kecilkan lot supaya nilai risikonya tetap 1%. Jangan pernah geser SL jadi lebih jauh.',
      en: 'Getting stopped out repeatedly is rarely bad luck. Three usual causes: (1) the SL is too tight, inside normal noise — gold easily moves 50–100 pips in a minute; (2) entries in the middle of a range instead of at a zone; (3) position size too big, so you panic and move the SL. Fastest fix: widen the SL to structure (beyond the swing) and shrink the lot so risk stays at 1%. Never move the SL further away.' },
    { k: ['hedging', 'hedge', 'locking', 'lock', 'hedg', 'locking', 'lock position'],
      id: 'Hedging di akun retail biasanya cuma memindahkan masalah: profit satu posisi tertahan oleh rugi posisi lawan, plus bayar dua spread. Kalau satu posisi sudah salah, menutupnya sesuai SL jauh lebih murah daripada mengunci. Aplikasi ini tidak memakai sistem lock.',
      en: 'Hedging on a retail account usually just moves the problem: one position profit is held back by the opposite loss, and you pay two spreads. If a trade is already wrong, taking the stop loss is far cheaper than locking. This app does not use a locking system.' },
    { k: ['jam terbaik', 'waktu terbaik', 'sesi', 'session', 'kapan trading', 'jam berapa trading', 'waktu trading', 'best time', 'when to trade', 'session', 'what time', 'jam berapa bagusnya', 'jam trading', 'bagusnya trading'],
      id: 'Likuiditas terbesar XAUUSD ada di sesi London (15.00–23.00 WIB) dan New York (20.00–04.00 WIB), dengan overlap sekitar 20.00–23.00 WIB — gerakan paling tebal. Sesi Asia (07.00–14.00 WIB) biasanya sempit dan mudah dipancing. Untuk gaya aplikasi ini, sinyal paling sehat muncul di sesi London/NY. Hindari entry 15 menit sebelum dan sesudah berita high impact.',
      en: 'XAUUSD liquidity is deepest in the London session (08:00–16:00 GMT) and New York (13:00–21:00 GMT), with the overlap around 13:00–16:00 GMT as the thickest move. Asia is usually narrow and prone to fakeouts. For this app style, the healthiest signals appear in London/NY. Avoid entering 15 minutes before or after high-impact news.' },
    { k: ['berita', 'news', 'nfp', 'fomc', 'cpi', 'high impact', 'non farm', 'suku bunga', 'fed', 'news', 'nfp', 'fomc', 'cpi', 'high impact', 'interest rate', 'the fed', 'fed '],
      id: 'Berita high impact (NFP, FOMC, CPI) membuat spread melebar dan harga melompat 200–500 pip dalam hitungan detik — SL bisa kena slippage, bukan di harga yang kamu set. Aturan aman: jangan buka posisi baru 15 menit sebelum sampai 15 menit sesudahnya. Kalau sudah punya posisi, kecilkan lot atau tutup lebih awal. Jadwal rilisnya bisa dilihat di panel High Impact di aplikasi ini.',
      en: 'High-impact news (NFP, FOMC, CPI) widens spreads and jumps price 200–500 pips in seconds — your SL can suffer slippage, filling far from the level you set. Safe rule: no new positions from 15 minutes before to 15 minutes after. If you already hold a position, cut size or close early. Release times are listed in the High Impact panel in this app.' },
    { k: ['scalping', 'swing', 'day trading', 'beda gaya', 'gaya trading', 'intraday', 'scalping', 'swing', 'day trading', 'trading style'],
      id: 'Bedanya cuma di durasi dan biaya: scalping = menit, banyak transaksi, spread paling berpengaruh; day trading = beberapa jam, tutup sebelum tutup pasar; swing = berhari-hari, kena swap dan gap. Gaya aplikasi ini mendekati day trading: entry dari zona H1/H4, target realistis, keluar di hari yang sama. Pilih satu gaya, jangan campur — akun kecil paling cepat mati karena gaya campur.',
      en: 'The difference is duration and cost: scalping = minutes, many trades, spread matters most; day trading = hours, closed before the session ends; swing = days, exposed to swap and gaps. This app is close to day trading: entries from H1/H4 zones, realistic targets, out the same day. Pick one style, do not mix — small accounts die fastest from mixed styles.' },
    { k: ['overtrading', 'balas dendam', 'revenge', 'fomo', 'emosi', 'psikologi', 'panik', 'serakah', 'takut', 'overtrading', 'revenge', 'fomo', 'emotion', 'psychology', 'panic', 'greed', 'afraid'],
      id: 'Overtrading dan revenge trading adalah dua penyebab akun habis yang paling sering, bukan analisa. Obatnya aturan angka, bukan niat: maksimal 2 trade per hari, maksimal 2 SL per hari, lalu tutup laptop. Kalau sudah 2 SL, hari itu selesai — besok ada lagi. Aplikasi ini punya penghenti otomatis (1 win / 4 loss atau −50 pip) supaya kamu tidak mengambil keputusan saat kepala panas.',
      en: 'Overtrading and revenge trading kill more accounts than bad analysis. The cure is numeric rules, not willpower: max 2 trades a day, max 2 stop losses, then close the laptop. If you already hit 2 SL, the day is over — tomorrow exists. This app has an automatic stopper (1 win / 4 losses or −50 pips) so you are not deciding with a hot head.' },
    { k: ['drawdown', 'dd', 'akun minus', 'pulih', 'recovery', 'drawdown', 'recover', 'recovery'],
      id: 'Matematika drawdown kejam: turun 50% butuh naik 100% untuk balik ke titik awal. Turun 20% butuh naik 25%. Karena itu menjaga kerugian kecil jauh lebih penting daripada mengejar profit besar. Praktisnya: risiko 1% per trade, stop di −3% per hari, dan jangan tambah lot saat sedang rugi.',
      en: 'Drawdown math is brutal: a 50% loss needs a 100% gain to recover. A 20% loss needs 25%. That is why keeping losses small matters far more than chasing big wins. Practical: 1% risk per trade, stop at −3% a day, and never increase lot size while losing.' },
    { k: ['berapa persen', 'risiko per trade', 'risiko 1', 'position sizing', 'berapa risiko', 'aturan risiko', 'how much risk', 'risk per trade', 'percent risk', 'position sizing', 'risk percent'],
      id: 'Patokan umum: 1% ekuitas per trade, maksimal 2% kalau sudah terbukti konsisten berbulan-bulan. Dengan $100, risiko 1% = $1 per trade — memang kecil, tapi itu yang membuat kamu masih punya akun setelah 10 kali salah berturut-turut. Fokus pertama bukan profit, tapi bertahan.',
      en: 'Common rule: 1% of equity per trade, 2% max only after months of proven consistency. With $100, 1% risk = $1 per trade — small, but that is what keeps you in the game after 10 losses in a row. The first goal is survival, not profit.' },
    { k: ['candle', 'lilin', 'baca chart', 'baca grafik', 'body', 'wick', 'ekor', 'candle', 'wick', 'read chart', 'read the chart', 'read price'],
      id: 'Baca candle dari tiga hal: body (siapa yang menang), wick/ekor (sampai mana harga sempat ditolak), dan lokasi candle itu terhadap zona. Candle besar tanpa ekor di area zona = ada dorongan nyata. Candle dengan ekor panjang berulang di level yang sama = level itu dijaga. Yang paling sering bikin rugi: membaca pola candle di tengah range, tanpa melihat struktur dan bias.',
      en: 'Read a candle from three things: the body (who won), the wick (where price was rejected), and where the candle sits relative to a zone. A big body with no wick at a zone = real push. Repeated long wicks at the same level = that level is defended. The usual mistake: reading candle patterns mid-range without checking structure and bias.' },
    { k: ['indikator', 'indicator', 'rsi', 'moving average', 'ma ', 'macd', 'bollinger', 'trendline', 'garis tren', 'indicator', 'rsi', 'moving average', 'macd', 'bollinger', 'trendline'],
      id: 'Indikator itu pengolah harga masa lalu, bukan peramal — semua dihitung dari candle yang sudah terjadi. RSI di bawah 30 bukan berarti harus beli; di tren turun kuat RSI bisa nyangkut di 20 berhari-hari. Mesin di aplikasi ini sengaja sederhana: struktur (BOS/CHoCH), zona, bias D1/H4, dan ATR untuk jarak SL. Lebih sedikit alat, lebih konsisten.',
      en: 'Indicators process past prices, they do not predict — every one is calculated from candles that already happened. RSI below 30 does not mean buy; in a strong downtrend RSI can sit at 20 for days. The engine here is deliberately simple: structure (BOS/CHoCH), zones, D1/H4 bias, and ATR for stop distance. Fewer tools, more consistency.' },
    { k: ['slippage', 'requote', 'order gagal', 'harga beda', 'kenapa entry beda', 'slippage', 'requote', 'different price', 'fill price'],
      id: 'Slippage = order kamu terisi di harga berbeda dari yang diklik, biasanya saat pasar cepat atau spread melebar. Ini normal di berita besar dan bukan kesalahan broker. Cara mengurangi: pakai limit order, hindari detik-detik rilis berita, dan jangan pasang SL terlalu rapat di pasar tipis.',
      en: 'Slippage means your order fills at a different price than you clicked, usually in fast markets or wide spreads. It is normal around big news and not necessarily a broker fault. To reduce it: use limit orders, avoid the seconds around news releases, and do not set SL too tight in thin markets.' },
    { k: ['demo', 'akun riil', 'akun real', 'cara mulai', 'mulai trading', 'pemula', 'newbie', 'belajar trading', 'beginner', 'newbie', 'how to start', 'start trading', 'learn trading', 'demo account'],
      id: 'Urutan yang aman untuk pemula: (1) 1–3 bulan demo sampai 50 trade tercatat dengan risiko 1%; (2) akun riil kecil yang uangnya siap hilang; (3) satu pair saja — XAUUSD — dan satu gaya; (4) evaluasi tiap 20 trade, bukan tiap hari. Jangan lompat ke akun besar setelah seminggu profit; itu fase paling sering menghabiskan akun.',
      en: 'A safe beginner order: (1) 1–3 months on demo until you have 50 logged trades at 1% risk; (2) a small live account with money you can afford to lose; (3) one pair only — XAUUSD — and one style; (4) review every 20 trades, not daily. Do not jump to a big account after one good week; that phase wipes out the most accounts.' },
    { k: ['jurnal', 'journal', 'catatan trade', 'evaluasi', 'rekap', 'journal', 'log my trades', 'trade review', 'keep records'],
      id: 'Jurnal cukup 5 kolom: tanggal, arah, alasan entry, hasil, dan satu pelajaran. Tanpa jurnal kamu hanya mengingat yang menyenangkan dan mengulang kesalahan yang sama. Panel Statistik di aplikasi ini menyimpan win/loss, RR, dan hasil harian — pakai itu sebagai bahan evaluasi mingguan, bukan untuk dibanggakan.',
      en: 'A journal needs only 5 columns: date, direction, entry reason, result, and one lesson. Without it you only remember the pleasant trades and repeat the same mistakes. The Stats panel here stores win/loss, RR, and daily results — use it for a weekly review, not for bragging.' },
    { k: ['compounding', 'target bulanan', 'profit konsisten', 'berapa persen sebulan', 'persen sebulan', 'target profit', 'per bulan', 'realistis', 'dobel', 'cepat kaya', 'compounding', 'monthly target', 'consistent profit', 'percent a month', 'per month', 'get rich'],
      id: 'Target bulanan yang jujur untuk akun kecil: bertahan dulu, profit menyusul. Angka 10–20% per bulan yang sering dijanjikan di internet hampir selalu berakhir dengan akun hangus, karena untuk mengejarnya kamu harus melipatgandakan risiko. Di aplikasi ini tidak ada janji profit — yang diukur adalah disiplin: SL terpasang, risiko 1%, berhenti saat kena batas harian.',
      en: 'An honest monthly target for a small account: survive first, profit later. The 10–20% a month promised online almost always ends with a blown account, because chasing it forces you to multiply risk. This app promises no profit — it measures discipline: SL placed, 1% risk, stop when the daily limit is hit.' },
    { k: ['kenapa emas', 'xauusd itu', 'volatil', 'emas bergerak', 'karakter emas', 'why gold', 'volatile', 'gold move', 'why xauusd'],
      id: 'XAUUSD bergerak besar karena tiga hal: nilainya melawan dolar AS, dipakai sebagai aset lindung nilai, dan sangat sensitif ke berita The Fed. Rata-rata pergerakan harian 200–400 pip, jadi wajar kalau SL 10 pip langsung kena. Kelebihannya: peluang besar tiap hari. Kekurangannya: butuh disiplin lot lebih ketat daripada pair mayor.',
      en: 'XAUUSD moves big for three reasons: it trades against the US dollar, it is used as a hedge, and it is highly sensitive to Fed news. Daily range averages 200–400 pips, so a 10-pip SL being hit is normal. The upside: large daily opportunity. The downside: it demands stricter position sizing than major pairs.' },
    { k: ['wd', 'withdraw', 'penarikan', 'deposit', 'setor', 'cara tarik dana', 'withdraw', 'deposit', 'funding', 'cash out'],
      id: 'Soal deposit dan penarikan dana itu sepenuhnya di sisi broker (JustMarkets), bukan di aplikasi ini — aplikasi hanya menampilkan sinyal dan data member. Untuk masalah dana, hubungi support broker dengan nomor akun kamu. Jangan pernah kirim password atau kode OTP ke siapa pun, termasuk yang mengaku admin.',
      en: 'Deposits and withdrawals are entirely on the broker side (JustMarkets), not in this app — this app only shows signals and member data. For funding issues, contact broker support with your account number. Never send your password or OTP to anyone, including someone claiming to be an admin.' },
    { k: ['robot', 'ea', 'algo', 'bot', 'autotrading', 'copy trade', 'sinyal orang', 'robot', 'algo', 'ea ', 'trading bot', 'copy trade', 'signal group', 'auto trade'],
      id: 'Robot dan sinyal orang lain bisa jalan, tapi kalau kamu tidak paham logikanya kamu tidak akan tahu kapan harus berhenti — dan itu titik akun habis. Minimal pahami: kapan entry, kapan SL, berapa risiko per trade. Mesin di aplikasi ini sengaja bisa kamu audit sendiri: ada panel debug zona, alasan sinyal ditahan, dan statistik hasil. Kalau ada yang menjanjikan profit pasti, itu tanda bahaya.',
      en: 'Robots and other people signals can work, but if you do not understand the logic you will not know when to stop — and that is where accounts die. At minimum understand: when it enters, where the SL is, how much risk per trade. The engine here is auditable: a zone debug panel, reasons why signals are blocked, and result stats. Anyone promising guaranteed profit is a red flag.' },
  ];
  function kbHit(q, key) {
    if (key.length >= 4) return q.includes(key);
    // kunci pendek seperti "ea", "bot", "pip" harus satu kata utuh,
    // supaya "realistis" tidak dianggap "ea" dan "keduanya" tidak dianggap "dua".
    const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|[^a-z0-9])' + esc + '($|[^a-z0-9])').test(q);
  }
  function localKbAnswer(q) {
    let best = null, bestScore = 0;
    for (const topic of LOCAL_KB) {
      for (const key of topic.k) {
        const hit = kbHit(q, key);
        if (hit && key.length > bestScore) { bestScore = key.length; best = topic; }
      }
    }
    if (!best) return null;
    return locale === 'id' ? best.id : best.en;
  }

  /* v75: PELAJARAN ZONA DEMAND / SUPPLY (lengkap, lokal) */
  const LOCAL_ZONE = [
    {
      k: ['apa itu demand', 'apa itu supply', 'demand zone', 'supply zone', 'zona demand', 'zona supply',
          'demand supply', 'supply demand', 'demand and supply', 'supply and demand', 'jelaskan zona',
          'zona lengkap', 'cara pakai zona', 'zona gimana', 'what is demand', 'what is supply', 'explain zone',
          'zones work', 'how do zones work'],
      id: `ZONA DEMAND & SUPPLY — penjelasan lengkap

1) APA ITU
• Supply zone = area harga yang dulu ditolak turun, karena di situ seller agresif. Kalau harga datang lagi, ada peluang jual.
• Demand zone = area yang dulu ditolak naik, karena di situ buyer agresif. Kalau harga datang lagi, ada peluang beli.
Intinya bukan gambar kotak, tapi jejak pesanan besar yang belum selesai.

2) CARA MENANDAI
• Cari dorongan kuat (impulse): 3–5 candle besar searah, jelas, tidak bolak-balik.
• Ambil candle terakhir yang berlawanan sebelum dorongan itu — itu "base"-nya.
• Batas zona: sisi dekat harga (proximal) pakai body, sisi jauh (distal) pakai wick.
• Kerjakan di M15/H1 untuk entry, H4/D1 untuk arah. Jangan tandai semua candle.

3) SYARAT ZONA LAYAK (5 cek)
• Dorongan keluar zona kuat dan lebar (minimal 1× ATR H1).
• Base-nya pendek: 1–5 candle, bukan sideways berhari-hari.
• Masih fresh — belum pernah disentuh ulang, atau baru sekali.
• Searah bias H4/D1. Melawan tren = peluang gagal jauh lebih besar.
• Lebar zona wajar: 10–40 pip emas. Zona 200 pip bukan zona, itu range.

4) SETELAH ZONA DITES
• Fresh (belum dites) = peluang terbaik.
• Tested sekali = masih boleh, tapi kurangi ukuran.
• Tested 2–3 kali = peluang habis, biasanya jebol. Berhenti pakai.
• Flip zone: zona supply yang akhirnya ditembus dan dites dari atas, berubah jadi demand (dan sebaliknya). Justru sering jadi setup bagus, tapi harus ada candle tutup di atas/bawah zona dulu.

5) CARA ENTRY
• Konservatif: buy limit di proximal demand / sell limit di proximal supply.
• Aman: tunggu candle penolakan (rejection) tutup di M15, baru masuk.
• SL di balik distal + buffer 0,3–0,5 ATR. Jangan SL persis di garis zona, sering kejemput.
• TP: zona lawan terdekat, minimal R:R 1:2. Kalau jarak ke zona lawan tidak sampai 2× SL, lewati saja.

6) KENAPA ZONA GAGAL
• Ada berita high impact — zona diabaikan pasar.
• Tren terlalu kuat, zona dilawan terus sampai ditembus.
• Likuiditas di balik zona disapu dulu (sweep), baru balik arah.
• Zona menumpuk dengan zona lain, jadi tidak jelas mana yang dihormati.

7) SALAH KAPRAH
• Menandai semua candle sampai penuh layar.
• Zona selebar 150–300 pip lalu entry di tengahnya.
• Entry tanpa SL karena "zona pasti nahan".
• Pindah-pindah time frame sampai ketemu zona yang cocok dengan posisi.

8) DI APLIKASI INI
Zona dibuat otomatis dari M15/H1/H4, lalu dinilai: LOW RISK kalau jarak entry ≤16 pip, MID RISK ≤30 pip, SWING di atas itu. Sinyal hanya terbit kalau zona lolos penilaian dan searah bias. Jadi kalau panel menulis "zona belum layak", itu artinya tidak ada zona yang memenuhi syarat — bukan tidak ada zona sama sekali.

Ingat: zona hanya peta peluang, bukan jaminan. Yang menentukan akun selamat tetap SL terpasang dan risiko 1% per posisi.`,
      en: `DEMAND & SUPPLY ZONES — full explanation

1) WHAT THEY ARE
• Supply zone = price area that was previously rejected downward because sellers were aggressive there. If price returns, there is a selling opportunity.
• Demand zone = price area rejected upward because buyers were aggressive there. If price returns, there is a buying opportunity.
It is not about drawing boxes, it is the footprint of unfinished large orders.

2) HOW TO MARK
• Find a strong impulse: 3–5 large candles in one direction, clean, no back and forth.
• Take the last opposite candle before that impulse — that is the base.
• Zone edges: near side (proximal) uses bodies, far side (distal) uses wicks.
• Use M15/H1 for entries, H4/D1 for direction. Do not mark every candle.

3) FIVE QUALITY CHECKS
• Departure was strong and wide (at least 1× H1 ATR).
• Base is short: 1–5 candles, not days of sideways.
• Still fresh — never retested, or tested once at most.
• Aligned with H4/D1 bias. Against the trend, failure odds are much higher.
• Reasonable width: 10–40 pips on gold. A 200-pip "zone" is a range.

4) AFTER A RETEST
• Fresh (never tested) = best odds.
• Tested once = still usable, reduce size.
• Tested 2–3 times = edge gone, they usually break. Stop using it.
• Flip zone: a supply zone that finally breaks and is retested from above becomes demand (and vice versa). Often a good setup, but require a close beyond the zone first.

5) ENTRIES
• Conservative: buy limit at demand proximal / sell limit at supply proximal.
• Safer: wait for a rejection candle closing on M15, then enter.
• SL beyond the distal edge plus 0.3–0.5 ATR buffer. Never place the SL exactly on the zone line — it gets hunted.
• TP: nearest opposing zone, at least 1:2 R:R. If the distance to the next zone is under 2× SL, skip the trade.

6) WHY ZONES FAIL
• High-impact news — the market ignores the zone.
• Trend too strong, the zone is fought until it breaks.
• Liquidity behind the zone is swept first, then price reverses.
• Zones stack up, so it is unclear which one is respected.

7) COMMON MISTAKES
• Marking every candle until the screen is full.
• A 150–300 pip "zone" and entering in its middle.
• Entering without an SL because "the zone will hold".
• Switching timeframes until a zone matches your existing position.

8) IN THIS APP
Zones are built automatically from M15/H1/H4 and graded: LOW RISK when entry distance is ≤16 pips, MID RISK ≤30 pips, SWING above that. A signal only fires when the zone passes grading and agrees with the bias. So "zone not valid yet" means no zone meets the rules — not that no zone exists.

Remember: zones are a map of odds, not a guarantee. What keeps the account alive is the stop loss in place and 1% risk per position.`
    },
    {
      k: ['fresh', 'tested', 'flip', 'rbr', 'dbd', 'breaker', 'zona flip', 'pernah dites', 'sudah dites', 'retest',
          'berubah jadi', 'jadi demand', 'jadi supply'],
      id: `Zona menurut umurnya:
• FRESH — belum pernah dites ulang sejak terbentuk. Ini yang paling kuat, karena pesanan di situ masih utuh.
• TESTED 1× — sudah sekali dihuni harga lalu memantul. Masih boleh dipakai, tapi kecilkan lot; tenaga zona sudah berkurang.
• TESTED 2–3× — zona lelah. Semakin sering dites, semakin tipis sisa pesanan di situ, dan peluang jebol makin besar. Berhenti pakai.
• FLIP ZONE — supply yang akhirnya ditembus dengan candle tutup di atasnya, lalu dites dari atas dan malah jadi demand (begitu juga sebaliknya). Ini sering jadi setup paling rapi karena trader lama terjebak.
• BREAKER — versi ekstrem flip: zona yang ditembus dengan dorongan sangat kuat lalu langsung dites balik.
Aturan praktis: cari zona fresh di time frame kecil, searah bias H4/D1. Zona yang sudah 3× dites bukan lagi zona, itu garis yang sudah dikenal pasar.`,
      en: `Zones by age:
• FRESH — never retested since it formed. The strongest kind, because the orders there are still intact.
• TESTED ONCE — price already visited and bounced. Usable, but reduce size; the zone is weaker.
• TESTED 2–3× — a tired zone. The more it is tested, the thinner the remaining orders, and the higher the chance it breaks. Stop using it.
• FLIP ZONE — a supply zone that finally breaks with a close above it, is retested from above and becomes demand (and vice versa). Often the cleanest setup because late traders get trapped.
• BREAKER — the extreme flip: a zone broken with real force and immediately retested.
Rule of thumb: look for fresh zones on the lower timeframe, in line with the H4/D1 bias. A zone tested three times is not a zone any more, it is a line the market already knows.`
    },
    {
      k: ['cara nandain', 'cara menandai', 'cara nentuin zona', 'cara menentukan zona', 'zona valid', 'zona bagus',
          'kualitas zona', 'mark zone', 'valid zone', 'how to draw', 'how to mark', 'zona yang kuat', 'ciri zona'],
      id: `Cara menandai zona yang layak (urutan kerjanya):
1. Tentukan arah dulu di H4/D1 — tren naik, turun, atau range. Zona hanya dipakai searah arah ini.
2. Turun ke M15/H1, cari dorongan kuat: 3–5 candle besar searah yang meninggalkan area dengan cepat.
3. Ambil candle terakhir berlawanan sebelum dorongan itu = base. Itu batas zona.
4. Batas proximal (dekat harga sekarang) pakai body; distal (jauh) pakai wick + sedikit buffer.
5. Ukur lebar zona. Emas: 10–40 pip wajar. Di atas 60 pip, jangan dipakai untuk entry — SL jadi terlalu jauh.
6. Cek kesegaran: belum pernah dites = terbaik.
7. Cek ruang: jarak dari zona ke zona lawan terdekat minimal 2× jarak SL. Kalau tidak ada ruang, lewati.
8. Baru pasang order. Kalau ragu, tunggu candle penolakan tutup dulu.
Yang paling sering bikin rugi bukan salah tanda, tapi tanda terlalu banyak — 10 kotak di layar berarti tidak ada prioritas.`,
      en: `How to mark zones that are worth trading:
1. Set direction on H4/D1 first — uptrend, downtrend or range. Zones are only used in line with it.
2. Drop to M15/H1 and find a strong impulse: 3–5 large same-direction candles leaving the area quickly.
3. Take the last opposite candle before that impulse = the base. That is the zone edge.
4. Proximal edge (nearest current price) uses bodies; distal edge uses wicks plus a small buffer.
5. Measure the width. On gold, 10–40 pips is normal. Above 60 pips do not use it for entries — the SL gets too far.
6. Check freshness: never retested is best.
7. Check room: distance to the nearest opposing zone should be at least 2× the SL distance. No room, skip it.
8. Only then place the order. If unsure, wait for a rejection candle to close first.
The usual damage is not a wrong zone but too many zones — ten boxes on the screen means no priority.`
    },
    {
      k: ['cara entry', 'entry di zona', 'limit order', 'buy limit', 'sell limit', 'konfirmasi', 'candle penolakan',
          'rejection', 'entry model', 'masuk di zona', 'cara masuk', 'how to enter', 'entry at zone'],
      id: `Tiga model entry di zona, dari paling agresif ke paling aman:
1. LIMIT di proximal — order dipasang langsung di sisi dekat zona. Untung: harga terbaik. Rugi: kalau zona ditembus, kamu langsung ikut salah, dan kadang harga cuma menyentuh lalu balik tanpa mengisi order.
2. KONFIRMASI M15 — tunggu candle penolakan tutup di dalam/di atas zona, baru masuk market. Harga sedikit lebih buruk, tapi jauh lebih sedikit entry palsu. Ini yang paling saya sarankan untuk akun kecil.
3. STOP di balik BOS kecil — tunggu struktur kecil pecah setelah reaksi zona, masuk saat itu. Paling aman, tapi SL jadi lebih lebar dan butuh kesabaran.
SL selalu di balik distal + buffer 0,3–0,5 ATR, bukan di garis zona. TP: zona lawan terdekat. Kalau R:R di bawah 1:2, tidak usah diambil — lebih baik tidak trading daripada trading dengan imbalan kecil.`,
      en: `Three entry models at a zone, from most aggressive to safest:
1. LIMIT at the proximal edge — order sits at the near side of the zone. Upside: best price. Downside: if the zone breaks you are immediately wrong, and sometimes price only wicks in without filling.
2. M15 CONFIRMATION — wait for a rejection candle to close inside/above the zone, then enter at market. Slightly worse price, far fewer fake entries. The one I would recommend for small accounts.
3. STOP beyond a minor BOS — wait for a small structure break after the zone reaction and enter there. Safest, but the SL is wider and it needs patience.
The SL always goes beyond the distal edge plus 0.3–0.5 ATR, never on the zone line. TP: nearest opposing zone. If R:R is below 1:2, skip it — better no trade than a trade with small reward.`
    },
    {
      k: ['zona gagal', 'kenapa zona gagal', 'zona ditembus', 'zona jebol', 'zone fail', 'zona tembus',
          'salah tanda zona', 'zona gak nahan', 'kena sweep', 'sweep', 'zones fail', 'why zones fail', 'zone breaks', 'zones break', 'break the zone', 'zone got swept'],
      id: `Kenapa zona kelihatan bagus tapi jebol:
1. Ada berita (NFP, FOMC, CPI). Pasar berhenti menghormati zona teknikal saat data keluar.
2. Tren H4/D1 terlalu kuat. Zona dilawan terus, tiap pantulan makin kecil, akhirnya ditembus. Melawan tren = peluang gagal lebih besar dari yang terlihat.
3. Likuiditas di balik zona disapu dulu. SL trader lain menumpuk di balik distal, market mengambil itu, baru balik arah. Karena itu SL dipasang dengan buffer, bukan di garis.
4. Zona sudah dites 2–3 kali. Pesanan di situ sudah habis.
5. Zona terlalu lebar. Entry di tengah zona lebar = SL jauh dan R:R jelek.
6. Tidak ada ruang ke zona lawan. Zona benar, tapi hanya ada 15 pip ruang, jadi tidak pernah sampai TP.
Tanda awal zona akan jebol: candle tutup menembus distal, bukan cuma wick, dan pantulan berikutnya tidak sanggup keluar dari zona. Kalau itu terjadi, jangan tambah posisi — tunggu zona flip atau setup baru.`,
      en: `Why a good-looking zone still breaks:
1. News (NFP, FOMC, CPI). The market stops respecting technical zones while data hits.
2. H4/D1 trend too strong. The zone is fought repeatedly, each bounce smaller, until it breaks. Trading against the trend is riskier than it looks.
3. Liquidity behind the zone is swept first. Stops pile up beyond the distal edge, the market takes them, then reverses. That is why the SL needs a buffer, not a line.
4. The zone was already tested 2–3 times. The orders are gone.
5. The zone is too wide. Entering mid-zone means a far SL and poor R:R.
6. No room to the opposing zone. The zone is right, but only 15 pips of space, so TP never gets hit.
Early warning: a candle closing through the distal edge, not just wicking, and the next bounce failing to leave the zone. If that happens do not add — wait for the flip or a new setup.`
    },
    {
      k: ['low risk', 'mid risk', 'swing zone', 'grade zona', 'panel zona', 'zona aplikasi', 'zona di aplikasi',
          'skor zona', 'kenapa zona ditolak', 'zona belum layak', 'app zone'],
      id: `Cara aplikasi ini menilai zona:
• Zona dibuat otomatis dari candle M15/H1/H4 — tidak perlu kamu gambar manual.
• Setiap zona diberi kelas berdasarkan jarak entry ke zona:
  – LOW RISK: jarak ≤16 pip → SL dekat, R:R paling sehat.
  – MID RISK: 17–30 pip → masih layak, tapi ukuran posisi harus lebih kecil.
  – SWING: di atas 30 pip → hanya untuk gaya swing, bukan entry ketat.
• Zona juga dicek arahnya: harus searah bias D1/H4. Kalau melawan, sinyal ditahan walaupun zonanya rapi.
• Kalau tidak ada zona yang lolos, panel menulis zona belum layak dan sinyal tidak terbit. Itu disengaja: lebih baik tidak ada sinyal daripada sinyal dengan R:R jelek.
Panel debug (tombol zona) menampilkan semua zona beserta kelasnya, jadi bisa kamu audit sendiri kenapa sebuah sinyal terbit atau ditahan.`,
      en: `How this app grades zones:
• Zones are built automatically from M15/H1/H4 candles — no manual drawing needed.
• Each zone gets a class based on the distance from entry to the zone:
  – LOW RISK: distance ≤16 pips → tight SL, healthiest R:R.
  – MID RISK: 17–30 pips → still usable, but position size must be smaller.
  – SWING: above 30 pips → swing style only, not a tight entry.
• Direction is checked too: it must agree with the D1/H4 bias. If it fights the bias, the signal is held even when the zone looks clean.
• If no zone passes, the panel says the zone is not valid yet and no signal fires. That is deliberate: better no signal than a signal with bad R:R.
The debug panel (zone button) lists every zone with its class, so you can audit yourself why a signal fired or was held.`
    },
    {
      tag: 'nas',
      k: ['us100', 'us 100', 'nasdaq', 'ustec', 'indeks', 'index', 'saham teknologi', 'tech 100',
          'nasdaq 100', 'apa itu us100', 'pindah ke us100', 'us100 vs', 'nas100'],
      id: `US100 (Nasdaq 100) — apa itu & cara pakai di sini\n\nApa yang diperdagangkan\n• US100 = indeks 100 perusahaan non-keuangan terbesar di bursa Nasdaq: Apple, Microsoft, Nvidia, Amazon, Meta, Tesla, Alphabet, dan lain-lain.\n• Yang dipakai di aplikasi ini adalah CFD indeks (ticker feed broker: USTEC), bukan saham satu per satu. Jadi tidak ada dividen, tidak ada laporan per perusahaan — yang bergerak adalah indeksnya.\n• Harga sekarang ada di kisaran 26.000–27.000 poin (per data Desember 2026). Jangan kaget kalau jauh lebih besar dari emas: itu memang skalanya.\n\nSatuan pip & skala (penting)\n• 1 pip US100 = 1 poin indeks. Bukan 0,10 seperti emas.\n• ATR M5 US100 sekitar 40 poin; ATR M15 sekitar 78 poin. Artinya SL 5–10 poin itu bukan SL ketat, itu pasti kena.\n• Semua batas di aplikasi otomatis digandakan 2× untuk US100: zona maksimal 60 poin, SL dasar 24–180 poin, overlay zona sampai 200 poin. Angka ini tidak perlu kamu ubah manual.\n\nJam pasar\n• Ikut bursa saham AS: Senin–Jumat, tutup weekend, ditambah jeda harian sekitar 04:00–05:00 WIB (setelah sesi tutup).\n• Di luar jam itu aplikasi menampilkan PASAR TUTUP dan sinyal dimatikan — itu benar, bukan error. BTCUSD tetap buka 24/7 kalau mau tetap memantau.\n\nKarakter yang wajib diingat\n• Paling ganas di 30 menit pertama sesi AS (sekitar 21:30–22:00 WIB) dan tepat saat data AS keluar (CPI, PPI, FOMC, NFP).\n• Sensitif ke saham raksasa: laporan Nvidia, Apple, atau Microsoft bisa menggeser indeks walau data ekonomi biasa-biasa saja.\n• Gap saat pembukaan bisa melewati SL. Itu risiko nyata CFD indeks, bukan aplikasi yang salah.\n\nCara pakai di aplikasi\n• Ketuk US100 di kanan atas. Zona, ATR, SL/TP, dan batas risiko dihitung ulang khusus US100 — tidak ada angka emas yang tertinggal.\n• Radar News tetap berlaku: sinyal US100 ditahan ±30 menit di sekitar CPI/PPI/FOMC/NFP.\n• Lot wajib lebih kecil daripada emas untuk nilai uang yang sama. Patokan risiko tetap 1% saldo, bukan angka poin.\n\nJujur: indeks ini trennya kuat, tapi tetap bisa balik arah dan SL kena. Sinyal di sini referensi teknikal, bukan jaminan hasil, dan tidak mengirim order apa pun.`,
      en: `US100 (Nasdaq 100) — what it is and how to use it here\n\nWhat you are trading\n• US100 is the index of the 100 largest non-financial companies on Nasdaq: Apple, Microsoft, Nvidia, Amazon, Meta, Tesla, Alphabet and others.\n• This app uses the index CFD (broker feed ticker: USTEC), not individual shares. No dividends, no single-company earnings — the index is what moves.\n• It currently sits around 26,000–27,000 points (December 2026 data). Do not be surprised it is far larger than gold — that is the scale.\n\nPip size & scaling (important)\n• 1 pip on US100 = 1 index point. Not 0.10 like gold.\n• US100 M5 ATR is around 40 points; M15 ATR around 78 points. A 5–10 point stop is not tight — it will be hit.\n• Every limit scales 2× for US100 automatically: maximum zone 60 points, base stop 24–180 points, zone overlay up to 200 points. You do not set these by hand.\n\nMarket hours\n• It follows US equity hours: Monday–Friday, closed at the weekend, plus a daily break around 04:00–05:00 WIB after the close.\n• Outside those hours the app shows MARKET CLOSED and signals are off — that is correct, not a bug. BTCUSD still trades 24/7 if you want to keep watching.\n\nBehaviour to remember\n• Most violent in the first 30 minutes of the US session (around 21:30–22:00 WIB) and right when US data lands (CPI, PPI, FOMC, NFP).\n• Sensitive to giant single names: Nvidia, Apple or Microsoft results can move the index even when the macro data is quiet.\n• Opening gaps can jump over your stop. That is real CFD-index risk, not an app error.\n\nHow to use it in the app\n• Tap US100 at the top right. Zones, ATR, SL/TP and risk limits are recomputed for US100 — no gold numbers left behind.\n• News Radar still applies: US100 signals are held ±30 minutes around CPI/PPI/FOMC/NFP.\n• Lot size must be smaller than gold for the same money risk. Keep risk at 1% of balance, not a point count.\n\nHonest part: this index trends strongly, but it can still reverse and hit the stop. Signals here are technical references, not a guarantee, and never send an order.`
    },
    {
      tag: 'btc',
      k: ['btc', 'bitcoin', 'btcusd', 'btc usd', 'kripto', 'crypto', 'pindah simbol', 'ganti simbol',
          'xau atau btc', 'simpel simbol', 'apa itu btc', 'xau btc us100', 'tiga simbol'],
      id: `BTC & simbol — XAUUSD vs BTCUSD vs US100\n\nTiga instrumen di aplikasi ini\n• XAUUSD (emas): buka Senin–Jumat, tutup weekend. 1 pip = 0,10 dolar.\n• BTCUSD (bitcoin): buka 24/7 termasuk Sabtu–Minggu. 1 pip = 1 dolar.\n• US100 (Nasdaq 100, ticker USTEC): ikut jam bursa AS, 1 pip = 1 poin indeks. Detailnya tanya "US100".\n\nKalau muncul "pasar tutup"\nFeed membalas "no tick data" saat emas tidak ada tick masuk (weekend/libur broker). Dulu aplikasi menulis DATA API ERROR — padahal pasarnya memang tutup, bukan aplikasi rusak. Sekarang statusnya PASAR TUTUP dan sinyal dimatikan, karena sinyal dari harga lama berbahaya.\n\nCara pindah simbol\nKetuk tombol XAU / BTC / US100 di kanan atas. Zona, level, ATR, dan batas risiko dihitung ulang untuk simbol itu — tidak ada angka emas yang tertinggal di BTC.\n\nYang berbeda di BTC\n• Semua jarak pip otomatis diskalakan 20×. SL 300–600 dolar itu normal di BTC; 300 pip di emas tidak normal.\n• ATR M5 BTC sering 300–700 dolar, jadi lot wajib lebih kecil. Risiko tetap 1% dari saldo, bukan angka pip.\n• BTC tidak punya jam tutup — justru itu artinya tidak ada jeda istirahat. Penghenti harian tetap dipakai.\n\nJujur: volatilitas BTC lebih ganas dan zona bisa ditembus lebih cepat. SL wajib, risiko 1%, jangan menambah lot karena yakin.`,
      en: `BTC & symbols — XAUUSD vs BTCUSD vs US100\n\nThree instruments in this app\n• XAUUSD (gold): Monday–Friday, closed on weekends. 1 pip = 0.10 dollar.\n• BTCUSD (bitcoin): 24/7 including Saturday–Sunday. 1 pip = 1 dollar.\n• US100 (Nasdaq 100, ticker USTEC): follows US equity hours, 1 pip = 1 index point. Ask "US100" for details.\n\nIf "market closed" appears\nThe feed answers "no tick data" when gold has no ticks (weekend/broker holiday). It used to say DATA API ERROR, but the market is simply shut — not a broken app. It now says MARKET CLOSED and signals are off, because trading off an old price is dangerous.\n\nSwitching symbol\nTap XAU / BTC / US100 at the top right. Zones, levels, ATR and risk limits are recomputed for that symbol — no gold numbers are left behind.\n\nWhat differs on BTC\n• Every pip distance is scaled 20×. A 300–600 dollar stop is normal on BTC.\n• BTC M5 ATR is often 300–700 dollars, so lot size must be smaller. Risk stays 1% of balance.\n• BTC never closes, so there is no natural pause — keep the daily stop.\n\nHonest part: BTC volatility is harsher and zones get pierced faster. Stop loss stays mandatory, risk stays 1%.`
    },
    {
      tag: 'ob',
      k: ['order block', ' ob ', 'ob zone', 'zona ob', 'wick', 'shadow', 'ekor', 'bayangan', 'wick body',
          'zona valid', 'zone valid', 'zona wick', 'supply demand wick', 'kenapa zona kena sl'],
      id: `ZONA OB (WICK + BODY) — zona yang dipakai mesin v84\n\nApa itu zona OB\n• Zona yang diambil dari candle asal sebelum harga meledak: badannya (body) jelas, dan ada ekor (wick/shadow) di sisi yang berlawanan.\n• Zona digambar dari ujung ekor sampai batas badan candle itu, bukan seluruh candle. Jadi zonanya tipis dan tepat.\n• Batas entry = sisi badan. Ujung SL = ujung ekor. Itu sebabnya SL-nya pendek dan tidak ada floating panjang.\n\nSyarat zona dianggap valid (semua harus terpenuhi)\n1. Ada candle asal dengan badan jelas dan ekor minimal 20% dari rentang candle, panjang ekor minimal 5 pip.\n2. Candle berikutnya adalah displacement: rentangnya minimal 0,6× ATR time frame itu dan TUTUP melewati swing sebelumnya (BOS). Artinya zona itu benar-benar asal gerakan, bukan zona yang dibuat setelah harga sudah jalan.\n3. Zona BELUM pernah diuji. Entry hanya boleh di sentuhan pertama, maksimal 3 candle setelah sentuhan itu.\n4. Kalau zona terbentuk setelah BOS terakhir, arahnya sah walau bias H4/D1 masih berlawanan — karena zona ini asal leg yang sedang berjalan.\n\nCara pakai\n• Begitu harga masuk zona, entry di harga saat itu. SL di balik ujung ekor + buffer kecil.\n• Target dihitung dari risiko: 1R, 2R, 3R, 5R, 8R. Jadi kalau SL 25 pips, target terakhir 200 pips.\n• Zona yang sudah diuji, zona yang lebih lebar dari struktur, dan zona yang harganya belum sampai tidak dipakai.\n\nJujur: zona OB tetap bisa kena SL. Yang dihilangkan bukan risikonya, tapi entry asal-asalan di zona yang sudah bocor atau sudah dipakai. SL tetap wajib, risiko tetap 1%.`,
      en: `OB ZONE (WICK + BODY) — the zone engine v84 uses\n\nWhat an OB zone is\n• It comes from the origin candle before price runs: a clear body and a wick/shadow on the opposite side.\n• The zone is drawn from the wick tip to the body edge, not the whole candle. That keeps it thin and precise.\n• Entry edge = the body side. Stop edge = the wick tip. That is why the stop is short and there is no long floating.\n\nValidity rules (all must pass)\n1. The origin candle has a clear body plus a wick of at least 20% of its range and at least 5 pips.\n2. The next candle is displacement: its range is at least 0.6× the timeframe ATR and it CLOSES beyond the previous swing (BOS). The zone must be the origin of the move, not a box drawn after the move.\n3. The zone is UNTESTED. Entry is allowed on the first touch only, within 3 candles of that touch.\n4. If the zone formed after the last BOS, its direction is valid even when the H4/D1 bias still disagrees — the zone is the origin of the current leg.\n\nHow to trade it\n• Enter as soon as price touches the zone. Stop goes behind the wick tip plus a small buffer.\n• Targets are risk multiples: 1R, 2R, 3R, 5R, 8R. With a 25-pip stop the final target sits 200 pips away.\n• Tested zones, zones wider than the structure and zones price has not reached are skipped.\n\nHonest part: an OB zone can still hit its stop. What changed is that careless entries into leaked or already-used zones are gone. The stop stays mandatory and risk stays 1%.`
    },
    {
      tag: 'snr',
      k: ['snr', 'support resistance', 'support dan resistance', 'snd', 'snd zone', 'supply demand m5', 'supply demand m30',
          'level snr', 'support resistance m5', 'apa itu snr'],
      id: `SNR & SND — bedanya dan cara pakai

SNR (Support–Resistance)
• Garis level horizontal dari pivot (puncak/lembah) yang sudah beberapa kali disentuh.
• Semakin sering disentuh dan semakin banyak time frame menyetujuinya (M5, M15, M30), semakin penting level itu.
• Entry: harga datang ke level, ada candle penolakan, lalu masuk ke arah pantulan. SL di balik level + buffer.
• Bahaya: level yang disentuh 4–5 kali justru sering jebol, karena order di situ sudah habis.

SND (Supply–Demand)
• Area, bukan garis: kotak dari base beberapa candle sebelum dorongan kuat.
• Dipakai untuk entry limit atau menunggu retest, seperti yang dipakai mesin aplikasi ini.

Bedanya singkat: SNR itu level (tipis), SND itu zona (punya lebar).
Di aplikasi ini keduanya aktif: zona SND dari M5/M15/M30/H1, dan level SNR dari pivot M5/M15/M30 yang minimal 2× disentuh. Kalau harga sedang di level SNR dan tidak ada zona yang bisa dipakai, mesin boleh ambil sinyal pantulan di level itu.

South: tidak ada level yang menjamin harga berbalik. SL tetap wajib, dan risiko tetap 1%.`,
      en: `SNR & SND — the difference and how to use them

SNR (Support–Resistance)
• Horizontal levels from pivots (peaks/valleys) that price already touched several times.
• The more touches and the more timeframes agree (M5, M15, M30), the more important the level.
• Entry: price reaches the level, a rejection candle prints, then trade the bounce. SL beyond the level plus a buffer.
• Danger: a level touched 4–5 times often breaks, because the orders there are used up.

SND (Supply–Demand)
• An area, not a line: a box from the base candles before a strong impulse.
• Used for limit entries or retest waiting, exactly what this app engine does.

Short version: SNR is a level (thin), SND is a zone (has width).
In this app both are active: SND zones from M5/M15/M30/H1, and SNR levels from M5/M15/M30 pivots touched at least twice. When price sits at an SNR level and no usable zone exists, the engine may take a bounce signal at that level.

No level guarantees a reversal. The stop loss stays mandatory and risk stays at 1%.`
    },
    {
      tag: 'sweep',
      k: ['liquidity sweep', 'sweep likuiditas', 'liquidity grab', 'sapu likuiditas', 'stop hunt', 'sweep', 'fake break', 'false break',
          'kenapa harga balik setelah', 'wick panjang'],
      id: `LIQUIDITY SWEEP — kenapa penting

Apa itu: harga menembus sedikit swing high/low sebelumnya (menyapu SL yang menumpuk di baliknya), lalu **TUTUP balik** di dalam range. Yang terjadi: SL trader retail kena, lalu harga bergerak ke arah sebaliknya.

Ciri yang valid:
1. Ada ekor (wick) yang jelas melewati swing sebelumnya.
2. Candle-nya TUTUP kembali di sisi lama — bukan tutup di luar level. Kalau tutup di luar, itu breakout, bukan sweep.
3. Terjadi di level yang "ramai": SNR, high/low harian, atau zona supply/demand.
4. Sesi London/New York lebih sering menghasilkan sweep yang diikuti pergerakan nyata.

Cara entry (dipakai mesin):
• Arah entry = melawan sweep (sweep high → SELL, sweep low → BUY).
• SL di balik ekor sweep, bukan di level yang disapu.
• Target minimal 1:2. Kalau jarak ke zona lawan tidak sampai 2× SL, lewati.

Yang sering bikin rugi:
• Menganggap semua wick panjang sebagai sweep, padahal tidak ada level yang disapu.
• Entry sebelum candle tutup balik (masih di tengah sweep).
• SL terlalu rapat, jadi ikut tersapu lagi.

Di aplikasi ini sweep termasuk salah satu pemicu sinyal (label "SWEEP LIKUIDITAS"), dengan syarat jarak risiko masih dalam batas mode. Tetap tanpa jaminan: SL terpasang, risiko 1%, dan berhenti saat kena batas harian.`,
      en: `LIQUIDITY SWEEP — why it matters

What it is: price pokes past a previous swing high/low (sweeping the stops stacked behind it) and then **closes back** inside the range. Retail stops get hit, then price moves the other way.

Valid signs:
1. A clear wick through the previous swing.
2. The candle CLOSES back on the old side — not beyond the level. A close beyond is a breakout, not a sweep.
3. It happens at a busy level: SNR, daily high/low, or a supply/demand zone.
4. London/New York sessions produce sweeps that actually follow through more often.

How to enter (what the engine does):
• Direction = against the sweep (sweep of highs → SELL, sweep of lows → BUY).
• SL beyond the sweep wick, not at the swept level.
• Minimum 1:2 target. If the opposing zone is closer than 2× the SL, skip it.

What usually loses money:
• Treating every long wick as a sweep when no level was swept.
• Entering before the candle closes back (mid-sweep).
• An SL that is too tight, so it gets swept again.

In this app a sweep is one of the signal triggers (labelled "LIQUIDITY SWEEP"), only when the risk distance fits the mode. No guarantees: stop loss on, 1% risk, stop at the daily limit.`
    },
  ];
  function localZoneAnswer(q) {
    let best = null, bestScore = 0;
    for (const topic of LOCAL_ZONE) {
      for (const key of topic.k) {
        const hit = kbHit(q, key);
        if (hit && key.length > bestScore) { bestScore = key.length; best = topic; }
      }
    }
    if (!best) return null;
    return locale === 'id' ? best.id : best.en;
  }

  /* v76: MODUL PELAJARAN — STRUKTUR, PSIKOLOGI, MANAJEMEN RISIKO */
  const LOCAL_MODULES = [
    /* ---------- A. STRUKTUR BOS / CHoCH ---------- */
    {
      tag: 'struktur',
      k: ['bos', 'choch', 'struktur', 'structure', 'break of structure', 'change of character', 'swing high', 'swing low',
          'apa itu bos', 'apa itu choch', 'baca struktur', 'cara baca struktur', 'market structure', 'struktur pasar'],
      id: c => `STRUKTUR PASAR — BOS & CHoCH (lengkap)

1) DASAR: SWING
Struktur dibaca dari swing high dan swing low — titik harga berbalik lalu meninggalkan candle di kiri-kanannya (biasanya 2 kiri, 2 kanan).
• Swing high = puncak kecil, swing low = lembah kecil.
• Tren naik = rangkaian HH (puncak naik) dan HL (lembah naik).
• Tren turun = LH (puncak turun) dan LL (lembah turun).

2) BOS — Break of Structure
BOS = candle TUTUP melewati swing terakhir, searah tren, jadi tren berlanjut.
• BOS naik: close di atas swing high sebelumnya.
• BOS turun: close di bawah swing low sebelumnya.
Wick yang lewat lalu balik BUKAN BOS — itu sweep likuiditas. Harus ada close.

3) CHoCH — Change of Character
CHoCH = break pertama MELAWAN tren, tanda karakter pasar berubah.
• Di tren naik, CHoCH terjadi saat harga close di bawah swing low terakhir.
• CHoCH bukan berarti langsung balik arah; artinya tren lama melemah. Butuh konfirmasi: BOS baru searah arah balik, atau zona flip.

4) INTERNAL vs MAJOR
• Internal structure = swing kecil di dalam leg (M5/M15) → untuk timing entry.
• Major structure = swing besar (H1/H4) → untuk menentukan arah.
Kesalahan paling sering: entry dari internal BOS padahal major masih melawan.

5) CARA PAKAI UNTUK ENTRY
• Tunggu BOS/CHoCH major yang searah bias.
• Tarik zona dari base candle sebelum impuls BOS.
• Masuk saat harga kembali ke zona itu — limit, atau tunggu konfirmasi candle M15.
• SL di balik swing yang baru pecah + buffer ATR. TP: swing berikutnya atau zona lawan.
• Kalau setelah BOS harga tidak pernah kembali ke zona, tidak ada entry. Jangan chase.

6) KESALAHAN UMUM
• Menghitung wick sebagai break.
• Menandai semua candle sebagai swing sampai strukturnya hilang.
• Pakai M5 untuk menentukan arah, padahal arah dibaca dari H4/D1.
• Menjadikan BOS 200 candle lalu sebagai alasan entry sekarang.

7) DI APLIKASI INI
Struktur M15 dihitung otomatis dan BOS hanya dihitung dari candle setelah pagar/zona, bukan sebelumnya (ini pernah jadi bug, sudah diperbaiki). Panel menampilkan tren M15, level BOS, dan bias D1/H4.

Kondisi sekarang: bias D1 ${c.bias && c.bias.d1 ? c.bias.d1 : 'belum terbentuk'}, H4 ${c.bias && c.bias.h4 ? c.bias.h4 : 'belum terbentuk'}, tren M15 ${c.structure && c.structure.trend ? c.structure.trend : 'belum jelas'}${c.structure && c.structure.bosLevel ? `, level BOS ${Number(c.structure.bosLevel).toFixed(2)}` : ''}.

Struktur menunjukkan arah, zona menunjukkan tempat. Tanpa SL terpasang, keduanya tidak menyelamatkan akun.`,
      en: c => `MARKET STRUCTURE — BOS & CHoCH (full)

1) THE BASE: SWINGS
Structure is read from swing highs and swing lows — points where price turned and left candles on both sides (usually 2 left, 2 right).
• Swing high = a small peak, swing low = a small valley.
• Uptrend = HH (higher highs) and HL (higher lows).
• Downtrend = LH (lower highs) and LL (lower lows).

2) BOS — Break of Structure
BOS = a candle CLOSE beyond the last swing in the trend direction, so the trend continues.
• Bullish BOS: close above the previous swing high.
• Bearish BOS: close below the previous swing low.
A wick that pokes through and reverses is NOT a BOS — that is a liquidity sweep. A close is required.

3) CHoCH — Change of Character
CHoCH = the first break AGAINST the trend, a sign the character is changing.
• In an uptrend, CHoCH happens when price closes below the last swing low.
• CHoCH does not mean immediate reversal; it means the old trend is weakening. It needs confirmation: a new BOS in the new direction, or a zone flip.

4) INTERNAL vs MAJOR
• Internal structure = small swings inside a leg (M5/M15) → for timing.
• Major structure = large swings (H1/H4) → for direction.
The most common mistake: entering on an internal BOS while the major structure is still against you.

5) USING IT FOR ENTRIES
• Wait for a major BOS/CHoCH aligned with the bias.
• Draw the zone from the base candle before the BOS impulse.
• Enter when price returns to that zone — limit, or wait for an M15 confirmation candle.
• SL beyond the swing that just broke plus an ATR buffer. TP: next swing or opposing zone.
• If price never returns to the zone after the BOS, there is no entry. Do not chase.

6) COMMON MISTAKES
• Counting a wick as a break.
• Marking every candle as a swing until the structure is meaningless.
• Using M5 for direction when direction belongs to H4/D1.
• Using a BOS from 200 candles ago as the reason to enter now.

7) IN THIS APP
M15 structure is computed automatically and BOS only counts candles after the guard/zone, not before (a real bug we fixed). The panel shows the M15 trend, the BOS level, and the D1/H4 bias.

Right now: D1 bias ${c.bias && c.bias.d1 ? c.bias.d1 : 'not formed'}, H4 ${c.bias && c.bias.h4 ? c.bias.h4 : 'not formed'}, M15 trend ${c.structure && c.structure.trend ? c.structure.trend : 'unclear'}${c.structure && c.structure.bosLevel ? `, BOS level ${Number(c.structure.bosLevel).toFixed(2)}` : ''}.

Structure gives direction, zones give location. Without a stop loss in place, neither saves the account.`
    },
    {
      tag: 'struktur',
      k: ['swing valid', 'cara nentuin swing', 'cara menentukan swing', 'swing itu', 'valid swing', 'how to find swings', 'swing point'],
      id: () => `Cara menentukan swing yang layak dipakai:
• Pakai minimal 2 candle di kiri dan 2 di kanan. Titik yang dikelilingi candle lebih rendah = swing high; lebih tinggi = swing low.
• Pilih satu time frame untuk struktur. Untuk gaya aplikasi ini: M15 untuk struktur entry, H4 untuk arah. Jangan campur.
• Abaikan swing kecil di dalam satu candle besar — itu noise, bukan struktur.
• Yang dianggap penting hanya swing yang diikuti dorongan keluar, bukan yang sideways.
• Setelah BOS, swing yang pecah itu menjadi acuan: SL di baliknya, dan swing berikutnya menjadi target.
Makin sedikit swing yang kamu tandai, makin jelas strukturmu. Kalau semua titik jadi swing, artinya time frame-nya terlalu kecil.`,
      en: () => `How to mark swings you can actually use:
• Use at least 2 candles left and 2 right. A point surrounded by lower candles is a swing high; by higher candles, a swing low.
• Pick one timeframe for structure. For this app style: M15 for entry structure, H4 for direction. Do not mix them.
• Ignore swings inside a single large candle — that is noise, not structure.
• Only swings followed by a real departure matter, not sideways wiggles.
• After a BOS, the broken swing becomes your reference: SL beyond it, next swing as the target.
The fewer swings you mark, the clearer your structure. If every point is a swing, your timeframe is too small.`
    },
    {
      tag: 'struktur',
      k: ['bos palsu', 'fakeout', 'fake out', 'sweep likuiditas', 'liquidity grab', 'bos gagal', 'choch palsu', 'false break', 'stop hunt struktur'],
      id: () => `BOS palsu (fakeout / sweep) — cara membedakannya:
1. Wick lewat lalu close balik ke dalam range = sweep, bukan BOS. Ini market mengambil SL yang menumpuk di balik swing.
2. BOS asli punya candle tutup yang JELAS di luar level, bukan sekadar menyentuh.
3. BOS asli biasanya meninggalkan zona (base) yang bisa dipakai untuk entry saat harga kembali.
4. Kalau setelah break harga langsung balik dan menutup di sisi lama dalam 1–2 candle, anggap itu sweep — abaikan.
5. Setelah sweep, justru sering muncul setup ke arah sebaliknya. Sweep high lalu turun = calon sell.
Praktisnya: tunggu close candle M15, jangan entry di detik break. Satu candle kesabaran menghindari sebagian besar fakeout.`,
      en: () => `False BOS (fakeout / sweep) — how to tell them apart:
1. A wick through the level that closes back inside the range is a sweep, not a BOS. The market is taking stops stacked beyond that swing.
2. A real BOS has a candle that clearly CLOSES beyond the level, not just touches it.
3. A real BOS leaves a base zone you can use when price returns.
4. If price reverses and closes back on the old side within 1–2 candles, treat it as a sweep and ignore it.
5. After a sweep you often get a setup in the opposite direction. Sweep of a high then down = potential sell.
Practical: wait for the M15 close, do not enter on the second of the break. One candle of patience avoids most fakeouts.`
    },
    {
      tag: 'struktur',
      k: ['entry setelah bos', 'entry bos', 'cara entry bos', 'entry choch', 'pullback setelah bos', 'entry after bos'],
      id: () => `Entry setelah BOS — tiga cara, urut dari paling aman:
1. TUNGGU PULLBACK ke zona. Tarik zona dari base candle sebelum impuls BOS. Entry saat harga kembali ke situ. Ini standar yang dipakai mesin aplikasi ini.
2. TUNGGU RETEST level BOS itu sendiri. Level yang tadinya resistance jadi support (mirip flip zone). Cocok kalau tidak ada base yang jelas.
3. LANGSUNG setelah close BOS. Paling agresif, paling sering kena pullback. Kalau tetap dipakai, kecilkan lot.
SL: di balik swing yang pecah, plus buffer 0,3–0,5 ATR. TP1: swing berikutnya; TP lanjutan: zona lawan.
Aturan tegas: kalau harga sudah menjauh lebih dari 50% jarak ke target sebelum pullback, lewati. Mengejar harga bukan entry, itu FOMO dengan alasan teknikal.`,
      en: () => `Entering after a BOS — three ways, safest first:
1. WAIT FOR THE PULLBACK into the zone. Draw the zone from the base candle before the BOS impulse, enter when price returns. This is the standard the app engine uses.
2. WAIT FOR THE RETEST of the BOS level itself. Old resistance becomes support (similar to a flip zone). Good when there is no clean base.
3. ENTER RIGHT AFTER THE CLOSE. Most aggressive and most often caught by the pullback. If you use it, cut the lot size.
SL: beyond the broken swing plus 0.3–0.5 ATR buffer. TP1: next swing; extended TP: opposing zone.
Hard rule: if price has already travelled more than 50% of the distance to target before pulling back, skip it. Chasing is not an entry, it is FOMO with a technical excuse.`
    },
    /* ---------- B. PSIKOLOGI ---------- */
    {
      tag: 'psikologi',
      k: ['psikologi', 'mental', 'emosi', 'tilt', 'disiplin', 'psychology', 'emotion', 'discipline', 'mindset'],
      id: () => `PSIKOLOGI TRADING (lengkap)

1) KENAPA EMOSI MENANG
Kerugian terasa sekitar dua kali lebih sakit daripada untung yang setara. Akibatnya otak mendorong: cepat menutup profit, menahan loss berharap balik, lalu balas dendam setelah SL.

2) EMPAT POLA PERUSAK AKUN
• Revenge trading — habis SL langsung entry lagi dengan lot lebih besar.
• FOMO — masuk di ujung gerakan karena takut ketinggalan.
• Averaging tanpa rencana — tambah posisi saat rugi supaya "rata".
• Overtrading — buka posisi karena bosan, bukan karena ada setup.

3) TANDA KAMU SEDANG TILT
• Ingin "balikin" hari ini juga.
• Terus melihat chart padahal tidak ada sinyal.
• Lot naik padahal hasil sedang jelek.
• Mulai menyalahkan market, broker, atau berita.
Kalau dua tanda ini muncul: berhenti. Bukan nanti, sekarang.

4) YANG BIKIN DISIPLIN: ATURAN ANGKA, BUKAN NIAT
• Risiko tetap 1% per trade.
• Maksimal 2–3 trade per hari.
• Penghenti harian: 1 win sudah cukup, 4 loss berhenti. Aplikasi ini menjalankan ini otomatis.
• Sebelum entry, tulis SL, TP, dan lot. Kalau belum bisa menulis, belum boleh entry.
• Setelah 2 SL: tutup laptop, evaluasi besok.

5) RUTINITAS YANG MEMBANTU
• Jurnal 5 kolom: tanggal, arah, alasan, hasil, pelajaran.
• Review tiap 20 trade, bukan tiap hari.
• Tidur cukup — keputusan terburuk biasanya lewat tengah malam.
• Jangan trading saat sedang ada masalah besar; fokus otak terbatas.

6) UANG YANG DIPAKAI
Kalau uang itu kamu butuhkan bulan ini, itu bukan modal trading — itu kebutuhan. Trading dengan uang kebutuhan hampir selalu berakhir emosional.

Strategi bagus kalah oleh eksekusi emosional. Sebaliknya, strategi sederhana bisa menang kalau SL dan ukuran lot dijalankan disiplin.`,
      en: () => `TRADING PSYCHOLOGY (full)

1) WHY EMOTION WINS
A loss hurts roughly twice as much as an equal gain feels good. So the brain pushes you to: close winners fast, hold losers hoping for a bounce, then take revenge after a stop out.

2) FOUR ACCOUNT KILLERS
• Revenge trading — entering right after a loss, with a bigger lot.
• FOMO — entering at the end of a move because you fear missing out.
• Unplanned averaging — adding to a losing position to "average down".
• Overtrading — trading out of boredom, not because a setup exists.

3) SIGNS YOU ARE TILTING
• You want to "make it back" today.
• You keep staring at the chart with no signal.
• Lot size goes up while results get worse.
• You start blaming the market, the broker, or the news.
Two of those signs: stop. Not later — now.

4) WHAT BUILDS DISCIPLINE: NUMBERS, NOT WILLPOWER
• Keep risk at 1% per trade.
• Maximum 2–3 trades a day.
• Daily stopper: 1 win is enough, 4 losses and you stop. This app enforces it automatically.
• Before entering, write down SL, TP and lot. If you cannot write them, you may not enter.
• After 2 losses: close the laptop, review tomorrow.

5) ROUTINES THAT HELP
• A 5-column journal: date, direction, reason, result, lesson.
• Review every 20 trades, not daily.
• Sleep enough — the worst decisions happen after midnight.
• Do not trade while something big is wrong in your life; focus is limited.

6) THE MONEY YOU USE
If you need that money this month, it is not trading capital — it is rent. Trading with money you need ends emotionally almost every time.

A good strategy loses to emotional execution. A simple strategy can win if the SL and the lot size are followed with discipline.`
    },
    {
      tag: 'psikologi',
      k: ['fomo', 'takut ketinggalan', 'ketinggalan gerakan', 'fear of missing'],
      id: () => `FOMO — kenapa muncul dan cara memotongnya:
FOMO muncul saat kamu melihat gerakan besar tanpa posisi. Otak membaca "uang lewat", padahal gerakan yang sudah jauh bukan lagi peluang yang sama.
Tiga tindakan praktis:
1. Tanya: di mana SL-nya kalau saya masuk sekarang? Kalau jaraknya lebih jauh dari target, jawabannya sudah jelas — lewati.
2. Tunggu pullback ke zona. Kalau tidak kembali, memang bukan milikmu. Ada gerakan lain besok.
3. Catat di jurnal setiap kali FOMO menang dan hasilnya. Setelah 10 catatan, angkanya biasanya cukup meyakinkan untuk berhenti.
Ingat: melewatkan entry tidak pernah merugikan akun. Entry tanpa rencana selalu bisa.`,
      en: () => `FOMO — why it shows up and how to cut it:
FOMO appears when you see a big move while flat. Your brain reads "money passing by", but a move that already travelled is no longer the same opportunity.
Three practical moves:
1. Ask: where is my SL if I enter now? If it sits further than the target, the answer is clear — skip.
2. Wait for a pullback into a zone. If price never returns, it was not yours. Another move comes tomorrow.
3. Log every time FOMO won and what it cost. After ten entries the numbers are usually convincing enough to stop.
Remember: a missed entry never costs the account. An unplanned entry always can.`
    },
    {
      tag: 'psikologi',
      k: ['balas dendam', 'revenge', 'habis sl entry lagi', 'kesal setelah sl', 'marah setelah loss', 'kalah terus jadi emosi', 'habis sl', 'selalu entry lagi', 'entry lagi setelah', 'kena sl langsung', 'setelah sl langsung', 'right after a loss', 'after a loss i'],
      id: () => `Revenge trading — pola paling cepat menghabiskan akun:
Urutannya selalu sama: SL kena → kesal → entry lagi lebih cepat → lot lebih besar → SL kena lagi → akun tinggal separuh.
Kenapa berbahaya: setelah kalah, otak menurunkan standar. Setup yang tadi kamu lewati tiba-tiba terasa layak.
Pemutusnya harus mekanis, bukan perasaan:
• Batas harian: 4 loss atau −50 pip → berhenti (aplikasi ini sudah punya penghenti).
• Setelah 2 SL berurutan: jeda 30 menit, keluar dari aplikasi.
• Lot tetap sama sampai besok. Tidak ada "cuma sekali ini".
• Tulis satu kalimat di jurnal: apa yang sebenarnya kamu kejar tadi?
Kerugian hari ini bukan utang yang harus dibayar hari ini. Esok pasar masih buka.`,
      en: () => `Revenge trading — the fastest way to destroy an account:
The sequence is always the same: stop out → angry → re-enter faster → bigger lot → stopped again → account halved.
Why it is dangerous: after a loss the brain lowers its standards. The setup you skipped an hour ago suddenly looks acceptable.
The switch must be mechanical, not emotional:
• Daily limit: 4 losses or −50 pips → stop (this app already enforces it).
• After 2 consecutive stop outs: 30-minute break, leave the app.
• Keep the same lot size until tomorrow. No "just this once".
• Write one line in the journal: what was I really chasing?
Today's loss is not a debt due today. The market is open tomorrow.`
    },
    /* ---------- C. MANAJEMEN RISIKO ---------- */
    {
      tag: 'risiko',
      k: ['manajemen risiko', 'risk management', 'risiko', 'risk', 'batas harian', 'money management', 'berapa trade sehari',
          'kapan berhenti', 'aturan risiko', 'drawdown', 'survive'],
      id: () => `MANAJEMEN RISIKO (lengkap)

1) ANGKA DASAR
• Risiko per trade: 1% ekuitas. Maksimal 2% hanya kalau sudah 6 bulan konsisten.
• Maksimal 2–3 trade per hari.
• Penghenti harian: 4 loss atau −50 pip → berhenti.
• R:R minimal 1:2. Kalau jarak ke target tidak sampai 2× jarak SL, lewati.

2) HITUNG LOT — URUTANNYA JANGAN DIBALIK
lot = (ekuitas × %risiko) ÷ (jarak SL dalam dolar × 100)
Jarak SL dolar = pip × 0,1 untuk XAUUSD.
Contoh: ekuitas $500, risiko 1% = $5. SL 30 pip = $3. 1 lot = $300 untuk jarak itu. Lot = 5 ÷ 300 = 0,016 → pakai 0,01.
Selalu bulatkan ke bawah, jangan ke atas.

3) SL BUKAN HIASAN
• Pasang saat entry, bukan setelah floating minus.
• Jangan digeser menjauh. Menggeser SL = mengubah risiko yang sudah direncanakan.
• Jangan pernah entry tanpa SL karena "yakin". Keyakinan tidak membatasi kerugian, SL yang membatasi.

4) SAAT RUGI, LOT DIPERKECIL — BUKAN DIPERBESAR
Averaging down dan martingale memperbesar kerugian secara eksponensial. Menambah posisi hanya boleh kalau posisi pertama sudah profit dan SL-nya sudah dipindah ke titik impas.

5) BATAS HARIAN DAN MINGGUAN
• Harian: 4 loss atau −50 pip → tutup aplikasi.
• Mingguan: −5% → berhenti sampai Senin.
Bukan karena takut, tapi supaya modal masih ada saat peluang bagus datang.

6) KORELASI
XAUUSD dan XAGUSD bergerak mirip; EURUSD dan GBPUSD juga. Dua posisi seperti itu = satu risiko, bukan dua. Total risiko terbuka sebaiknya tetap di bawah 3%.

7) BERITA
Jangan buka posisi 15 menit sebelum sampai 15 menit sesudah berita high impact. Spread melebar dan SL bisa terisi jauh dari level.

8) YANG DIUKUR SAAT EVALUASI
Bukan profit, tapi: apakah SL selalu dipasang, apakah SL pernah digeser, apakah lot sesuai rumus, apakah berhenti saat kena batas.

Risiko tidak bisa dihilangkan, hanya dikelola. Yang membuat akun bertahan bukan prediksi yang tepat, tapi kerugian kecil yang berulang.`,
      en: () => `RISK MANAGEMENT (full)

1) THE BASE NUMBERS
• Risk per trade: 1% of equity. 2% max, only after six consistent months.
• Maximum 2–3 trades a day.
• Daily stopper: 4 losses or −50 pips → stop.
• Minimum R:R 1:2. If the target is closer than 2× the SL distance, skip the trade.

2) LOT SIZE — IN THIS ORDER
lot = (equity × %risk) ÷ (SL distance in dollars × 100)
SL distance in dollars = pips × 0.1 on XAUUSD.
Example: $500 equity, 1% risk = $5. A 30-pip SL = $3. One lot is worth $300 for that distance. Lot = 5 ÷ 300 = 0.016 → use 0.01.
Always round down, never up.

3) THE SL IS NOT DECORATION
• Place it with the entry, not after you are already in the red.
• Never widen it. Moving the SL changes the risk you already planned.
• Never enter without an SL because you are "sure". Conviction does not cap losses; the stop does.

4) WHEN LOSING, SIZE GOES DOWN — NOT UP
Averaging down and martingale grow losses exponentially. Add to a position only when the first one is in profit and its SL has moved to break-even.

5) DAILY AND WEEKLY LIMITS
• Daily: 4 losses or −50 pips → close the app.
• Weekly: −5% → stop until Monday.
Not out of fear, but so capital is still there when a good setup appears.

6) CORRELATION
XAUUSD and XAGUSD move alike; so do EURUSD and GBPUSD. Two positions like that are one risk, not two. Keep total open risk under 3%.

7) NEWS
No new positions from 15 minutes before to 15 minutes after high-impact news. Spreads widen and your SL can fill far from its level.

8) WHAT TO REVIEW
Not profit, but: was the SL always placed, was it ever moved, did the lot match the formula, did you stop at the limit.

Risk cannot be removed, only managed. What keeps an account alive is not accurate prediction, but small repeatable losses.`
    },
    {
      tag: 'risiko',
      k: ['averaging', 'martingale', 'average down', 'tambah posisi rugi', 'rata rata', 'lot ganda', 'double lot'],
      id: () => `Averaging down & martingale — kenapa hampir selalu berakhir buruk:
Caranya terlihat masuk akal: harga turun, tambah posisi supaya titik impas lebih dekat. Masalahnya, kalau harga tidak balik, kerugian tumbuh dua kali lebih cepat daripada keuntungan yang kamu harapkan.
Contoh nyata dengan emas: buy 0,01 lot di 3650. Turun 50 pip → tambah 0,02. Turun lagi 50 pip → tambah 0,04. Total kerugian di 100 pip sudah 15 kali risiko awalmu, dan margin mulai habis.
Yang boleh:
• Menambah hanya kalau posisi pertama sudah profit dan SL dipindah ke titik impas.
• Menambah dengan ukuran sama atau lebih kecil, bukan berlipat.
Yang tidak boleh:
• Menambah saat floating minus dengan alasan "zona masih kuat".
• Memindahkan SL supaya tidak kena.
Kalau kamu ingin menambah saat rugi, itu tanda analisa awal salah. Tutup saja, lebih murah.`,
      en: () => `Averaging down & martingale — why it usually ends badly:
It looks reasonable: price drops, add another position so break-even moves closer. The problem is that if price does not come back, losses grow twice as fast as the recovery you hoped for.
A real gold example: buy 0.01 lot at 3650. Down 50 pips → add 0.02. Down another 50 pips → add 0.04. At 100 pips total the loss is already 15 times your original risk, and margin starts running out.
Allowed:
• Add only when the first position is in profit and its SL is at break-even.
• Add with the same or smaller size, never doubled.
Not allowed:
• Adding while in the red because "the zone still holds".
• Widening the SL so it does not get hit.
If you want to add while losing, that means the original analysis was wrong. Closing is cheaper.`
    },
    {
      tag: 'risiko',
      k: ['korelasi', 'correlation', 'dua posisi sekaligus', 'hedging posisi', 'open posisi banyak'],
      id: () => `Korelasi — risiko yang tidak kelihatan:
XAUUSD dan XAGUSD sering bergerak searah. EURUSD dan GBPUSD juga. Kalau kamu buka buy di keduanya dengan lot sama, kamu tidak sedang punya dua trade — kamu punya satu risiko berukuran dua kali.
Aturan praktis:
• Total risiko terbuka (semua posisi) maksimal 3% ekuitas.
• Jangan buka dua posisi yang searah korelasinya dalam satu waktu.
• Kalau ingin tetap masuk, kecilkan lot supaya total risikonya tetap sama.
• Perhatikan juga jam rilis berita dolar AS — semua pair itu bisa bergerak bersamaan.
Dua posisi berlawanan di pair yang sama (hedging) juga bukan pengaman: kamu membayar dua spread dan mengunci kerugian di tempat.`,
      en: () => `Correlation — the risk you cannot see:
XAUUSD and XAGUSD often move together. So do EURUSD and GBPUSD. If you buy both with the same lot, you do not have two trades — you have one risk at double size.
Rules of thumb:
• Total open risk across all positions: 3% of equity max.
• Do not open two correlated positions at the same time.
• If you still want both, cut the lots so total risk stays the same.
• Watch US dollar news releases — those pairs can all move at once.
Two opposite positions on the same pair (hedging) is not protection either: you pay two spreads and freeze the loss in place.`
    },
    /* ---------- D. ORDER BLOCK & FVG ---------- */
    {
      tag: 'ob',
      k: ['order block', 'orderblock', ' fvg', 'fvg ', 'fair value gap', 'imbalance', 'imbalance', 'liquidity void',
          'gap candle', 'celah harga', 'order blok'],
      id: c => `ORDER BLOCK & FVG (lengkap)

1) ORDER BLOCK (OB)
OB = candle terakhir yang berlawanan arah sebelum dorongan kuat.
• Bullish OB: candle turun terakhir sebelum harga naik kuat → area beli.
• Bearish OB: candle naik terakhir sebelum harga turun kuat → area jual.
Cara menandai: cari impuls minimal 1× ATR H1 (3–5 candle besar searah), lalu ambil candle lawan tepat sebelumnya.
Batas zona: body-nya (cara agresif) atau body + wick (cara konservatif, lebih aman karena order lebih sering terisi).

2) FVG — Fair Value Gap / imbalance
FVG = celah yang ditinggalkan dorongan cepat, karena harga bergerak terlalu cepat sehingga tidak ada yang bertransaksi di situ.
• Bullish FVG: low candle ke-3 lebih tinggi dari high candle ke-1.
• Bearish FVG: high candle ke-3 lebih rendah dari low candle ke-1.
Pasar sering kembali mengisi (fill) sebagian celah ini sebelum melanjutkan. Isi penuh = tenaga habis.

3) BEDA OB, FVG, DAN ZONA DEMAND/SUPPLY
• OB = satu candle.
• FVG = celah antar candle.
• Zona demand/supply = area base beberapa candle.
Ketiganya sering menumpuk di tempat yang sama. Kalau OB + FVG + zona H4 sejajar, itu area paling layak. Kalau cuma satu dan sendirian, peluangnya biasa saja.

4) CARA PAKAI (URUT)
1. Tentukan bias H4/D1.
2. Tunggu BOS searah bias.
3. Tandai OB atau FVG dari dorongan BOS itu.
4. Entry saat harga kembali ke area tersebut — limit, atau tunggu candle penolakan M15.
5. SL di balik OB/FVG + buffer 0,3–0,5 ATR. TP: swing berikutnya atau zona lawan, minimal R:R 1:2.

5) ATURAN PRAKTIS
• Pakai M15/H1. FVG di M1 hampir selalu noise.
• Abaikan FVG yang sudah terisi penuh.
• Jangan entry di OB yang melawan bias, sebagus apa pun bentuknya.
• Kalau OB dan FVG bertumpuk, pakai area pertemuannya saja (lebih sempit = SL lebih dekat).

6) KESALAHAN UMUM
• Menandai semua celah sampai layar penuh kotak.
• Entry di OB tanpa ada BOS/struktur pendukung.
• SL persis di tepi OB — sering kejemput, perlu buffer.
• Menganggap FVG pasti diisi. Kadang harga langsung jalan dan tidak kembali.

7) DI APLIKASI INI
Mesin sengaja memakai zona base (beberapa candle), bukan OB satu candle, karena di emas OB tunggal terlalu sering berubah. Zona yang dipakai tetap harus searah bias D1/H4 dan lolos kelas jarak (LOW ≤16 pip, MID ≤30 pip).

Kondisi sekarang: bias D1 ${c.bias && c.bias.d1 ? c.bias.d1 : 'belum terbentuk'}, H4 ${c.bias && c.bias.h4 ? c.bias.h4 : 'belum terbentuk'}, tren M15 ${c.structure && c.structure.trend ? c.structure.trend : 'belum jelas'}.

OB dan FVG hanya menunjukkan tempat, bukan arah. Arah tetap dari struktur, dan ukuran posisi tetap dari risiko 1%.`,
      en: c => `ORDER BLOCKS & FVG (full)

1) ORDER BLOCK (OB)
An OB is the last opposite candle before a strong move.
• Bullish OB: the last down candle before a strong rally → buying area.
• Bearish OB: the last up candle before a strong drop → selling area.
How to mark: find an impulse of at least 1× H1 ATR (3–5 large candles), then take the opposite candle right before it.
Edges: the body (aggressive) or body + wick (conservative, safer because orders fill more often).

2) FVG — Fair Value Gap / imbalance
An FVG is the gap left by a fast move, because price travelled too quickly for anyone to transact there.
• Bullish FVG: the low of candle 3 is above the high of candle 1.
• Bearish FVG: the high of candle 3 is below the low of candle 1.
Price often returns to fill part of that gap before continuing. A fully filled gap loses its power.

3) OB vs FVG vs DEMAND/SUPPLY ZONE
• OB = a single candle.
• FVG = a gap between candles.
• Demand/supply zone = a multi-candle base area.
They often stack in the same place. If OB + FVG + an H4 zone line up, that is the best area. Alone, each one is only average.

4) HOW TO USE (IN ORDER)
1. Set the H4/D1 bias.
2. Wait for a BOS in that direction.
3. Mark the OB or FVG created by that BOS impulse.
4. Enter when price returns to it — limit, or wait for an M15 rejection candle.
5. SL beyond the OB/FVG plus a 0.3–0.5 ATR buffer. TP: next swing or opposing zone, minimum 1:2 R:R.

5) PRACTICAL RULES
• Use M15/H1. M1 gaps are almost always noise.
• Ignore FVGs that are already fully filled.
• Never trade an OB against the bias, however clean it looks.
• When OB and FVG overlap, use only the overlap — narrower means a closer SL.

6) COMMON MISTAKES
• Marking every gap until the chart is full of boxes.
• Entering an OB with no BOS behind it.
• Putting the SL exactly on the OB edge — it gets hunted, use a buffer.
• Assuming an FVG must be filled. Sometimes price just runs and never returns.

7) IN THIS APP
The engine deliberately uses base zones (several candles) instead of single-candle OBs, because on gold a lone OB reshuffles too easily. Any zone used must still agree with the D1/H4 bias and pass the distance class (LOW ≤16 pips, MID ≤30 pips).

Right now: D1 bias ${c.bias && c.bias.d1 ? c.bias.d1 : 'not formed'}, H4 ${c.bias && c.bias.h4 ? c.bias.h4 : 'not formed'}, M15 trend ${c.structure && c.structure.trend ? c.structure.trend : 'unclear'}.

OBs and FVGs show location, not direction. Direction still comes from structure, and size still comes from 1% risk.`
    },
    {
      tag: 'ob',
      k: ['cara nandain order block', 'cara menandai ob', 'ob valid', 'order block valid', 'how to mark order block', 'ob kuat'],
      id: () => `Ciri order block yang layak dipakai:
1. Ada dorongan keluar yang jelas — minimal 3 candle besar, menembus swing (BOS), tidak bolak-balik.
2. Candle OB-nya kecil dibanding dorongan sesudahnya. Kalau candle OB-nya lebih besar dari impulsnya, itu bukan OB, itu range.
3. Belum pernah dites ulang, atau baru sekali. OB yang sudah 3× dites sudah habis.
4. Searah bias H4/D1.
5. Lebarnya wajar: 5–25 pip emas. Kalau body-nya 60 pip, SL jadi terlalu jauh — pakai pertengahan atau abaikan.
6. Idealnya bertumpuk dengan FVG atau zona H4. Tumpukan = area yang dihormati banyak pelaku.
SL di balik OB + buffer. Kalau jarak dari entry ke OB saja sudah lebih dari 25 pip, cari area lain — R:R-nya sudah tidak masuk.`,
      en: () => `What makes an order block worth trading:
1. A clear departure — at least 3 large candles that break a swing (BOS), not back-and-forth.
2. The OB candle is small relative to the impulse. If the OB candle is bigger than the impulse, it is not an OB, it is a range.
3. Never retested, or tested once. An OB tested three times is spent.
4. Aligned with the H4/D1 bias.
5. Reasonable width: 5–25 pips on gold. If the body is 60 pips the SL gets too far — use the midpoint or skip it.
6. Ideally overlapping an FVG or an H4 zone. Stacked = an area many participants respect.
SL beyond the OB plus a buffer. If entry to OB alone is more than 25 pips, look elsewhere — the R:R no longer works.`
    },
    {
      tag: 'ob',
      k: ['fvg terisi', 'imbalance terisi', 'gap ketutup', 'fvg gagal', 'fvg penuh', 'fvg filled', 'gap fill', 'terisi', 'sudah terisi', 'filled'],
      id: () => `FVG terisi — apa artinya:
• Terisi sebagian: celah mulai ditutup, area masih bisa dipakai, tapi makin dalam terisi makin lemah.
• Terisi penuh (50% ke atas biasanya cukup): tenaga celah habis. Jangan dipakai lagi sebagai alasan entry.
• FVG yang tidak pernah terisi justru tanda dorongan sangat kuat — harga langsung lanjut. Ini juga informasi: tren sedang sehat.
• Kalau harga masuk FVG lalu berhenti dan balik dengan candle besar, itu reaksi terbaik. Kalau harga masuk dan diam saja (konsolidasi di dalam celah), lebih baik tunggu.
Praktisnya: pakai FVG paling muda (paling baru) dan paling dekat harga, searah bias. FVG lama yang sudah terisi setengah, abaikan saja — masih banyak area lain.`,
      en: () => `What a filled FVG means:
• Partially filled: the gap is being closed; it is still usable but weaker the deeper it fills.
• Fully filled (usually 50% counts): the gap is spent. Do not use it as an entry reason any more.
• An FVG that never fills is a sign of a very strong move — price just kept going. That is information too: the trend is healthy.
• If price enters the FVG, stops and reverses with a large candle, that is the best reaction. If price enters and just sits there (consolidating inside the gap), better to wait.
Practical: use the youngest FVG, closest to price, aligned with the bias. Older half-filled gaps are not worth your attention — there are always other areas.`
    },
    /* ---------- E. CARA BACA BERITA EKONOMI ---------- */
    {
      tag: 'berita',
      k: ['cara baca berita', 'baca berita ekonomi', 'berita ekonomi', 'economic calendar', 'kalender ekonomi',
          'cara baca kalender', 'high impact', 'impact tinggi', 'cara main berita', 'news trading', 'nfp', 'cpi', 'fomc',
          'non farm', 'suku bunga', 'how to read news', 'economic news'],
      id: () => `CARA BACA BERITA EKONOMI (lengkap)

1) TIGA KOLOM YANG PENTING
• Waktu — dalam WIB. Ini yang paling sering diabaikan.
• Mata uang / negara — untuk emas, yang paling berpengaruh adalah data Amerika (USD).
• Impact — high / medium / low. Hanya high yang wajib dihindari.

2) DATA YANG PALING MENGGUNCANG EMAS
• NFP (Non-Farm Payroll) — Jumat pertama tiap bulan, sekitar 20.30 WIB. Paling besar efeknya.
• CPI (inflasi) — bulanan, sekitar 20.30 WIB. Menentukan ekspektasi suku bunga.
• FOMC (rapat The Fed) — 8 kali setahun, keputusan sekitar 01.00–02.00 WIB, disusul konferensi pers 30 menit kemudian.
• PPI, retail sales, unemployment claims (tiap Kamis), dan pidato pejabat The Fed.
Sisanya (medium/low) biasanya hanya noise beberapa puluh pip.

3) CARA MEMBACA ANGKA
Yang menggerakkan pasar adalah selisih antara ACTUAL dan FORECAST, bukan angka besarnya.
• Data AS lebih kuat dari perkiraan → dolar cenderung naik → emas cenderung turun.
• Data AS lebih lemah dari perkiraan → dolar cenderung turun → emas cenderung naik.
Tapi ini kecenderungan, bukan hukum. Kadang pasar sudah "priced in" lalu berbalik arah. Jangan tebak arah saat rilis.

4) ATURAN MAIN YANG AMAN
• Jangan buka posisi baru 15 menit sebelum sampai 15 menit sesudah rilis high impact.
• Spread bisa melebar dari 20 poin jadi 200+ poin. Entry saat spread lebar = langsung minus.
• SL bisa kena slippage: terisi jauh dari harga yang kamu set.
• Kalau sudah punya posisi terbuka: kecilkan lot, atau tutup sebelum rilis. Jangan berharap hoki.
• Jangan pasang SL terlalu rapat sebelum berita — hampir pasti kejemput oleh bayangan (wick).

5) CARA MEMAKAI UNTUK TRADING (BUKAN UNTUK ENTRY)
• Tandai jam berita di kalender sebagai "zona terlarang".
• Setelah berita besar, tunggu 30–60 menit sampai spread normal dan arah jelas. Sering muncul setup bagus dari level yang ditinggalkan berita.
• Hari dengan 3+ berita high impact: kecilkan target, atau tidak trading sama sekali.

6) MITOS YANG MAHAL
• "Berita bagus pasti emas naik." Tidak selalu — reaksi bisa dua arah dalam 5 menit.
• "Trading berita cepat kaya." Yang terjadi biasanya slippage dan spread lebar.
• "Sudah tahu hasilnya sebelum rilis." Tidak ada yang tahu; yang mengaku tahu sedang menjual sesuatu.

7) DI APLIKASI INI
Panel High Impact menampilkan jadwal rilis minggu berjalan, dari sumber kalender ekonomi lewat proxy (tanpa membuka kunci API). Jam ditampilkan dalam WIB supaya tidak perlu dihitung manual.

Berita bukan alat entry. Fungsinya menghindari jam berbahaya dan memahami kenapa harga bergerak aneh. Risiko tetap diatur lewat SL dan ukuran lot.`,
      en: () => `HOW TO READ ECONOMIC NEWS (full)

1) THE THREE COLUMNS THAT MATTER
• Time — in your local session hours. This is the most ignored one.
• Currency / country — for gold, US data matters most (USD).
• Impact — high / medium / low. Only high needs to be avoided.

2) DATA THAT MOVES GOLD THE MOST
• NFP (Non-Farm Payrolls) — first Friday of the month, around 13:30 GMT. Largest effect.
• CPI (inflation) — monthly, around 13:30 GMT. Drives rate expectations.
• FOMC (Fed meeting) — 8 times a year, decision around 18:00–19:00 GMT, press conference 30 minutes later.
• PPI, retail sales, weekly jobless claims (Thursdays), and Fed speeches.
Everything else (medium/low) is usually a few dozen pips of noise.

3) READING THE NUMBERS
What moves price is the difference between ACTUAL and FORECAST, not the headline number.
• US data stronger than expected → dollar tends to rise → gold tends to fall.
• US data weaker than expected → dollar tends to fall → gold tends to rise.
But that is a tendency, not a law. Sometimes the market already priced it in and reverses. Do not guess direction at the release.

4) SAFE RULES
• No new positions from 15 minutes before to 15 minutes after a high-impact release.
• Spread can widen from 20 points to 200+. Entering on a wide spread means starting in the red.
• Your SL can suffer slippage: filled far from the level you set.
• If you already hold a position: cut size, or close before the release. Do not rely on luck.
• Do not set a tight SL into news — it almost always gets wicked out.

5) USING IT FOR TRADING (NOT FOR ENTRIES)
• Mark news times as a "no-trade zone".
• After a big release, wait 30–60 minutes until spreads normalise and direction is clear. Good setups often appear from the level news left behind.
• Days with 3+ high-impact releases: smaller targets, or no trading at all.

6) EXPENSIVE MYTHS
• "Good news means gold goes up." Not always — the reaction can go both ways within 5 minutes.
• "News trading gets you rich fast." What usually happens is slippage and wide spreads.
• "I know the result before the release." Nobody does; anyone claiming so is selling something.

7) IN THIS APP
The High Impact panel lists this week's releases, pulled from an economic calendar through a proxy (no API key exposed). Times are shown in local WIB so you do not have to convert manually.

News is not an entry tool. Its job is to keep you out of dangerous hours and explain why price behaves strangely. Risk is still controlled with the SL and position size.`
    },
    {
      tag: 'berita',
      k: ['spread melebar', 'kenapa spread lebar', 'spread berita', 'slippage berita', 'kenapa harga lompat', 'harga lompat saat berita'],
      id: () => `Kenapa harga melompat dan spread melebar saat berita:
Saat data rilis, semua pelaku pasar bereaksi di detik yang sama. Likuiditas menipis, market maker melebarkan spread untuk melindungi diri. Hasilnya:
• Spread dari 20 poin bisa jadi 200–500 poin dalam hitungan detik.
• Order market terisi jauh dari harga yang kamu lihat (slippage).
• SL bisa terisi di harga yang tidak pernah muncul di chart.
• Kadang harga melompat ke dua arah dalam 1–2 menit, menyapu SL di kedua sisi, baru bergerak benar.
Yang bisa dilakukan:
1. Jangan entry 15 menit sebelum/sesudah rilis high impact.
2. Pakai limit order, bukan market, kalau tetap ingin masuk.
3. Jangan pasang SL terlalu rapat sebelum berita.
4. Kalau sudah punya posisi dan tidak yakin, tutup sebagian.
Ini bukan kesalahan broker — ini kondisi pasar. Yang bisa diatur hanya kapan kamu ikut bermain.`,
      en: () => `Why price jumps and spreads widen around news:
At the release, everyone reacts in the same second. Liquidity thins out and market makers widen spreads to protect themselves. The result:
• Spread can go from 20 points to 200–500 within seconds.
• Market orders fill far from the price you see (slippage).
• Your SL can fill at a price that never appeared on the chart.
• Price sometimes spikes both ways within 1–2 minutes, taking out stops on both sides, then moves for real.
What you can do:
1. No entries 15 minutes before or after a high-impact release.
2. Use limit orders, not market orders, if you insist on trading it.
3. Do not set a tight SL before news.
4. If you hold a position and are unsure, close part of it.
This is not a broker fault — it is market conditions. The only thing you control is when you participate.`
    },
    /* ---------- F. PANDUAN PEMULA 30 HARI ---------- */
    {
      tag: 'pemula',
      k: ['panduan pemula', '30 hari', 'belajar dari nol', 'pemula banget', 'cara belajar trading', 'mulai dari mana',
          'roadmap', 'kurikulum', 'belajar trading', 'beginner guide', '30 day', 'belajar dari awal'],
      id: () => `PANDUAN PEMULA 30 HARI (lengkap)

MINGGU 1 — KENAL ALATNYA
• Hari 1–2: pahami layar aplikasi: harga, feed, sinyal, zona, panel statistik. Belum trading.
• Hari 3–4: belajar candle: body, wick, dan arti candle besar vs kecil.
• Hari 5–7: belajar time frame. Arah dari H4/D1, entry dari M15. Satu pair: XAUUSD.
Target minggu 1: bisa menjelaskan kenapa sebuah sinyal terbit atau ditahan.

MINGGU 2 — STRUKTUR & ZONA
• Hari 8–10: swing high/low, BOS, CHoCH. Tandai 20 contoh di chart.
• Hari 11–13: zona demand/supply: cara menandai, syarat layak, fresh vs tested.
• Hari 14: gabungkan — cari satu setup lengkap: bias → BOS → zona → entry → SL → TP.
Target minggu 2: 10 setup ditandai di chart, belum perlu entry.

MINGGU 3 — RISIKO (PALING PENTING)
• Hari 15–16: pip, nilai per lot, rumus lot. Hitung manual 5 contoh sampai hafal.
• Hari 17–18: risiko 1%, batas harian 4L atau −50 pip, R:R minimal 1:2.
• Hari 19–21: mulai demo. Maksimal 2 trade per hari, lot 0,01, SL wajib. Catat semuanya.
Target minggu 3: 15 trade demo dengan SL selalu terpasang dan tidak pernah digeser.

MINGGU 4 — DISIPLIN & EVALUASI
• Hari 22–24: lanjut demo, target 50 trade total. Fokus pada proses, bukan hasil.
• Hari 25–26: review 20 trade pertama: berapa yang sesuai rencana? Berapa yang emosional?
• Hari 27–28: kenali pola diri: jam paling sering kena SL, jam paling sering overtrading.
• Hari 29–30: tulis aturan pribadi (maks trade/hari, jam trading, kapan berhenti). Baru pertimbangkan akun riil kecil dengan 0,01 lot.

CHECKLIST HARIAN
1. Cek jam berita high impact.
2. Tentukan bias H4/D1.
3. Tunggu sinyal/zona — jangan memaksa.
4. Tulis SL, TP, lot sebelum entry.
5. Setelah 2 SL atau 4 loss: berhenti.

YANG TIDAK BOLEH DILAKUKAN DI 30 HARI INI
• Akun riil besar. • Tanpa SL. • Ganti-ganti strategi tiap 3 hari. • Mengejar balik kerugian.
• Menambah lot setelah profit sekali.

Jujur soal hasil: 30 hari cukup untuk punya kebiasaan dan pemahaman dasar, bukan untuk konsisten profit. Yang membedakan yang bertahan dan tidak adalah disiplin risiko, bukan kecepatan.`,
      en: () => `BEGINNER GUIDE — 30 DAYS (full)

WEEK 1 — LEARN THE TOOLS
• Day 1–2: understand the app: price, feed, signal card, zones, stats panel. No trading yet.
• Day 3–4: learn candles: body, wick, and what big vs small candles mean.
• Day 5–7: learn timeframes. Direction from H4/D1, entries from M15. One pair: XAUUSD.
Week 1 goal: explain why a signal fired or was held.

WEEK 2 — STRUCTURE & ZONES
• Day 8–10: swing highs/lows, BOS, CHoCH. Mark 20 examples on a chart.
• Day 11–13: demand/supply zones: how to mark, quality rules, fresh vs tested.
• Day 14: combine — build one full setup: bias → BOS → zone → entry → SL → TP.
Week 2 goal: 10 setups marked on the chart, no entries needed yet.

WEEK 3 — RISK (THE MOST IMPORTANT)
• Day 15–16: pips, value per lot, the lot formula. Calculate 5 examples by hand until it is automatic.
• Day 17–18: 1% risk, daily limit of 4 losses or −50 pips, minimum 1:2 R:R.
• Day 19–21: start demo. Maximum 2 trades a day, 0.01 lot, SL mandatory. Log everything.
Week 3 goal: 15 demo trades with the SL always placed and never moved.

WEEK 4 — DISCIPLINE & REVIEW
• Day 22–24: keep going, aim for 50 demo trades. Focus on process, not results.
• Day 25–26: review the first 20 trades: how many followed the plan? How many were emotional?
• Day 27–28: find your patterns: which hour do you get stopped most, when do you overtrade.
• Day 29–30: write your personal rules (max trades/day, trading hours, when to stop). Only then consider a small live account at 0.01 lot.

DAILY CHECKLIST
1. Check high-impact news times.
2. Set the H4/D1 bias.
3. Wait for a signal/zone — do not force it.
4. Write SL, TP, lot before entering.
5. After 2 stop losses or 4 losses: stop.

WHAT YOU MUST NOT DO IN THESE 30 DAYS
• A large live account. • Trading without an SL. • Changing strategy every 3 days.
• Chasing losses back. • Increasing lot size after one good win.

Honest expectation: 30 days builds habits and basic understanding, not consistent profit. What separates survivors is risk discipline, not speed.`
    },
    {
      tag: 'pemula',
      k: ['berapa lama belajar', 'kapan bisa profit', 'kapan siap akun riil', 'siap akun real', 'kapan pindah ke real', 'how long to learn', 'ready for live', 'live account', 'when am i ready', 'go live', 'real account', 'ready to trade'],
      id: () => `Berapa lama sampai "bisa"? Patokan yang jujur:
• 1–3 bulan demo: cukup untuk paham alat, struktur, dan kebiasaan mencatat.
• 50 trade tercatat: ini angka minimum untuk tahu apakah kamu punya proses, bukan cuma hoki.
• 3 bulan konsisten dengan risiko 1%: baru pertimbangkan akun riil kecil.
Tanda kamu belum siap akun riil:
• Masih sering geser SL.
• Lot berubah-ubah tanpa alasan.
• Ada hari dengan 6+ trade.
• Belum pernah review jurnal.
• Masih merasa harus "balikin" kerugian hari itu.
Uang yang dipakai: hanya uang yang kalau hilang tidak mengubah hidupmu bulan ini. Mulai 0,01 lot — bukan untuk mencari uang, tapi untuk melatih eksekusi dengan uang nyata.
Tidak ada angka pasti, karena yang menentukan bukan waktu tapi perilaku. Ada yang butuh 6 bulan, ada yang 2 tahun. Yang jelas: makin cepat kamu menerima bahwa kerugian itu bagian dari biaya, makin cepat prosesnya.`,
      en: () => `How long until you are "good"? An honest benchmark:
• 1–3 months of demo: enough to learn the tools, structure, and the logging habit.
• 50 logged trades: the minimum sample to know whether you have a process or just luck.
• 3 consistent months at 1% risk: only then consider a small live account.
Signs you are not ready for live money:
• You still move the SL.
• Lot size changes with no reason.
• You have days with 6+ trades.
• You have never reviewed your journal.
• You still feel you must "make back" today's loss.
The money: only money whose loss would not change your life this month. Start at 0.01 lot — not to earn, but to practise execution with real money.
There is no fixed number, because behaviour decides, not time. Some need 6 months, some 2 years. What is certain: the sooner you accept losses as a cost of doing business, the faster the progress.`
    },
  ];
  function localModuleAnswer(q, c) {
    let best = null, bestScore = 0;
    for (const topic of LOCAL_MODULES) {
      for (const key of topic.k) {
        const hit = kbHit(q, key);
        if (hit && key.length > bestScore) { bestScore = key.length; best = topic; }
      }
    }
    if (!best) return null;
    const val = locale === 'id' ? best.id : best.en;
    return typeof val === 'function' ? val(c || {}) : val;
  }

  function localAnswer(raw) {
    const id = locale === 'id';
    const q = cleanQuery(raw);
    const c = aiContext();
    const has = (...words) => words.some(w => q.includes(w));
    const money = v => Number.isFinite(Number(v)) ? Number(v).toFixed(2) : '—';
    const sig = c.signal;
    const blocker = c.whyNoSignal || '';

    if (has('halo', 'hai', 'hello', 'kabar', 'assalam', 'pagi', 'siang', 'malam') && q.length < 40) {
      return id
        ? `Halo juga! Aku di sini untuk menjelaskan sinyal, zona, struktur, dan cara atur risiko. Semua jalan gratis dan tanpa internet. Mau tanya apa?`
        : `Hello! I am here to explain signals, zones, structure, and risk management. It all runs free and offline. What would you like to ask?`;
    }
    if (has('harga', 'price', 'berapa sekarang') && !has('lot') && !has('ramal', 'naik', 'turun', 'prediksi', 'forecast')) {
      return id
        ? `Harga XAUUSD di feed sekarang ${money(c.price)}. Ini harga mid dari feed eksternal, bukan harga eksekusi JustMarkets — cek MT5 sebelum entry.`
        : `XAUUSD on the feed is ${money(c.price)}. That is the mid price from an external feed, not a JustMarkets execution quote — check MT5 before entering.`;
    }
    if (has('ramal', 'prediksi', 'besok', 'naik atau turun', 'akan naik', 'akan turun', 'forecast', 'predict', 'tomorrow')) {
      return id
        ? 'Aku tidak bisa meramal arah harga — tidak ada yang bisa, dan yang mengaku bisa sebaiknya jangan dipercaya. Yang bisa diatur: titik batal (SL), ukuran lot, dan berapa kali boleh salah per hari. Di aplikasi ini maksimal 2 SL per hari, lalu berhenti.'
        : 'I cannot predict price direction — nobody can, and anyone claiming to should not be trusted. What you can control: your invalidation point (SL), position size, and how many times you may be wrong per day. Here the limit is 2 SL per day, then it stops.';
    }
    if (has('kenapa sinyal', 'alasan sinyal', 'why did the signal', 'why this signal', 'sinyal ini terbit', 'dasar sinyal', 'setup ini', 'sinyal kok', 'sinyal sekarang', 'sinyalnya')) {
      return sig
        ? (id
          ? `Sinyal ${sig.dir} terbit karena: ${sig.reason}\n\nEntry ${money(sig.entry)} · SL ${money(sig.sl)} · TP1 ${money(sig.tps && sig.tps[0])}.\nRisiko per 1 lot standar sekitar ${Math.round(Math.abs(sig.entry - sig.sl) / 0.1)} pip. Selalu pasang SL.`
          : `The ${sig.dir} signal fired because: ${sig.reason}\n\nEntry ${money(sig.entry)} · SL ${money(sig.sl)} · TP1 ${money(sig.tps && sig.tps[0])}.\nRisk per standard lot is about ${Math.round(Math.abs(sig.entry - sig.sl) / 0.1)} pips. Always use the stop loss.`)
        : (id ? `Belum ada sinyal sekarang. ${localExplainBlocker(blocker) || 'Mesin menunggu setup yang layak.'}` : `No signal right now. ${localExplainBlocker(blocker) || 'The engine is waiting for a valid setup.'}`);
    }
    if (has('wait', 'menunggu', 'belum ada sinyal', 'kenapa kosong', 'why no signal', 'tidak muncul', 'jarang', 'kosong', 'gak ada', 'ga ada', 'nggak ada', 'gaada', 'sepi', 'kok gini')) {
      const why = localExplainBlocker(blocker);
      return id
        ? `Status sekarang: ${blocker || 'menunggu data feed'}.\n${why}\n\nKalau ingin lebih sering muncul, ganti mode sinyal ke "Sering" di kartu sinyal — tapi mutunya ikut turun.`
        : `Current status: ${blocker || 'waiting for feed data'}.\n${why}\n\nIf you want more signals, switch the signal mode to "Sering" (Frequent) — quality drops with it.`;
    }
    // Modul pelajaran: struktur, psikologi, manajemen risiko.
    const moduleAnswer = localModuleAnswer(q, c);
    if (moduleAnswer) return moduleAnswer;
    if (has('bos', 'choch', 'struktur', 'structure')) {
      return id
        ? `BOS (Break of Structure) = candle TUTUP melewati swing terakhir. Itu bukti arah sedang berjalan. CHoCH = kebalikannya: harga menembus balik pagar struktur, tanda arah lama lemah.\n\nSekarang: tren M15 ${c.structure.trend || 'belum jelas'}${c.structure.bos ? `, BOS terakhir ${c.structure.bos} di ${money(c.structure.bosLevel)}` : ', belum ada BOS'}.\nBias D1 ${c.bias.d1 || '—'} · H4 ${c.bias.h4 || '—'}.`
        : `BOS (Break of Structure) = a candle CLOSES beyond the last swing. It proves the direction is running. CHoCH is the opposite: price breaks back through the structural guard, a sign the old direction is weak.\n\nNow: M15 trend ${c.structure.trend || 'unclear'}${c.structure.bos ? `, last break ${c.structure.bos} at ${money(c.structure.bosLevel)}` : ', no break yet'}.\nD1 bias ${c.bias.d1 || '—'} · H4 ${c.bias.h4 || '—'}.`;
    }
    // Pertanyaan soal zona demand/supply → pelajaran lengkap.
    const zoneAnswer = localZoneAnswer(q);
    if (zoneAnswer) return zoneAnswer;
    if (has('zona', 'zone', 'demand', 'supply', 'mid risk', 'low risk', 'area', 'order block', ' ob ', 'snr', 'support', 'resist')) {
      const z = (c.zones || []).slice(0, 3).map(x => `${x.type === 'demand' ? (id ? 'demand' : 'demand') : 'supply'} ${money(x.bottom)}–${money(x.top)}${x.grade ? ` (${x.grade})` : ''}`).join('; ');
      return id
        ? `Zona terdekat sekarang: ${z || 'belum terdeteksi'}.\n\nZona = area asal pergerakan besar. demand = area beli, supply = area jual. Mutu dinilai dari ketebalannya: LOW RISK paling tipis (≤16 pip), MID RISK ≤30 pip. Zona hanya dipakai sekali-retest; kalau sudah ditembus atau dipakai dua kali, dianggap mati.`
        : `Nearest zones now: ${z || 'none detected'}.\n\nA zone is where a big move started. demand = buying area, supply = selling area. Quality is graded by thickness: LOW RISK is thinnest (≤16 pips), MID RISK ≤30 pips. A zone is only used once; if it is broken or used twice it is considered dead.`;
    }
    if (has('lot', 'volume', 'position size', 'ukuran posisi', 'money management', 'manajemen risiko', 'modal', 'uang', 'duit', 'berapa banyak', 'aman berapa')) {
      // Kalau member menyebut modalnya, pakai angka itu (bukan contoh $500).
      const equityMatch = q.replace(/\./g, '').match(/(\d{2,7})\s*(?:dolar|dollar|usd|\$)?/);
      const equity = equityMatch ? Number(equityMatch[1]) : null;
      if (equity && equity >= 10 && equity <= 200000) {
        const risk = Math.max(0.5, equity * 0.01);
        const slPips = sig ? Math.round(Math.abs(sig.entry - sig.sl) / 0.1) : 30;
        const slDollars = slPips * 0.1;
        const perLot = slDollars * 100;
        const lot = Math.max(0.01, Math.floor((risk / perLot) * 100) / 100);
        return id
          ? `Modal $${equity}, risiko 1% = $${risk.toFixed(2)}. SL ${slPips} pip = ${slDollars.toFixed(2)} dolar pergerakan, dan 1 lot standar bernilai $${perLot.toFixed(0)} untuk jarak itu.\n\nLot aman ≈ ${lot.toFixed(2)} (bulatkan ke bawah, misal 0.0${Math.max(1, Math.floor(lot * 100))}).\n\nKalau masih ragu, mulai 0.01 lot. Yang penting SL-nya tetap dipasang.`
          : `With $${equity} equity, 1% risk = $${risk.toFixed(2)}. A ${slPips}-pip SL is a ${slDollars.toFixed(2)} dollar move, and one standard lot is worth $${perLot.toFixed(0)} for that distance.\n\nSafe lot ≈ ${lot.toFixed(2)} (round down).\n\nIf unsure, start with 0.01 lot. The stop loss still matters most.`;
      }
      return id
        ? `Rumus lot aman:\nlot = (ekuitas × %risiko) ÷ (jarak SL dalam dolar × nilai per dolar)\n\nContoh: ekuitas $500, risiko 1% = $5. SL 30 pip = 3,00 dolar pada XAUUSD. Nilai 1 lot standar = $100 per 1,00 pergerakan harga. Jadi 3,00 × 100 = $300 per lot → lot = 5 ÷ 300 = 0,016 ≈ 0,02 lot.\n\nKalau bingung, pakai 0,01 lot dulu. Lebih baik kecil dan selamat daripada besar dan hilang.`
        : `Safe lot formula:\nlot = (equity × %risk) ÷ (SL distance in dollars × value per dollar)\n\nExample: $500 equity, 1% risk = $5. A 30-pip SL = 3.00 dollars on XAUUSD. One standard lot is worth $100 per 1.00 move, so 3.00 × 100 = $300 per lot → lot = 5 ÷ 300 = 0.016 ≈ 0.02 lot.\n\nWhen in doubt, use 0.01 lot. Small and alive beats big and gone.`;
    }
    // Pertanyaan seputar trading pada umumnya → bank pengetahuan lokal lokal.
    // Ditaruh sebelum cabang umum supaya "kenapa SL kena terus" dapat jawaban
    // penyebab, bukan penjelasan dasar SL.
    if (!has('siapa kamu', 'who are you', 'kamu ai', 'ini ai', 'are you a bot') && !/kamu (ai|bot|robot)/.test(q)) {
      const kbAnswer = localKbAnswer(q);
      if (kbAnswer) return kbAnswer;
    }
    if (has('sl', 'stop loss', 'tp', 'target', 'rr', 'r:r', 'risk reward')) {
      return id
        ? `SL = titik kamu salah, dipasang SEBELUM entry. TP = target ambil untung. R:R 1:1 artinya risiko sama dengan potensi untung — di aplikasi ini TP1 selalu 1× jarak SL, TP5 5×.\n\nContoh nyata dari sinyal terakhir: entry ${sig ? money(sig.entry) : '—'}, SL ${sig ? money(sig.sl) : '—'} → jaraknya ${sig ? Math.round(Math.abs(sig.entry - sig.sl) / 0.1) : '—'} pip. TP1 otomatis sejauh itu juga.`
        : `SL is your point of being wrong, set BEFORE entry. TP is the profit target. R:R 1:1 means risk equals reward — here TP1 is always 1× the SL distance, TP5 is 5×.\n\nFrom the last signal: entry ${sig ? money(sig.entry) : '—'}, SL ${sig ? money(sig.sl) : '—'} → ${sig ? Math.round(Math.abs(sig.entry - sig.sl) / 0.1) : '—'} pips apart. TP1 is placed the same distance away.`;
    }
    if (has('statistik', 'hasil', 'win rate', 'berapa sinyal', 'stats', 'profit', 'loss', 'rugi', 'untung') || /\bwr\b/.test(q)) {
      const st = c.stats || {};
      return id
        ? `Di perangkat ini: ${st.closed || 0} sinyal tertutup, ${st.wins || 0} menang, ${st.losses || 0} kalah, total ${st.pips || 0} pip.\n\nCatatan: ini catatan di HP ini saja, bukan rekening JustMarkets dan bukan jaminan hasil ke depan.`
        : `On this device: ${st.closed || 0} closed signals, ${st.wins || 0} won, ${st.losses || 0} lost, ${st.pips || 0} pips total.\n\nNote: this is this phone's record only, not your JustMarkets account and not a promise of future results.`;
    }
    if (has('daftar', 'register', 'login', 'masuk', 'password', 'sandi', 'akun', 'deposit', 'withdraw', 'penarikan', 'id justmarkets') || /\bwd\b/.test(q)) {
      return id
        ? 'Untuk akun: daftar pakai email aktif + ID JustMarkets (nomor akun MT5, bukan password) + sandi buatan sendiri. Setelah itu tunggu admin menyetujui; dashboard baru terbuka setelah disetujui.\n\nLupa sandi, deposit, penarikan, atau ganti ID → hubungi admin. Aku tidak bisa mengubah data akun.'
        : 'For your account: register with an active email + JustMarkets ID (the MT5 account number, not a password) + your own password. Then wait for admin approval; the dashboard opens only after approval.\n\nForgot password, deposit, withdrawal, or ID change → contact the admin. I cannot change account data.';
    }
    if (has('siapa kamu', 'kamu ai', 'ini ai', 'robot', 'bot', 'who are you')) {
      return id
        ? 'Aku asisten di dalam aplikasi ini. Dua mode: **lokal (gratis)** yang menjawab dari data aplikasi tanpa internet biaya, dan mode AI daring kalau admin memasang kuncinya.\n\nAku tidak meramal harga. Aku bantu menjelaskan apa yang mesin lihat dan cara mengatur risiko.'
        : 'I am the assistant inside this app. Two modes: **local (free)**, answering from the app data with no cost, and an online AI mode if the admin installs a key.\n\nI do not predict price. I explain what the engine sees and how to manage risk.';
    }
    if (has('market', 'buka', 'tutup', 'jam', 'libur', 'weekend', 'sabtu', 'minggu')) {
      return id
        ? `Status feed sekarang: ${c.feed === 'open' ? 'market terbuka' : c.feed === 'closed' ? 'market tutup' : 'belum jelas'}. Sinyal hanya terbit saat market terbuka dan harga feed ≤60 detik.`
        : `Feed status now: ${c.feed === 'open' ? 'market open' : c.feed === 'closed' ? 'market closed' : 'unknown'}. Signals only fire while the market is open and the feed quote is ≤60 seconds old.`;
    }
    // Jawaban balik: teksnya diambil dari config.js (aiFallback) supaya pemilik
    // bisa mengganti sendiri tanpa menyentuh kode.
    const rawFallback = window.APP_CONFIG ? window.APP_CONFIG.aiFallback : '';
    const cfgFallback = (rawFallback && typeof rawFallback === 'object')
      ? String(rawFallback[locale] || rawFallback.id || '').trim()
      : String(rawFallback || '').trim();
    if (cfgFallback) return cfgFallback;
    return id
      ? 'Aku tidak tahu.\n\nCoba kata kunci: sinyal, zona, BOS, SL/TP, lot, statistik, akun.'
      : 'I do not know.\n\nTry a keyword: signal, zone, BOS, SL/TP, lot, stats, account.';
  }

  async function aiAsk(questionRaw) {
    const question = String(questionRaw || '').trim();
    if (!question || aiBusy) return;
    // Mode gratis (bawaan): jawab lokal tanpa jaringan. Tidak ada biaya sepeser pun.
    if (!aiRemoteEnabled()) {
      aiChip(question, 'user');
      const inputEl = $('aiInput'); if (inputEl) inputEl.value = '';
      setTimeout(() => aiChip(localAnswer(question), 'bot'), 260);
      aiSetStatus(locale === 'id' ? 'Mode lokal (gratis) · jawaban dari data aplikasi' : 'Local mode (free) · answers from app data');
      return;
    }
    const url = aiEndpoint();
    if (!url) { aiSetStatus(locale === 'id' ? 'Supabase belum dikonfigurasi.' : 'Supabase is not configured.', true); return; }
    aiBusy = true;
    const btn = $('aiSendBtn'); if (btn) { btn.disabled = true; btn.textContent = locale === 'id' ? '…' : '…'; }
    aiSetStatus(locale === 'id' ? 'Menunggu jawaban…' : 'Waiting for the answer…');
    aiChip(question, 'user');
    const input = $('aiInput'); if (input) input.value = '';
    const typing = aiChip(locale === 'id' ? 'mengetik…' : 'typing…', 'bot typing');
    try {
      const api = app();
      const sess = api && api.client ? (await api.client.auth.getSession()).data.session : null;
      const headers = { 'Content-Type': 'application/json' };
      if (sess && sess.access_token) headers.Authorization = 'Bearer ' + sess.access_token;
      const cfg = window.APP_CONFIG || {};
      if (cfg.supabaseAnonKey) headers.apikey = cfg.supabaseAnonKey;
      const res = await fetch(url, {
        method: 'POST', headers,
        body: JSON.stringify({ question, locale, context: aiContext(), history: aiHistory.slice(-6) }),
      });
      const data = await res.json().catch(() => ({}));
      typing.remove();
      if (res.status === 503 || data.code === 'ai_not_configured') {
        aiChip(locale === 'id'
          ? 'AI belum aktif. Admin perlu menyimpan AI_KEY di Supabase Secrets lalu deploy fungsi ai-helper.'
          : 'AI is not active. The admin must save AI_KEY in Supabase Secrets and deploy the ai-helper function.', 'err');
        aiSetStatus('', false);
        return;
      }
      if (!res.ok || !data.answer) throw new Error(data.error || ('HTTP ' + res.status));
      aiChip(String(data.answer), 'bot');
      aiHistory.push({ role: 'user', content: question }, { role: 'assistant', content: String(data.answer) });
      if (aiHistory.length > AI_LIMIT) aiHistory = aiHistory.slice(-AI_LIMIT);
      aiSetStatus('');
    } catch (error) {
      if (typing && typing.parentNode) typing.remove();
      const msg = String((error && error.message) || error);
      aiChip((locale === 'id' ? 'Gagal menghubungi AI: ' : 'Could not reach the AI: ') + msg, 'err');
      aiSetStatus(locale === 'id' ? 'Coba lagi sebentar lagi.' : 'Please try again in a moment.', true);
    } finally {
      aiBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = locale === 'id' ? 'Kirim' : 'Send'; }
    }
  }

  function bindAi() {
    const input = $('aiInput');
    if (input) input.placeholder = locale === 'id' ? 'Tulis pertanyaan…' : 'Type your question…';
    $('aiOpenBtn')?.addEventListener('click', aiOpen);
    $('aiCloseBtn')?.addEventListener('click', aiClose);
    $('aiModal')?.addEventListener('click', e => { if (e.target === $('aiModal')) aiClose(); });
    $('aiSendBtn')?.addEventListener('click', () => aiAsk($('aiInput')?.value));
    document.querySelectorAll('#aiLangSwitch [data-ai-lang]').forEach(b => b.addEventListener('click', () => setLocale(b.dataset.aiLang)));
    syncAiLanguage();
    $('aiInput')?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiAsk(e.target.value); }
    });
  }

  function bind() {
    $('profileBtn')?.addEventListener('click', openProfile);
    $('profileCloseBtn')?.addEventListener('click', closeProfile);
    $('profileCancelBtn')?.addEventListener('click', closeProfile);
    $('profileModal')?.addEventListener('click', e => { if (e.target.id === 'profileModal') closeProfile(); });
    $('profileSaveBtn')?.addEventListener('click', saveProfile);
    $('guideBtn')?.addEventListener('click', openGuide);
    $('langBtn')?.addEventListener('click', () => setLocale(locale === 'id' ? 'en' : 'id'));
    $('compactBtn')?.addEventListener('click', toggleCompact);
    $('textBtn')?.addEventListener('click', toggleTextSize);
    $('signalAlertsBtn')?.addEventListener('click', toggleSignalAlerts);
    $('copySignalBtn')?.addEventListener('click', copySignal);
    $('togglePasswordBtn')?.addEventListener('click', togglePasswordVisibility);
    $('rememberEmailInput')?.addEventListener('change', persistRememberedEmail);
    $('emailInput')?.addEventListener('input', () => { if ($('rememberEmailInput')?.checked) persistRememberedEmail(); });
    $('loginForm')?.addEventListener('submit', persistRememberedEmail);
    $('inviteForm')?.addEventListener('submit', inviteMember);
    $('reloadMembersBtn')?.addEventListener('click', loadMembers);
    $('createMemberBtn')?.addEventListener('click', createMemberDirect);
    $('genPasswordBtn')?.addEventListener('click', () => { const el = $('directPassword'); if (el) el.value = makeTempPassword(); });
    $('toggleRevokedBtn')?.addEventListener('click', () => { showRevoked = !showRevoked; renderMembers(); });
    const memberClickHandler = e => {
      const approve = e.target.closest('[data-id-approve]'); if (approve) { approveMemberId(approve.dataset.idApprove); return; }
      const reject = e.target.closest('[data-id-reject]'); if (reject) { rejectMemberId(reject.dataset.idReject); return; }
      const approveReg = e.target.closest('[data-approve-reg]');
      if (approveReg) { approveRegistration(approveReg.dataset.approveReg); return; }
      const rejectReg = e.target.closest('[data-reject-reg]');
      if (rejectReg) {
        const sure = window.confirm(locale === 'id'
          ? 'Tolak dan hapus pendaftaran ini? Akun loginnya dihapus, bukan hanya dinonaktifkan.'
          : 'Reject and delete this registration? The login account is removed, not just disabled.');
        if (sure) deleteMember(rejectReg.dataset.rejectReg);
        return;
      }
      const pw = e.target.closest('[data-setpw]');
      if (pw) { setMemberPassword(pw.dataset.setpw, pw.dataset.email); return; }
      const del = e.target.closest('[data-delete]');
      if (del) {
        const userId = del.dataset.delete;
        const sure = window.confirm(locale === 'id'
          ? 'Hapus akun ini permanen? Akun login Supabase dan datanya dihapus, bukan hanya dicabut. Emailnya bisa diundang lagi dari nol. Tindakan ini tidak bisa dibatalkan.'
          : 'Delete this account permanently? The Supabase login and its data are removed, not just disabled. The email can be invited again from scratch. This cannot be undone.');
        if (sure) deleteMember(userId);
        return;
      }
      const btn = e.target.closest('[data-active]');
      if (btn) {
        const next = btn.dataset.next === 'true';
        if (!next) {
          const sure = window.confirm(locale === 'id'
            ? 'Cabut akses anggota ini? Dashboard-nya akan terkunci (maksimal 5 menit setelah aplikasi dibuka atau disegarkan), dan login berikutnya ditolak sampai akses diberikan lagi.'
            : 'Revoke this member\'s access? Their dashboard will lock (within 5 minutes of the app being opened or refreshed) and the next sign-in will be refused until access is granted again.');
          if (!sure) return;
        }
        setMemberActive(btn.dataset.active, next);
      }
    };
    $('memberList')?.addEventListener('click', memberClickHandler);
    $('pendingQueue')?.addEventListener('click', memberClickHandler);
    $('memberList')?.addEventListener('change', e => {
      const select = e.target.closest('[data-role]'); if (select) { setMemberRole(select.dataset.role, select.value); return; }
      const planSel = e.target.closest('[data-plan]'); if (planSel) setMemberPlan(planSel.dataset.plan, planSel.value);
    });
    $('forgotPasswordBtn')?.addEventListener('click', requestPasswordReset);
    $('saveNewPasswordBtn')?.addEventListener('click', saveRecoveredPassword);
    $('cancelRecoveryBtn')?.addEventListener('click', cancelRecovery);
    initShare();
    bindAi();
    window.addEventListener('member-password-recovery', showRecovery);
    window.addEventListener('member-password-visibility-update', updatePasswordToggle);
    window.addEventListener('member-signal-transition', handleSignalTransition);
    window.addEventListener('member-auth-ready', async () => {
      syncSignalHistoryWithDashboard();
      if (loadingFeatures) return;
      loadingFeatures = true;
      try {
        await loadProfile();
        updateProfileBadge();
        if (profile?.role === 'admin') await loadMembers();
        else if ($('memberList')) $('memberList').innerHTML = '';
      } finally { loadingFeatures = false; }
    });
    window.addEventListener('member-auth-left', () => {
      profile = null; members = [];
      signalHistoryRows = []; signalHistoryOwner = null; signalHistoryCurrentState = null; renderSignalHistory(); $('signalToast')?.classList.add('hidden');
      closeProfile(); updateProfileBadge();
      if ($('memberList')) $('memberList').innerHTML = '';
    });
  }
  bind();
  restoreRememberedEmail();
  applyLocale();
  if (store.get('ppk-compact') === '1') document.body.classList.add('compact-mode');
  if (store.get('ppk-large-text') === '1') document.body.classList.add('text-large');
  // Re-apply accessibility tool labels after restoring saved preferences.
  if ($('textBtn')) $('textBtn').title = locale === 'id' ? (document.body.classList.contains('text-large') ? 'Gunakan ukuran teks normal' : 'Perbesar teks') : (document.body.classList.contains('text-large') ? 'Use normal text size' : 'Increase text size');
  registerWorker();
  if (window.memberPasswordRecovery) showRecovery();
  // Auth can already be resolved by the primary app before this enhancement file executes.
  if (app()?.session?.user && !window.memberPasswordRecovery) window.dispatchEvent(new Event('member-auth-ready'));
})();
