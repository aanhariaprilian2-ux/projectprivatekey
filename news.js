/* ProjectPrivateKey — News High Impact analyzer.
   Basis pengetahuan ekonomi + mesin keputusan untuk XAUUSD.
   Tanpa API berbayar: semua penjelasan & aturan disimpan di file ini. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const EN = () => document.documentElement.lang === 'en';
  const T = (id, en) => (EN() ? en : id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const E = (ev, k) => (EN() && ev.en && ev.en[k] ? ev.en[k] : ev[k]);
  const UNIT_EN = { 'ribu (k)': 'k', '% (m/m atau y/y)': '% (m/m or y/y)', '% (level suku bunga)': '% (policy rate)', '% (m/m)': '% (m/m)', 'indeks (50 = batas)': 'index (50 = threshold)', indeks: 'index', peristiwa: 'event' };
  const CONF = { 'Menunggu angka': 'Waiting for the figure', 'Sesuai perkiraan': 'In line with forecast', Tinggi: 'High', Sedang: 'Medium', Rendah: 'Low', Kondisional: 'Conditional' };
  const confTxt = (c) => (EN() ? (CONF[c] || c) : c);
  const unitOf = (ev) => (ev && ev.unit ? (EN() ? (UNIT_EN[ev.unit] || ev.unit) : ev.unit) : '');
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

  /* ------------------------------------------------------------------ basis data */
  // polarity: 'direct'  = angka lebih tinggi dari forecast → USD kuat → emas BEARISH
  //           'inverse' = angka lebih tinggi dari forecast → USD lemah → emas BULLISH
  //           'safehaven' = risiko/geopolitik → emas BULLISH apa pun angkanya
  const EVENTS = [
    {
      id: 'nfp', name: 'Nonfarm Payrolls (NFP)', short: 'NFP', country: 'US', impact: 'High', polarity: 'direct',
      aliases: ['nfp', 'nonfarm', 'non-farm', 'non farm payroll', 'payroll', 'nonfarm payrolls', 'data tenaga kerja'],
      unit: 'ribu (k)', typicalSurprise: 50, volatility: '150–300 pips', schedule: 'firstFriday',
      time: '20:30 WIB (Nov–Mar) · 19:30 WIB (Mar–Nov, ikut DST AS)',
      what: 'Jumlah lapangan kerja baru di Amerika Serikat di luar sektor pertanian, pemerintahan, rumah tangga, dan organisasi nirlaba.',
      why: 'Pasar tenaga kerja adalah salah satu dari dua mandat The Fed. NFP kuat → ekonomi dianggap sehat → peluang suku bunga tinggi lebih lama → imbal hasil US Treasury naik → biaya peluang memegang emas (yang tidak memberi bunga) meningkat → emas tertekan.',
      above: 'USD menguat, yield naik → emas cenderung TURUN (BEARISH).',
      below: 'USD melemah, yield turun → emas cenderung NAIK (BULLISH).',
      tip: 'Reaksi pertama 1–3 menit sering "whipsaw" karena revisi dua bulan sebelumnya ikut dirilis. Di bawah 0 (kontraksi) biasanya memicu lonjakan emas yang lebih besar.',
      en: { name: "Nonfarm Payrolls (NFP)", what: "New jobs created in the US outside farming, government, private households, and non-profits.", why: "The labour market is one of the Fed's two mandates. Strong NFP → the economy looks healthy → rates stay high longer → Treasury yields rise → the opportunity cost of holding non-yielding gold rises → gold is pressured.", above: "USD strengthens, yields rise → gold tends to FALL (BEARISH).", below: "USD weakens, yields fall → gold tends to RISE (BULLISH).", tip: "The first 1–3 minutes often whipsaw because two months of revisions land at once. A print below 0 (contraction) usually triggers a bigger gold spike.", time: "20:30 WIB (Nov–Mar) · 19:30 WIB (Mar–Nov, follows US DST)" },
    },
    {
      id: 'unemployment', name: 'Unemployment Rate', short: 'Unemployment', country: 'US', impact: 'High', polarity: 'inverse',
      aliases: ['unemployment', 'pengangguran', 'unemployment rate', 'tingkat pengangguran'],
      unit: '%', typicalSurprise: 0.1, volatility: '100–200 pips', schedule: 'withNfp',
      time: 'Rilis bersamaan dengan NFP',
      what: 'Persentase angkatan kerja yang sedang mencari pekerjaan tetapi belum mendapatkannya.',
      why: 'Kenaikan pengangguran melemahkan pasar tenaga kerja → The Fed lebih cenderung menurunkan suku bunga → yield turun → emas naik. Catatan: bila naik karena banyak orang keluar dari angkatan kerja, dampaknya bisa berbeda.',
      above: 'Pengangguran naik → USD melemah → emas cenderung NAIK (BULLISH).',
      below: 'Pengangguran turun → USD menguat → emas cenderung TURUN (BEARISH).',
      tip: 'Bandingkan dengan NFP: NFP kuat + pengangguran naik = sinyal campur, pasar biasanya mengikuti NFP lebih dulu lalu berbalik melihat unemployment.',
      en: { what: "Share of the labour force that is looking for work but has not found it.", why: "Rising unemployment weakens the labour market → the Fed leans towards cutting → yields fall → gold rises. Caveat: if it rises because people leave the labour force, the effect can differ.", above: "Unemployment rises → USD weakens → gold tends to RISE (BULLISH).", below: "Unemployment falls → USD strengthens → gold tends to FALL (BEARISH).", tip: "Compare with NFP: strong NFP + rising unemployment is a mixed signal; the market follows NFP first, then turns to unemployment.", time: "Released together with NFP" },
    },
    {
      id: 'adp', name: 'ADP Employment Change', short: 'ADP', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ['adp', 'adp employment', 'adp nonfarm'],
      unit: 'ribu (k)', typicalSurprise: 30, volatility: '60–120 pips', schedule: 'weeklyWed',
      time: '20:15 WIB (Rabu, dua hari sebelum NFP)',
      what: 'Perkiraan perubahan lapangan kerja swasta versi lembaga penggajian ADP.',
      why: 'Sering dipakai sebagai "pemanasan" sebelum NFP. Korelasinya dengan NFP tidak selalu tinggi, tetapi pasar tetap bereaksi.',
      above: 'USD menguat → emas cenderung TURUN (BEARISH).',
      below: 'USD melemah → emas cenderung NAIK (BULLISH).',
      tip: 'Dampaknya lebih kecil dari NFP; jangan mengambil posisi besar hanya dari ADP.',
      en: { what: "Private-sector job change as estimated by the ADP payroll firm.", why: "Often used as a warm-up before NFP. Its correlation with NFP is far from perfect, but the market still reacts.", above: "USD strengthens → gold tends to FALL (BEARISH).", below: "USD weakens → gold tends to RISE (BULLISH).", tip: "Smaller impact than NFP; do not take a big position on ADP alone.", time: "20:15 WIB (Wednesday, two days before NFP)" },
    },
    {
      id: 'cpi', name: 'Consumer Price Index (CPI)', short: 'CPI', country: 'US', impact: 'High', polarity: 'direct',
      aliases: ['cpi', 'inflasi', 'inflation', 'consumer price', 'consumer price index'],
      unit: '% (m/m atau y/y)', typicalSurprise: 0.2, volatility: '120–250 pips', schedule: 'monthly12',
      time: '20:30 WIB (Nov–Mar) · 19:30 WIB (Mar–Nov)',
      what: 'Perubahan harga barang dan jasa yang dibeli rumah tangga AS.',
      why: 'Inflasi lebih tinggi dari perkiraan → The Fed harus mempertahankan atau menaikkan suku bunga → yield naik → emas tertekan. Namun bila inflasi sudah sangat tinggi dan pasar mulai takut stagflasi, emas bisa naik sebagai pelindung nilai.',
      above: 'USD menguat, yield naik → emas cenderung TURUN (BEARISH).',
      below: 'Ekspektasi pemotongan suku bunga naik → emas cenderung NAIK (BULLISH).',
      tip: 'Core CPI (tanpa makanan & energi) biasanya lebih menggerakkan pasar daripada headline CPI.',
      en: { what: "Change in prices of goods and services bought by US households.", why: "Inflation above forecast → the Fed must hold or hike → yields rise → gold is pressured. But when inflation is already very high and stagflation fears build, gold can rise as a hedge.", above: "USD strengthens, yields rise → gold tends to FALL (BEARISH).", below: "Rate-cut expectations rise → gold tends to RISE (BULLISH).", tip: "Core CPI (ex food & energy) usually moves the market more than headline CPI.", time: "20:30 WIB (Nov–Mar) · 19:30 WIB (Mar–Nov)" },
    },
    {
      id: 'corecpi', name: 'Core CPI', short: 'Core CPI', country: 'US', impact: 'High', polarity: 'direct',
      aliases: ['core cpi', 'cpi inti', 'core inflation'],
      unit: '%', typicalSurprise: 0.2, volatility: '120–250 pips', schedule: 'monthly12',
      time: 'Rilis bersamaan dengan CPI',
      what: 'CPI tanpa komponen makanan dan energi yang mudah berubah.',
      why: 'Ini ukuran inflasi yang paling diperhatikan The Fed, sehingga lebih memengaruhi ekspektasi suku bunga.',
      above: 'USD menguat → emas cenderung TURUN (BEARISH).',
      below: 'USD melemah → emas cenderung NAIK (BULLISH).',
      tip: 'Bila Core CPI naik tetapi headline turun, biasanya emas tetap tertekan.',
      en: { what: "CPI excluding volatile food and energy components.", why: "This is the inflation gauge the Fed watches most closely, so it moves rate expectations more.", above: "USD strengthens → gold tends to FALL (BEARISH).", below: "USD weakens → gold tends to RISE (BULLISH).", tip: "If core CPI rises while headline falls, gold usually stays pressured.", time: "Released together with CPI" },
    },
    {
      id: 'ppi', name: 'Producer Price Index (PPI)', short: 'PPI', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ['ppi', 'producer price', 'harga produsen'],
      unit: '%', typicalSurprise: 0.3, volatility: '70–140 pips', schedule: 'monthly12',
      time: '20:30 WIB',
      what: 'Perubahan harga di tingkat produsen sebelum sampai ke konsumen.',
      why: 'PPI adalah "pendahulu" CPI. PPI panas memberi sinyal inflasi konsumen bisa ikut naik.',
      above: 'USD menguat → emas cenderung TURUN (BEARISH).',
      below: 'USD melemah → emas cenderung NAIK (BULLISH).',
      tip: 'Dampaknya lebih kecil dari CPI; lebih berguna sebagai konfirmasi arah.',
      en: { what: "Price changes at the producer level before goods reach consumers.", why: "PPI leads CPI. Hot PPI signals that consumer inflation may follow.", above: "USD strengthens → gold tends to FALL (BEARISH).", below: "USD weakens → gold tends to RISE (BULLISH).", tip: "Smaller impact than CPI; best used to confirm direction.", time: "20:30 WIB" },
    },
    {
      id: 'pce', name: 'PCE / Core PCE', short: 'PCE', country: 'US', impact: 'High', polarity: 'direct',
      aliases: ['pce', 'core pce', 'personal consumption'],
      unit: '%', typicalSurprise: 0.1, volatility: '100–200 pips', schedule: 'monthly12',
      time: '19:30 WIB',
      what: 'Indeks harga belanja konsumsi pribadi — ukuran inflasi resmi favorit The Fed.',
      why: 'Karena menjadi acuan utama The Fed, angka ini langsung menggeser ekspektasi suku bunga.',
      above: 'USD menguat → emas cenderung TURUN (BEARISH).',
      below: 'USD melemah → emas cenderung NAIK (BULLISH).',
      tip: 'Sering rilis akhir bulan (bukan awal), kerap "diabaikan" pasar padahal dampaknya besar.',
      en: { what: "Personal Consumption Expenditures price index — the Fed's preferred inflation measure.", why: "Because it is the Fed's main reference, it shifts rate expectations immediately.", above: "USD strengthens → gold tends to FALL (BEARISH).", below: "USD weakens → gold tends to RISE (BULLISH).", tip: "Usually released late in the month (not early); often under-watched even though the impact is large.", time: "19:30 WIB" },
    },
    {
      id: 'fomc', name: 'FOMC — Keputusan Suku Bunga The Fed', short: 'FOMC', country: 'US', impact: 'High', polarity: null,
      aliases: ['fomc', 'fed', 'the fed', 'suku bunga', 'rate decision', 'interest rate', 'keputusan suku bunga', 'federal reserve'],
      unit: '% (level suku bunga)', typicalSurprise: 0.25, volatility: '200–400 pips', schedule: 'eightPerYear',
      time: '01:00–02:00 WIB hari berikutnya (pengumuman, ikut DST AS) · konferensi pers 30 menit setelahnya',
      what: 'Rapat Komite Pasar Terbuka Federal yang menentukan level suku bunga AS.',
      why: 'Suku bunga adalah harga uang. Kenaikan suku bunga meningkatkan imbal hasil aset berbunga sehingga emas (tanpa bunga) menjadi kurang menarik; pemotongan melakukan sebaliknya.',
      above: 'Suku bunga NAIK / lebih hawkish → emas cenderung TURUN (BEARISH).',
      below: 'Suku bunga TURUN / lebih dovish → emas cenderung NAIK (BULLISH).',
      tip: 'Yang paling menggerakkan pasar sering bukan keputusannya, melainkan "dot plot" dan nada konferensi pers.',
      en: { name: "FOMC — Federal Reserve Rate Decision", what: "The Federal Open Market Committee meeting that sets the US policy rate.", why: "Rates are the price of money. Hikes lift yields on interest-bearing assets, making non-yielding gold less attractive; cuts do the opposite.", above: "Rates HIGHER / more hawkish → gold tends to FALL (BEARISH).", below: "Rates LOWER / more dovish → gold tends to RISE (BULLISH).", tip: "What moves the market most is often not the decision itself but the dot plot and the press-conference tone.", time: "01:00–02:00 WIB the next day (statement, follows US DST) · press conference 30 minutes later" },
    },
    {
      id: 'gdp', name: 'Gross Domestic Product (GDP)', short: 'GDP', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ['gdp', 'pertumbuhan ekonomi', 'gross domestic product'],
      unit: '% (annualized)', typicalSurprise: 0.3, volatility: '70–150 pips', schedule: 'quarterly',
      time: '19:30 / 20:30 WIB',
      what: 'Total nilai barang dan jasa yang dihasilkan ekonomi AS pada satu kuartal.',
      why: 'Pertumbuhan kuat → permintaan tinggi → inflasi dan suku bunga cenderung bertahan tinggi → emas tertekan.',
      above: 'USD menguat → emas cenderung TURUN (BEARISH).',
      below: 'USD melemah → emas cenderung NAIK (BULLISH).',
      tip: 'Revisi angka sebelumnya bisa mengubah reaksi pasar.',
      en: { what: "Total value of goods and services produced by the US economy in one quarter.", why: "Strong growth → high demand → inflation and rates stay high → gold is pressured.", above: "USD strengthens → gold tends to FALL (BEARISH).", below: "USD weakens → gold tends to RISE (BULLISH).", tip: "Revisions to the previous figure can flip the market reaction.", time: "19:30 / 20:30 WIB" },
    },
    {
      id: 'retail', name: 'Retail Sales', short: 'Retail Sales', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ['retail sales', 'penjualan ritel'],
      unit: '% (m/m)', typicalSurprise: 0.3, volatility: '60–130 pips', schedule: 'monthly12',
      time: '20:30 WIB',
      what: 'Perubahan nilai penjualan ritel di AS.',
      why: 'Konsumsi rumah tangga adalah ±70% ekonomi AS. Penjualan kuat menandakan ekonomi panas → yield naik → emas tertekan.',
      above: 'USD menguat → emas cenderung TURUN (BEARISH).',
      below: 'USD melemah → emas cenderung NAIK (BULLISH).',
      tip: 'Perhatikan "Core" retail sales yang tanpa kendaraan & BBM.',
      en: { what: "Change in the value of US retail sales.", why: "Household consumption is about 70% of the US economy. Strong sales signal a hot economy → yields rise → gold is pressured.", above: "USD strengthens → gold tends to FALL (BEARISH).", below: "USD weakens → gold tends to RISE (BULLISH).", tip: "Watch the \"Core\" retail sales figure, which excludes autos and fuel.", time: "20:30 WIB" },
    },
    {
      id: 'claims', name: 'Initial Jobless Claims', short: 'Jobless Claims', country: 'US', impact: 'Medium', polarity: 'inverse',
      aliases: ['jobless claims', 'initial claims', 'klaim pengangguran'],
      unit: 'ribu (k)', typicalSurprise: 10, volatility: '50–120 pips', schedule: 'weeklyThu',
      time: '19:30 / 20:30 WIB (setiap Kamis)',
      what: 'Jumlah klaim baru tunjangan pengangguran dalam sepekan.',
      why: 'Klaim naik = PHK meningkat = pasar tenaga kerja melemah → harapan pemotongan suku bunga → emas naik.',
      above: 'Klaim naik → USD melemah → emas cenderung NAIK (BULLISH).',
      below: 'Klaim turun → USD menguat → emas cenderung TURUN (BEARISH).',
      tip: 'Rilis mingguan, dampak per rilis kecil; besar hanya bila menyimpang jauh dari biasanya.',
      en: { what: "Number of new unemployment benefit claims filed in the past week.", why: "Rising claims = more layoffs = weaker labour market → hopes for rate cuts → gold rises.", above: "Claims rise → USD weakens → gold tends to RISE (BULLISH).", below: "Claims fall → USD strengthens → gold tends to FALL (BEARISH).", tip: "Weekly release; small impact per release and only large deviations matter.", time: "19:30 / 20:30 WIB (every Thursday)" },
    },
    {
      id: 'pmi', name: 'ISM Manufacturing / Services PMI', short: 'PMI', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ['pmi', 'ism manufacturing', 'manufacturing pmi', 'ism pmi', 'pmi manufaktur'],
      unit: 'indeks (50 = batas)', typicalSurprise: 1.5, volatility: '60–140 pips', schedule: 'monthly12',
      time: '21:00 WIB',
      what: 'Survei manajer pembelian tentang aktivitas sektor manufaktur dan jasa.',
      why: 'Angka di atas 50 berarti ekspansi. Ekspansi kuat menopang suku bunga tinggi sehingga emas tertekan.',
      above: 'Aktivitas menguat → USD menguat → emas cenderung TURUN (BEARISH).',
      below: 'Aktivitas melemah (di bawah 50) → USD melemah → emas cenderung NAIK (BULLISH).',
      tip: 'PMI jasa (Services) biasanya lebih berdampak karena porsinya lebih besar dalam ekonomi AS.',
      en: { what: "Purchasing managers survey on manufacturing and services activity.", why: "Above 50 means expansion. Strong expansion supports high rates, which pressures gold.", above: "Activity strengthens → USD strengthens → gold tends to FALL (BEARISH).", below: "Activity weakens (below 50) → USD weakens → gold tends to RISE (BULLISH).", tip: "Services PMI usually matters more because services dominate the US economy.", time: "21:00 WIB" },
    },
    {
      id: 'confidence', name: 'Consumer Confidence', short: 'Confidence', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ['consumer confidence', 'kepercayaan konsumen', 'michigan'],
      unit: 'indeks', typicalSurprise: 2, volatility: '50–120 pips', schedule: 'monthly12',
      time: '22:00 WIB',
      what: 'Survei kepercayaan rumah tangga terhadap ekonomi.',
      why: 'Kepercayaan tinggi → belanja tinggi → inflasi dan suku bunga bertahan tinggi → emas tertekan.',
      above: 'USD menguat → emas cenderung TURUN (BEARISH).',
      below: 'USD melemah → emas cenderung NAIK (BULLISH).',
      tip: 'Data "soft" seperti ini jarang mengubah arah besar, hanya menambah volatilitas.',
      en: { what: "Survey of household confidence in the economy.", why: "High confidence → high spending → inflation and rates stay high → gold is pressured.", above: "USD strengthens → gold tends to FALL (BEARISH).", below: "USD weakens → gold tends to RISE (BULLISH).", tip: "Soft data like this rarely changes the bigger trend; it mostly adds volatility.", time: "22:00 WIB" },
    },
    {
      id: 'geopolitik', name: 'Geopolitik — Perang, Tarif, Serangan', short: 'Geopolitik', country: 'Global', impact: 'High', polarity: 'safehaven',
      aliases: ['perang', 'war', 'tarif', 'tariff', 'geopolitik', 'geopolitical', 'serangan', 'konflik', 'sanksi', 'middle east', 'timur tengah', 'rusia', 'ukraina', 'israel', 'iran', 'china'],
      unit: 'peristiwa', typicalSurprise: null, volatility: '100–400+ pips (mengikuti eskalasi)', schedule: 'irregular',
      time: 'Kapan saja (mengikuti berita)',
      what: 'Konflik militer, perang dagang, sanksi, atau eskalasi politik besar.',
      why: 'Emas adalah aset lindung nilai. Ketika ketidakpastian melonjak, dana mengalir ke emas, obligasi negara aman, dan CHF/JPY.',
      above: 'Eskalasi → permintaan aset aman → emas NAIK (BULLISH).',
      below: 'De-eskalasi / gencatan senjata → emas TURUN (BEARISH).',
      tip: 'Pada berita geopolitik tidak ada angka forecast. Arah mengikuti eskalasi atau meredanya konflik, bukan data ekonomi.',
      en: { name: "Geopolitics — War, Tariffs, Attacks", what: "Military conflict, trade war, sanctions, or major political escalation.", why: "Gold is a hedge asset. When uncertainty spikes, money flows into gold, safe government bonds, and CHF/JPY.", above: "Escalation → safe-haven demand → gold RISES (BULLISH).", below: "De-escalation / ceasefire → gold FALLS (BEARISH).", tip: "Geopolitical news has no forecast figure. Direction follows escalation or de-escalation, not economic data.", time: "Any time (news driven)" },
    },
    {
      id: 'coreppi', name: 'Core PPI', short: 'Core PPI', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ["core ppi", "ppi inti", "core producer price"],
      unit: '%', typicalSurprise: 0.2, volatility: '60–120 pips', schedule: 'monthly12',
      time: "20:30 WIB (biasanya sehari setelah CPI)",
      what: "PPI tanpa komponen makanan dan energi yang harganya mudah berubah.",
      why: "Inti harga produsen lebih menggambarkan tekanan inflasi yang bertahan, sehingga lebih diperhatikan dibanding PPI headline.",
      above: "USD menguat → emas cenderung TURUN (BEARISH).",
      below: "USD melemah → emas cenderung NAIK (BULLISH).",
      tip: "Dampaknya sedang; lebih berguna sebagai konfirmasi arah setelah CPI.",
      en: { what: "PPI excluding food and energy components that move easily.", why: "Core producer prices better describe persistent inflation pressure, so they get more attention than headline PPI.", above: "USD strengthens → gold tends to FALL (BEARISH).", below: "USD weakens → gold tends to RISE (BULLISH).", tip: "Medium impact; most useful to confirm direction after CPI.", time: "20:30 WIB (usually the day after CPI)" }
    },
    {
      id: 'jolts', name: 'JOLTS — Lowongan Kerja', short: 'JOLTS', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ["jolts", "job openings", "lowongan kerja", "jolts job openings"],
      unit: 'juta (M)', typicalSurprise: 0.2, volatility: '50–120 pips', schedule: 'monthly12',
      time: "22:00 WIB (awal bulan, data bulan sebelumnya)",
      what: "Jumlah lowongan kerja yang terbuka di AS pada akhir bulan sebelumnya.",
      why: "Lowongan banyak = permintaan tenaga kerja masih panas → The Fed lebih lama menahan suku bunga tinggi → emas tertekan. Sebaliknya, lowongan turun tajam menandakan pasar kerja mendingin → emas diuntungkan.",
      above: "Lowongan lebih banyak → USD menguat → emas cenderung TURUN (BEARISH).",
      below: "Lowongan lebih sedikit → USD melemah → emas cenderung NAIK (BULLISH).",
      tip: "Data satu bulan ke belakang, jadi pasar sering mengabaikannya kecuali selisihnya besar.",
      en: { what: "Number of open job vacancies in the US at the end of the previous month.", why: "More openings = labour demand still hot → the Fed holds rates high longer → gold pressured. A sharp drop signals a cooling labour market → gold supported.", above: "More openings → USD strengthens → gold tends to FALL (BEARISH).", below: "Fewer openings → USD weakens → gold tends to RISE (BULLISH).", tip: "It is a month-lagged figure, so the market often ignores it unless the gap is large.", time: "22:00 WIB (early month, prior-month data)" }
    },
    {
      id: 'ismsvc', name: 'ISM Services PMI', short: 'ISM Services', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ["ism services", "ism services pmi", "services pmi", "pmi jasa", "ism jasa"],
      unit: 'indeks (50 = batas)', typicalSurprise: 1.5, volatility: '60–140 pips', schedule: 'monthly12',
      time: "22:00 WIB (beberapa hari setelah ISM Manufacturing)",
      what: "Survei manajer pembelian sektor jasa AS — sektor terbesar dalam ekonomi.",
      why: "Jasa mendominasi ekonomi AS. Angka di atas 50 berarti ekspansi; ekspansi kuat menopang suku bunga tinggi sehingga emas tertekan.",
      above: "Jasa menguat → USD menguat → emas cenderung TURUN (BEARISH).",
      below: "Jasa melemah (di bawah 50) → USD melemah → emas cenderung NAIK (BULLISH).",
      tip: "Sub-indeks \"prices paid\" sering lebih menggerakkan emas daripada angka utama.",
      en: { what: "Purchasing managers survey of the US services sector — the largest part of the economy.", why: "Services dominate the US economy. Above 50 means expansion; strong expansion supports high rates, which pressures gold.", above: "Services strengthen → USD strengthens → gold tends to FALL (BEARISH).", below: "Services weaken (below 50) → USD weakens → gold tends to RISE (BULLISH).", tip: "The \"prices paid\" sub-index often moves gold more than the headline number.", time: "22:00 WIB (a few days after ISM Manufacturing)" }
    },
    {
      id: 'leading', name: 'CB Leading Economic Index', short: 'Leading Index', country: 'US', impact: 'Medium', polarity: 'direct',
      aliases: ["leading index", "cb leading", "leading economic", "indeks leading"],
      unit: 'indeks', typicalSurprise: 0.2, volatility: '30–80 pips', schedule: 'monthly12',
      time: "22:00 WIB (sekitar akhir bulan)",
      what: "Indeks gabungan 10 indikator yang memperkirakan arah ekonomi AS beberapa bulan ke depan.",
      why: "Indeks naik menandakan ekonomi menguat → suku bunga bertahan tinggi → emas tertekan.",
      above: "Ekonomi diperkirakan menguat → emas cenderung TURUN (BEARISH).",
      below: "Ekonomi diperkirakan melemah → emas cenderung NAIK (BULLISH).",
      tip: "Dampaknya kecil; berguna untuk melihat arah tren, bukan untuk entry jangka pendek.",
      en: { what: "A composite of 10 indicators that anticipate the direction of the US economy over the coming months.", why: "A rising index signals a strengthening economy → rates stay high → gold pressured.", above: "Economy expected to strengthen → gold tends to FALL (BEARISH).", below: "Economy expected to weaken → gold tends to RISE (BULLISH).", tip: "Small impact; useful for trend context, not for short-term entries.", time: "22:00 WIB (around month end)" }
    },
    {
      id: 'powell', name: 'Pidato The Fed / Powell', short: 'Powell Speech', country: 'US', impact: 'High', polarity: 'direct',
      aliases: ["powell", "pidato fed", "fed speak", "pidato the fed", "fomc minutes", "notulen fomc", "jackson hole"],
      unit: 'nada bicara', typicalSurprise: null, volatility: '100–300 pips', schedule: 'irregular',
      time: "Kapan saja (mengikuti jadwal pidato / rilis notulen)",
      what: "Pernyataan Gubernur The Fed (Powell) atau pejabat Fed lain, termasuk notulen rapat FOMC.",
      why: "Tidak ada angka, yang dinilai adalah nada bicara. Nada hawkish (khawatir inflasi, enggan memotong suku bunga) menekan emas; nada dovish (siap memotong) mengangkat emas.",
      above: "Nada hawkish → USD menguat → emas cenderung TURUN (BEARISH).",
      below: "Nada dovish → USD melemah → emas cenderung NAIK (BULLISH).",
      tip: "Pasar sering bereaksi pada satu kalimat saja. Jangan entry tepat saat pidato mulai; tunggu 5–10 menit.",
      en: { what: "Remarks by the Fed Chair (Powell) or other Fed officials, including FOMC minutes.", why: "There is no figure — what matters is the tone. A hawkish tone (inflation worries, reluctance to cut) pressures gold; a dovish tone (ready to cut) lifts gold.", above: "Hawkish tone → USD strengthens → gold tends to FALL (BEARISH).", below: "Dovish tone → USD weakens → gold tends to RISE (BULLISH).", tip: "The market often reacts to a single sentence. Do not enter right as the speech starts; wait 5–10 minutes.", time: "Any time (per speech schedule / minutes release)" }
    }
  ];

  /* ------------------------------------------------------------------ parser */
  const MONTHS = {
    jan: 0, januari: 0, january: 0, feb: 1, februari: 1, february: 1, mar: 2, maret: 2, march: 2,
    apr: 3, april: 3, mei: 4, may: 4, jun: 5, juni: 5, june: 5, jul: 6, juli: 6, july: 6,
    agu: 7, agt: 7, agustus: 7, aug: 7, august: 7, sep: 8, sept: 8, september: 8,
    okt: 9, oktober: 9, oct: 9, october: 9, nov: 10, november: 10, des: 11, desember: 11, dec: 11, december: 11
  };

  function parseDate(text) {
    let m = text.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
    if (m) {
      const d = Number(m[1]), mo = Number(m[2]) - 1, y = Number(m[3]);
      if (mo >= 0 && mo <= 11 && d >= 1 && d <= 31) return new Date(y, mo, d);
    }
    m = text.match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    m = text.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
    if (m) {
      const key = m[2].toLowerCase().slice(0, 4);
      const mo = MONTHS[key] != null ? MONTHS[key] : MONTHS[m[2].toLowerCase().slice(0, 3)];
      if (mo != null) return new Date(Number(m[3]), mo, Number(m[1]));
    }
    m = text.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
    if (m) {
      const mo = MONTHS[m[1].toLowerCase().slice(0, 3)];
      if (mo != null) return new Date(Number(m[3]), mo, Number(m[2]));
    }
    return null;
  }

  function parseNumbers(text) {
    const res = { actual: null, forecast: null, previous: null };
    const pick = (re) => { const m = text.match(re); return m ? Number(m[1].replace(',', '.')) : null; };
    res.actual = pick(/(?:actual|aktual|hasil|realisasi|rilis)\D{0,12}(-?\d+(?:[.,]\d+)?)/i);
    res.forecast = pick(/(?:forecast|perkiraan|ekspektasi|konsensus|prediksi)\D{0,12}(-?\d+(?:[.,]\d+)?)/i);
    res.previous = pick(/(?:previous|sebelumnya)\D{0,12}(-?\d+(?:[.,]\d+)?)/i);
    if (res.actual == null || res.forecast == null) {
      const pair = text.match(/(-?\d+(?:[.,]\d+)?)\s*(?:vs\.?|banding(?:kan)?|dibanding(?:kan)?)\s*(-?\d+(?:[.,]\d+)?)/i);
      if (pair) {
        if (res.actual == null) res.actual = Number(pair[1].replace(',', '.'));
        if (res.forecast == null) res.forecast = Number(pair[2].replace(',', '.'));
      }
    }
    return res;
  }

  function findEvent(text) {
    const low = ' ' + text.toLowerCase() + ' ';
    let best = null;
    for (const ev of EVENTS) {
      for (const a of ev.aliases) {
        if (!low.includes(a)) continue;
        if (!best || a.length > best.len) best = { ev, len: a.length };
      }
    }
    return best ? best.ev : null;
  }

  /* -------------------------------------------------------- aturan keputusan */
  /* Bias dasar per event: dipakai ketika pengguna belum menuliskan angka aktual/perkiraan.
     Arah selalu mengikuti dampak ke XAUUSD: 'down' = emas tertekan, 'up' = emas diuntungkan. */
  const BIAS = {
    nfp: { dir: 'down', why: ['Skenario utama pasar: lapangan kerja AS masih kuat → USD dan yield naik → emas tertekan.',
      "The market's main scenario: US jobs stay resilient → USD and yields rise → gold pressured."] },
    unemployment: { dir: 'up', why: ['Skenario utama: pasar tenaga kerja melunak → harapan pemotongan suku bunga naik → emas diuntungkan.',
      'Main scenario: the labour market softens → rate-cut hopes rise → gold supported.'] },
    adp: { dir: 'down', why: ['Skenario utama: data tenaga kerja swasta solid → USD menguat → emas tertekan.',
      'Main scenario: solid private payrolls → USD strengthens → gold pressured.'] },
    cpi: { dir: 'down', why: ['Skenario utama: inflasi AS masih lengket → The Fed bertahan ketat → emas tertekan.',
      'Main scenario: US inflation stays sticky → the Fed stays tight → gold pressured.'] },
    corecpi: { dir: 'down', why: ['Skenario utama: inflasi inti masih tinggi → suku bunga bertahan tinggi → emas tertekan.',
      'Main scenario: core inflation stays high → rates stay high → gold pressured.'] },
    ppi: { dir: 'down', why: ['Skenario utama: harga produsen naik → tekanan inflasi lanjutan → emas tertekan.',
      'Main scenario: producer prices rise → inflation pressure continues → gold pressured.'] },
    pce: { dir: 'down', why: ['Skenario utama: inflasi PCE masih di atas target → Fed ketat lebih lama → emas tertekan.',
      "Main scenario: PCE inflation stays above target → the Fed stays tight for longer → gold pressured."] },
    fomc: { dir: 'down', why: ['Skenario utama: The Fed menahan suku bunga tinggi lebih lama → imbal hasil aset berbunga menarik → emas tertekan. Bila nadanya dovish (sinyal pemotongan), arah berbalik BULLISH.',
      'Main scenario: the Fed keeps rates higher for longer → interest-bearing yields attract money → gold pressured. If the tone is dovish (cuts signalled), the call flips BULLISH.'] },
    gdp: { dir: 'down', why: ['Skenario utama: pertumbuhan ekonomi AS tetap kuat → suku bunga bertahan tinggi → emas tertekan.',
      'Main scenario: US growth stays strong → rates stay high → gold pressured.'] },
    retail: { dir: 'down', why: ['Skenario utama: belanja rumah tangga kuat → ekonomi panas → emas tertekan.',
      'Main scenario: household spending stays strong → hot economy → gold pressured.'] },
    claims: { dir: 'up', why: ['Skenario utama: klaim pengangguran cenderung naik → pasar tenaga kerja melunak → emas diuntungkan.',
      'Main scenario: jobless claims drift higher → softer labour market → gold supported.'] },
    pmi: { dir: 'down', why: ['Skenario utama: aktivitas bisnis masih ekspansif → suku bunga bertahan tinggi → emas tertekan.',
      'Main scenario: business activity stays expansionary → rates stay high → gold pressured.'] },
    confidence: { dir: 'down', why: ['Skenario utama: kepercayaan konsumen stabil/tinggi → belanja kuat → emas tertekan.',
      'Main scenario: consumer confidence stays firm → strong spending → gold pressured.'] },
    coreppi: { dir: 'down', why: ['Skenario utama: inflasi inti di tingkat produsen masih panas → suku bunga bertahan tinggi → emas tertekan.',
      'Main scenario: core producer inflation stays hot → rates stay high → gold pressured.'] },
    jolts: { dir: 'down', why: ['Skenario utama: lowongan kerja masih banyak → pasar kerja ketat → emas tertekan.',
      'Main scenario: job openings stay elevated → tight labour market → gold pressured.'] },
    ismsvc: { dir: 'down', why: ['Skenario utama: sektor jasa masih ekspansif → ekonomi kuat → emas tertekan.',
      'Main scenario: services stay expansionary → strong economy → gold pressured.'] },
    leading: { dir: 'down', why: ['Skenario utama: indeks leading menunjukkan ekonomi menguat → emas tertekan.',
      'Main scenario: the leading index points to a strengthening economy → gold pressured.'] },
    powell: { dir: 'down', why: ['Skenario utama: pasar bersiap untuk nada hawkish (inflasi masih jadi perhatian) → emas tertekan. Bila Powell memberi sinyal pemotongan suku bunga, arah berbalik BULLISH.',
      "Main scenario: the market braces for a hawkish tone (inflation still the concern) → gold pressured. If Powell signals rate cuts, the call flips BULLISH."] },
    geopolitik: { dir: 'up', why: ['Eskalasi geopolitik → dana kabur ke aset aman → emas diuntungkan. Gencatan senjata / de-eskalasi membalik arah jadi BEARISH.',
      'Geopolitical escalation → money runs to safe assets → gold supported. A ceasefire / de-escalation flips the call BEARISH.'] }
  };

  const BASIS_LABEL = (key) => (key === 'actual'
    ? T('angka aktual vs perkiraan', 'actual vs forecast')
    : key === 'proj'
      ? T('proyeksi: perkiraan vs data sebelumnya', 'projection: forecast vs previous')
      : key === 'prev'
        ? T('aktual vs data sebelumnya', 'actual vs previous')
        : T('bias event, angka belum ada', 'event bias, no figures yet'));

  /* Keputusan selalu diambil. Urutan bukti:
     1) aktual vs perkiraan  2) perkiraan vs sebelumnya  3) aktual vs sebelumnya  4) bias event. */
  function decide(event, actual, forecast, previous) {
    if (!event) return null;
    const a = Number.isFinite(Number(actual)) && actual !== null ? Number(actual) : null;
    const f = Number.isFinite(Number(forecast)) && forecast !== null ? Number(forecast) : null;
    const p = Number.isFinite(Number(previous)) && previous !== null ? Number(previous) : null;
    const tol = (event.typicalSurprise || 0.1) * 0.15;
    const basisOf = (dir, basis, confidence, line) => ({ dir, tone: dir === 'BULLISH' ? 'up' : dir === 'BEARISH' ? 'down' : 'flat', basis, basisLabel: BASIS_LABEL(basis), confidence, line });
    const toneFromDiff = (diff) => {
      // 'direct' + FOMC: angka lebih tinggi → USD kuat → emas turun. 'inverse': angka lebih tinggi → emas naik.
      const goldUp = event.polarity === 'inverse' ? diff > 0 : diff < 0;
      return goldUp ? 'BULLISH' : 'BEARISH';
    };

    if (event.polarity === 'safehaven') {
      return basisOf('BULLISH', 'bias', T('Sedang', 'Medium'),
        T('Berita risiko dan geopolitik: eskalasi membuat dana mengalir ke aset aman, jadi keputusan awal BULLISH untuk emas. Ini bukan angka ekonomi — kalau situasinya mereda (gencatan senjata, de-eskalasi), arah berbalik BEARISH.',
          'Risk and geopolitical news: escalation pushes money into safe assets, so the starting call is BULLISH for gold. This is not an economic figure — if the situation calms down (ceasefire, de-escalation), the call flips BEARISH.'));
    }

    // 1) Waktu paling kuat: angka aktual vs perkiraan.
    if (a !== null && f !== null) {
      const diff = a - f;
      if (Math.abs(diff) <= tol) {
        return basisOf('NETRAL', 'actual', T('Sesuai perkiraan', 'In line with forecast'),
          T(`Aktual ${a}${unitOf(event) ? ' ' + unitOf(event) : ''} hampir sama dengan perkiraan ${f} → pasar sudah memperhitungkan ini, dampak ke emas terbatas. Arah besar datang dari data lain atau dari pernyataan The Fed.`,
            `Actual ${a}${unitOf(event) ? ' ' + unitOf(event) : ''} is close to the ${f} forecast → the market has already priced it, so the impact on gold is limited. The bigger move comes from other data or Fed comments.`));
      }
      const magnitude = event.typicalSurprise ? Math.abs(diff) / event.typicalSurprise : 1;
      const confidence = magnitude >= 1.5 ? T('Tinggi', 'High') : magnitude >= 0.6 ? T('Sedang', 'Medium') : T('Rendah', 'Low');
      const dir = toneFromDiff(diff);
      const word = diff > 0 ? T('lebih tinggi', 'above') : T('lebih rendah', 'below');
      return basisOf(dir, 'actual', confidence,
        T(`Aktual ${a}${unitOf(event) ? ' ' + unitOf(event) : ''} ${word} dari perkiraan ${f} (selisih ${diff > 0 ? '+' : ''}${Number(diff.toFixed(3))}). ` +
          (dir === 'BEARISH' ? 'USD menguat → emas cenderung TURUN.' : 'USD melemah → emas cenderung NAIK.'),
          `Actual ${a}${unitOf(event) ? ' ' + unitOf(event) : ''} is ${diff > 0 ? 'above' : 'below'} the ${f} forecast (difference ${diff > 0 ? '+' : ''}${Number(diff.toFixed(3))}). ` +
          (dir === 'BEARISH' ? 'USD strengthens → gold tends to fall.' : 'USD weakens → gold tends to rise.')));
    }

    // 2) Perkiraan vs data sebelumnya (proyeksi arah).
    if (f !== null && p !== null) {
      const diff = f - p;
      if (Math.abs(diff) <= tol) {
        // Angka perkiraan sama dengan sebelumnya: tidak ada arah dari angka.
        return basisOf('NETRAL', 'proj', T('Rendah', 'Low'),
          T(`Perkiraan ${f}${unitOf(event) ? ' ' + unitOf(event) : ''} hampir sama dengan data sebelumnya ${p}, jadi angka ini tidak memberi arah. Tunggu angka aktual: bila di atas perkiraan arahnya satu sisi, bila di bawah sisi sebaliknya.`,
            `The ${f}${unitOf(event) ? ' ' + unitOf(event) : ''} forecast is close to the previous ${p}, so the numbers give no direction. Wait for the actual release: above forecast means one side, below means the other.`));
      }
      const dir = toneFromDiff(diff);
      const magnitude = event.typicalSurprise ? Math.abs(diff) / event.typicalSurprise : 0.5;
      const confidence = magnitude >= 1.2 ? T('Sedang', 'Medium') : T('Rendah', 'Low');
      return basisOf(dir, 'proj', confidence,
        T(`Perkiraan ${f}${unitOf(event) ? ' ' + unitOf(event) : ''} ${diff > 0 ? 'di atas' : 'di bawah'} data sebelumnya ${p}. Artinya pasar memperkirakan data ${diff > 0 ? 'menguat' : 'melemah'}, sehingga ` +
          (dir === 'BEARISH' ? 'emas cenderung TURUN saat rilis bila angka sesuai perkiraan.' : 'emas cenderung NAIK saat rilis bila angka sesuai perkiraan.') +
          ' Begitu angka aktual keluar, tulis "actual ... forecast ..." agar keputusan dihitung ulang.',
          `The ${f}${unitOf(event) ? ' ' + unitOf(event) : ''} forecast is ${diff > 0 ? 'above' : 'below'} the previous ${p}, so the market expects ${diff > 0 ? 'stronger' : 'weaker'} data; ` +
          (dir === 'BEARISH' ? 'gold tends to FALL on release if the figure lands as forecast.' : 'gold tends to RISE on release if the figure lands as forecast.') +
          ' Once the actual figure is out, add "actual ... forecast ..." to recompute.'));
    }

    // 3) Aktual vs data sebelumnya.
    if (a !== null && p !== null) {
      const diff = a - p;
      if (Math.abs(diff) > tol) {
        const dir = toneFromDiff(diff);
        return basisOf(dir, 'prev', T('Rendah', 'Low'),
          T(`Aktual ${a}${unitOf(event) ? ' ' + unitOf(event) : ''} ${diff > 0 ? 'lebih tinggi' : 'lebih rendah'} dari data sebelumnya ${p} (perkiraan belum diisi). ` +
            (dir === 'BEARISH' ? 'Data lebih kuat → USD menguat → emas cenderung TURUN.' : 'Data lebih lemah → USD melemah → emas cenderung NAIK.'),
            `Actual ${a}${unitOf(event) ? ' ' + unitOf(event) : ''} is ${diff > 0 ? 'above' : 'below'} the previous ${p} (no forecast given). ` +
            (dir === 'BEARISH' ? 'Stronger data → USD firms → gold tends to fall.' : 'Weaker data → USD softens → gold tends to rise.')));
      }
    }

    // 4) Tidak ada angka sama sekali → tetap ambil keputusan dari bias event.
    const bias = BIAS[event.id] || { dir: 'down', why: ['Skenario utama pasar masih menekan emas.', "The market's main scenario still pressures gold."] };
    const dir = bias.dir === 'up' ? 'BULLISH' : 'BEARISH';
    return basisOf(dir, 'bias', T('Rendah', 'Low'),
      (EN() ? bias.why[1] : bias.why[0]) + ' ' +
      T('Karena angka aktual belum ada, ini keputusan awal (bias) dengan keyakinan rendah — bukan hasil hitungan data. Begitu angka rilis, tulis "actual ... forecast ..." dan keputusan dihitung ulang.',
        'No actual figure yet, so this is a starting bias call with low confidence — not a computed result. Once the figure is out, add "actual ... forecast ..." to recompute.'));
  }


  function scheduleNote(event, date) {
    if (!date) return '';
    const day = date.getDay();
    if (event.schedule === 'firstFriday') {
      const isFriday = day === 5;
      const firstFriday = (() => {
        for (let d = 1; d <= 7; d++) { const t = new Date(date.getFullYear(), date.getMonth(), d); if (t.getDay() === 5) return d; }
        return 1;
      })();
      if (!isFriday || date.getDate() !== firstFriday) {
        return T(`Catatan: NFP biasanya dirilis Jumat pertama bulan itu (tanggal ${firstFriday}). Tanggal yang Anda masukkan bukan Jumat pertama — periksa kalender lagi.`,
          `Note: NFP is usually released on the first Friday of the month (day ${firstFriday}). The date you entered is not the first Friday — please double-check the calendar.`);
      }
      return T('Tanggal cocok: NFP dirilis Jumat pertama bulan tersebut.', 'Date matches: NFP is released on the first Friday of the month.');
    }
    if (event.schedule === 'weeklyThu') {
      return day === 4
        ? T('Tanggal cocok: klaim pengangguran dirilis setiap Kamis.', 'Date matches: jobless claims are released every Thursday.')
        : T('Catatan: klaim pengangguran dirilis setiap Kamis, bukan hari itu.', 'Note: jobless claims are released every Thursday, not that day.');
    }
    return '';
  }

  /* ----------------------------------------------------------------- render */
  let lastResult = null;

  function fmtDate(d) {
    if (!d) return '—';
    return d.toLocaleDateString(EN() ? 'en-GB' : 'id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function loadHistory() {
    try {
      const list = JSON.parse(localStorage.getItem('ppk.news-history.v1') || '[]');
      return Array.isArray(list) ? list.filter((x) => x && x.q).slice(0, 6) : [];
    } catch (err) { return []; }
  }

  function historyHtml() {
    const list = loadHistory();
    if (!list.length) return '';
    const arrow = (dir) => (dir === 'BULLISH' ? '↑' : dir === 'BEARISH' ? '↓' : '→');
    return `<div class="news-history">
      <div class="news-history-title">${T('TERAKHIR DIANALISA', 'RECENTLY ANALYSED')}</div>
      <div class="news-chips">${list.map((h) => `<button class="chip" type="button" data-news-example="${esc(h.q)}">${esc(h.q)} <b class="news-chip-arrow">${arrow(h.dir)}</b></button>`).join('')}</div>
    </div>`;
  }

  /* ------------------------------------------------------- kalender & peringatan */
  // Semua perhitungan dilakukan dalam "jam dinding WIB" agar hasilnya sama di perangkat mana pun.
  const shiftedNow = () => {
    const d = new Date();
    return new Date(d.getTime() + (d.getTimezoneOffset() + 420) * 60000);
  };

  const dim = (y, m) => new Date(y, m + 1, 0).getDate();
  // Tanggal ke-n untuk hari tertentu dalam sebulan (dipakai untuk NFP & Thanksgiving).
  const nthWeekday = (y, m, wd, n) => {
    let count = 0;
    for (let d = 1; d <= 31; d++) {
      const dt = new Date(y, m, d);
      if (dt.getMonth() !== m) break;
      if (dt.getDay() === wd) { count++; if (count === n) return d; }
    }
    return null;
  };
  // Libur pasar AS yang bikin rilis bergeser (tanggal tetap + Thanksgiving).
  const isHoliday = (d) => {
    const m = d.getMonth();
    const day = d.getDate();
    if (m === 0 && day === 1) return true;
    if (m === 6 && day === 4) return true;
    if (m === 11 && day === 25) return true;
    if (m === 10 && day === nthWeekday(d.getFullYear(), 10, 4, 4)) return true;
    return false;
  };
  const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;
  // NFP: Jumat pertama; kalau Jumat pertama libur, pindah ke Jumat kedua.
  const nfpDay = (d) => {
    const y = d.getFullYear();
    const m = d.getMonth();
    const first = nthWeekday(y, m, 5, 1);
    return isHoliday(new Date(y, m, first)) ? nthWeekday(y, m, 5, 2) : first;
  };
  const bizDaysBefore = (d) => {
    let n = 0;
    for (let i = 1; i <= d.getDate(); i++) {
      const w = new Date(d.getFullYear(), d.getMonth(), i).getDay();
      if (w !== 0 && w !== 6) n++;
    }
    return n;
  };

  // Pola rilis resmi (AS). Tanggal bisa bergeser saat ada hari libur — karena itu ditandai "perkiraan".
  const CAL = [
    { id: 'claims', hour: 19, minute: 30, test: (d) => d.getDay() === 4 },
    { id: 'adp', hour: 20, minute: 15, test: (d) => d.getDay() === 3 && d.getDate() + 2 === nfpDay(d) },
    { id: 'nfp', hour: 20, minute: 30, test: (d) => d.getDay() === 5 && d.getDate() === nfpDay(d) },
    { id: 'unemployment', hour: 20, minute: 30, test: (d) => d.getDay() === 5 && d.getDate() === nfpDay(d) },
    { id: 'cpi', hour: 20, minute: 30, test: (d) => d.getDay() === 3 && d.getDate() >= 8 && d.getDate() <= 14 },
    { id: 'corecpi', hour: 20, minute: 30, test: (d) => d.getDay() === 3 && d.getDate() >= 8 && d.getDate() <= 14 },
    { id: 'ppi', hour: 20, minute: 30, test: (d) => d.getDay() === 4 && d.getDate() >= 8 && d.getDate() <= 14 },
    { id: 'coreppi', hour: 20, minute: 30, test: (d) => d.getDay() === 4 && d.getDate() >= 8 && d.getDate() <= 14 },
    { id: 'jolts', hour: 22, minute: 0, test: (d) => d.getDay() === 2 && d.getDate() <= 7 },
    { id: 'pmi', hour: 22, minute: 0, test: (d) => d.getDay() !== 0 && d.getDay() !== 6 && bizDaysBefore(d) === 1 },
    { id: 'ismsvc', hour: 22, minute: 0, test: (d) => d.getDay() !== 0 && d.getDay() !== 6 && bizDaysBefore(d) === 3 },
    { id: 'retail', hour: 20, minute: 30, test: (d) => d.getDay() === 2 && d.getDate() >= 15 && d.getDate() <= 21 },
    { id: 'leading', hour: 22, minute: 0, test: (d) => d.getDay() === 4 && d.getDate() >= 15 && d.getDate() <= 21 },
    { id: 'confidence', hour: 22, minute: 0, test: (d) => d.getDay() === 2 && d.getDate() + 7 > dim(d.getFullYear(), d.getMonth()) },
    { id: 'pce', hour: 19, minute: 30, test: (d) => d.getDay() === 5 && d.getDate() + 7 > dim(d.getFullYear(), d.getMonth()) }
  ];

  // Tanggal resmi hari keputusan FOMC (hari kedua rapat). Sumber: federalreserve.gov.
  // Jadwal 2027 = versi revisi 12 November 2026. Rapat 26–27 Okt 2027 hanya membahas strategi (tanpa keputusan), jadi tidak dimasukkan.
  const FOMC_DATES = [
    '2026-12-09',
    '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-11-17',
    '2028-01-25'
  ];
  // Waktu musim panas AS (DST): minggu ke-2 Maret sampai minggu ke-1 November.
  const usDst = (d) => {
    const m = d.getMonth() + 1;
    const day = d.getDate();
    if (m > 3 && m < 11) return true;
    if (m === 3) {
      const first = new Date(d.getFullYear(), 2, 1).getDay();
      return day >= 1 + ((7 - first) % 7) + 7;
    }
    if (m === 11) {
      const first = new Date(d.getFullYear(), 10, 1).getDay();
      return day < 1 + ((7 - first) % 7);
    }
    return false;
  };

  const eventById = (id) => EVENTS.find((e) => e.id === id) || null;

  // v94: tanggal resmi dari Radar News (BLS/Fed, lihat RADAR_EVENTS di index.html).
  // Dipakai supaya kalender tidak menampilkan tanggal "perkiraan pola" yang meleset.
  const RADAR_TO_IDS = {
    'fomc': ['fomc'], 'fomc minutes': [],
    'cpi': ['cpi', 'corecpi'], 'ppi': ['ppi', 'coreppi'], 'nfp': ['nfp', 'unemployment']
  };
  function radarVerified() {
    let list = [];
    try { list = (typeof window.PPKRadarEvents === 'function' && window.PPKRadarEvents()) || []; } catch (err) { list = []; }
    const out = [];
    for (const item of list) {
      const key = String(item && item.name || '').toLowerCase().trim();
      const ids = RADAR_TO_IDS[key];
      if (!ids || !ids.length) continue;
      const ts = Date.parse(item.utc);
      if (!Number.isFinite(ts)) continue;
      for (const id of ids) {
        const ev = eventById(id);
        if (ev) out.push({ event: ev, at: new Date(ts), verified: true, minutes: 0 });
      }
    }
    return out;
  }

  // Daftar news high/medium impact untuk `days` hari ke depan (termasuk hari ini).
  function upcoming(days = 7) {
    const base = shiftedNow();
    const out = [];
    const horizon = base.getTime() + days * 86400000;
    const allVerified = radarVerified();
    const verified = allVerified.filter((x) => x.at.getTime() >= base.getTime() - 6 * 3600000 && x.at.getTime() <= horizon);
    // Perkiraan pola untuk sebuah event dibuang kalau ada tanggal RESMI di sekitar jendela ini
    // (7 hari ke belakang s.d. 21 hari ke depan). Jadi tidak muncul tanggal "kira-kira" yang meleset.
    const verifiedIds = new Set(allVerified
      .filter((x) => x.at.getTime() >= base.getTime() - 7 * 86400000 && x.at.getTime() <= base.getTime() + 21 * 86400000)
      .map((x) => x.event.id));
    for (const v of verified) {
      v.minutes = Math.round((v.at - base) / 60000);
      v.today = new Date(v.at).toDateString() === base.toDateString();
      out.push(v);
    }
    for (let i = 0; i < days; i++) {
      const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      for (const rule of CAL) {
        if (verifiedIds.has(rule.id)) continue; // sudah ada tanggal resmi di jendela ini
        if (!rule.test(day)) continue;
        // Hari libur / akhir pekan tidak pernah jadi hari rilis — lewati supaya tidak salah tanggal.
        if (isHoliday(day) || isWeekend(day)) continue;
        const ev = eventById(rule.id);
        if (!ev) continue;
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), rule.hour, rule.minute);
        out.push({ event: ev, at, minutes: Math.round((at - base) / 60000), today: i === 0 });
      }
    }
    // FOMC memakai tanggal resmi, bukan pola (lewati kalau radar sudah memberi tanggal resmi).
    const startDay = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    for (const ds of (verifiedIds.has('fomc') ? [] : FOMC_DATES)) {
      const [y, m, d] = ds.split('-').map(Number);
      const at0 = new Date(y, m - 1, d);
      const diffDays = Math.round((at0 - startDay) / 86400000);
      if (diffDays < 0 || diffDays >= days) continue;
      const ev = eventById('fomc');
      if (!ev) continue;
      // 14:00 waktu New York = 01:00 WIB (musim panas) atau 02:00 WIB (musim dingin).
      // 14:00 ET (19:00/18:00 UTC) = 02:00/01:00 WIB HARI BERIKUTNYA → tanggal +1.
      const at = new Date(y, m - 1, d + 1, usDst(at0) ? 1 : 2, 0);
      out.push({ event: ev, at, minutes: Math.round((at - base) / 60000), today: diffDays === 0, official: true });
    }
    return out.sort((a, b) => a.at - b.at);
  }

  const pad2 = (n) => String(n).padStart(2, '0');
  const dmy = (d) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
  const dayLabel = (d) => d.toLocaleDateString(EN() ? 'en-GB' : 'id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
  const hm = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())} WIB`;
  const human = (mins) => {
    const m = Math.abs(mins);
    if (m >= 1440) {
      const d = Math.floor(m / 1440);
      const restH = Math.floor((m % 1440) / 60);
      return restH > 0 ? `${d} ${T('hari', 'd')} ${restH}j` : `${d} ${T('hari', 'days')}`;
    }
    const h = Math.floor(m / 60);
    const r = m % 60;
    return h > 0 ? `${h}j ${pad2(r)}m` : `${r}m`;
  };

  function renderCalendar(host) {
    if (!host) return;
    const list = upcoming(7);
    const rows = list.map((x) => {
      const tone = x.event.impact === 'High' ? 'high' : 'med';
      return `<button class="news-cal-row" type="button" data-cal="${esc(x.event.id)}|${dmy(x.at)}">
        <span class="news-cal-date">${esc(dayLabel(x.at))}</span>
        <span class="news-cal-name">${esc(x.event.short)}<i>${(x.official || x.verified) ? T('resmi · ', 'official · ') : ''}${esc(hm(x.at))}${x.minutes < 0 ? ' · ' + T('sudah lewat', 'passed') : ' · ' + T('dalam', 'in') + ' ' + human(x.minutes)}</i></span>
        <span class="news-impact ${tone}">${esc(x.event.impact)}</span>
      </button>`;
    }).join('');
    host.innerHTML = `<div class="news-cal-head">
        <span class="news-cal-title">${T('NEWS 7 HARI KE DEPAN', 'NEWS NEXT 7 DAYS')}</span>
        <span class="news-cal-note">${T('Resmi: BLS & Fed · lainnya perkiraan pola', 'Official: BLS & Fed · others estimated')}</span>
      </div>${rows || `<p class="news-cal-empty">${T('Tidak ada news pada 7 hari ini.', 'No news in the next 7 days.')}</p>`}`;
  }

  // Peringatan di dekat kartu sinyal: aktif 2 jam sebelum sampai 30 menit sesudah rilis.
  function updateRiskBanner() {
    const hosts = document.querySelectorAll('.news-risk-banner');
    if (!hosts.length) return;
    const base = shiftedNow();
    const soon = upcoming(3).find((x) => x.minutes >= -30 && (
      (x.event.impact === 'High' && x.minutes <= 120) ||
      (x.event.impact !== 'High' && x.minutes <= 60)));
    const next = soon;
    hosts.forEach((host) => {
      if (!next) { host.classList.add('hidden'); host.innerHTML = ''; return; }
      const live = next.minutes <= 15 && next.minutes >= -30;
      host.classList.remove('hidden');
      host.classList.toggle('live', live);
      host.innerHTML = live
        ? `<b>${T('SEDANG RILIS', 'RELEASING NOW')}: ${esc(next.event.short)} · ${esc(hm(next.at))}</b><span>${T('Volatilitas tinggi dan rawan whipsaw. Hindari entry baru sampai 15 menit setelah data.', 'High volatility and whipsaw risk. Avoid new entries until 15 minutes after the release.')}</span>`
        : `<b>${T('NEWS HIGH IMPACT', 'HIGH IMPACT NEWS')}: ${esc(next.event.short)} · ${esc(dayLabel(next.at))} ${esc(hm(next.at))} · ${T('dalam', 'in')} ${human(next.minutes)}</b><span>${T('Hindari entry baru 15 menit sebelum dan sesudah rilis.', 'Avoid new entries 15 minutes before and after the release.')}</span>`;
    });
  }

  function renderResult(host) {
    if (!host) return;
    const r = lastResult;
    if (!r) {
      host.innerHTML = `<div class="news-empty">
        <b class="news-empty-title">${T('Ketik nama news + tanggal', 'Type the news name + date')}</b>
        <p>${T('Contoh: ', 'Example: ')}<code>NFP 20/11/2026</code> · <code>CPI 12/12/2026 actual 3.1 forecast 2.9</code> · <code>FOMC 10/12/2026</code></p>
        <p>${T('Belum tahu nama news-nya? Ketuk salah satu contoh di bawah.', 'Not sure of the name? Tap one of the examples below.')}</p>
        <div class="news-chips">${['NFP', 'CPI', 'FOMC', 'PCE', 'Retail Sales', 'Jobless Claims', 'JOLTS', 'ISM Services', 'Core PPI', 'Powell Speech', 'Geopolitik']
          .map((c) => `<button class="chip" type="button" data-news-example="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        ${historyHtml()}
      </div>`;
      return;
    }
    if (!r.event) {
      host.innerHTML = `<div class="news-empty">
        <b class="news-empty-title">${T('News belum dikenali', 'News not recognised')}</b>
        <p>${T('Saya belum punya data untuk', "I don't have data for")} "<b>${esc(r.query)}</b>". ${T('Coba tulis singkatan yang umum: NFP, CPI, Core CPI, PPI, PCE, FOMC, GDP, Retail Sales, Jobless Claims, PMI, Consumer Confidence, atau kata seperti perang/tarif untuk berita geopolitik.', 'Try common short names: NFP, CPI, Core CPI, PPI, PCE, FOMC, GDP, Retail Sales, Jobless Claims, PMI, Consumer Confidence, or words like war/tariff for geopolitical news.')}</p>
        <div class="news-chips">${EVENTS.map((e) => `<button class="chip" type="button" data-news-example="${esc(e.short)}">${esc(e.short)}</button>`).join('')}</div>
        ${historyHtml()}
      </div>`;
      return;
    }

    const ev = r.event;
    const d = r.decision;
    const liveNote = calNote(ev, r.live, r.date);
    const toneClass = d.tone === 'up' ? 'up' : d.tone === 'down' ? 'down' : 'flat';
    const badgeImpact = ev.impact === 'High' ? 'high' : 'med';
    // Warna skenario mengikuti arah EMAS, bukan arah angka.
    const pol = ev.polarity;
    const aboveTone = pol === 'inverse' ? 'up' : pol === 'direct' ? 'down' : 'up';
    const belowTone = pol === 'inverse' ? 'down' : pol === 'direct' ? 'up' : 'down';

    host.innerHTML = `
      <article class="news-card">
        <div class="news-head">
          <div>
            <div class="news-kicker">${esc(ev.country)} · ${esc(ev.impact)} IMPACT</div>
            <h2 class="news-title">${esc(E(ev, 'name'))}</h2>
            <div class="news-date">${esc(fmtDate(r.date))}${r.date ? '' : ' · ' + T('tanggal belum diisi', 'no date given')}</div>
          </div>
          <span class="news-impact ${badgeImpact}">${esc(ev.impact)}</span>
        </div>

        <div class="news-verdict ${toneClass}${d.basis === 'bias' ? ' provisional' : ''}">
          <div class="news-verdict-label">${T('KEPUTUSAN UNTUK XAUUSD', 'VERDICT FOR XAUUSD')}</div>
          <div class="news-verdict-word">${esc(d.dir)}</div>
          <div class="news-verdict-line">${esc(d.line)}</div>
          <div class="news-verdict-meta">${T('Keyakinan', 'Confidence')}: <b>${esc(confTxt(d.confidence))}</b> · ${T('Dasar keputusan', 'Basis')}: <b>${esc(d.basisLabel || '')}</b></div>
          <div class="news-verdict-meta">${T('Volatilitas biasa', 'Typical volatility')}: <b>${esc(ev.volatility)}</b></div>
        </div>

        <div class="news-block">
          <div class="news-block-title">${T('Apa itu', 'What it is')}</div>
          <p>${esc(E(ev, 'what'))}</p>
        </div>
        <div class="news-block">
          <div class="news-block-title">${T('Kenapa emas bergerak', 'Why gold moves')}</div>
          <p>${esc(E(ev, 'why'))}</p>
        </div>

        <div class="news-scenarios">
          <div class="news-scenario ${aboveTone}">
            <div class="news-scenario-title">${T('Jika angka DI ATAS perkiraan', 'If the figure is ABOVE forecast')}</div>
            <p>${esc(E(ev, 'above'))}</p>
          </div>
          <div class="news-scenario ${belowTone}">
            <div class="news-scenario-title">${T('Jika angka DI BAWAH perkiraan', 'If the figure is BELOW forecast')}</div>
            <p>${esc(E(ev, 'below'))}</p>
          </div>
        </div>

        <div class="news-live ${liveNote.tone}">${esc(liveNote.text)}</div>

        <form class="news-quick" id="newsQuick" autocomplete="off">
          <div class="news-quick-label">${T('ANGKA RILIS — OTOMATIS, BISA DIUBAH', 'RELEASE FIGURES — AUTO-FILLED, EDITABLE')}</div>
          <div class="news-quick-hint">${T('Satuan mengikuti feed (mis. 92K = 92 ribu, 0.3% = persen).', 'Units follow the feed (e.g. 92K = 92 thousand, 0.3% = percent).')}</div>
          <div class="news-quick-fields">
            <label>${T('Aktual', 'Actual')}<input id="newsQActual" inputmode="decimal" placeholder="—" value="${r.values.actual == null ? '' : esc(r.values.actual)}"></label>
            <label>${T('Perkiraan', 'Forecast')}<input id="newsQForecast" inputmode="decimal" placeholder="—" value="${r.values.forecast == null ? '' : esc(r.values.forecast)}"></label>
            <label>${T('Sebelumnya', 'Previous')}<input id="newsQPrev" inputmode="decimal" placeholder="—" value="${r.values.previous == null ? '' : esc(r.values.previous)}"></label>
          </div>
          <button class="news-quick-go" type="submit">${T('Hitung', 'Compute')}</button>
        </form>

        <div class="news-block">
          <div class="news-block-title">${T('Jam rilis', 'Release time')}</div>
          <p>${esc(E(ev, 'time'))}</p>
        </div>

        ${r.schedule ? `<div class="news-note">${esc(r.schedule)}</div>` : ''}
        <div class="news-tip"><b>${T('Catatan', 'Note')}:</b> ${esc(E(ev, 'tip'))}</div>
        <div class="news-risk">${T('Reaksi awal bisa berlawanan arah dengan logika di atas (whipsaw) karena posisi pasar, revisi data, dan likuiditas. Ini alat edukasi + kerangka keputusan, bukan jaminan arah. Selalu pakai stop loss.', 'The first reaction can contradict the logic above (whipsaw) due to positioning, data revisions, and liquidity. This is an education and decision-framework tool, not a guarantee of direction. Always use a stop loss.')}</div>
      </article>`;

    window.dispatchEvent(new CustomEvent('ppk-news-analyzed', { detail: { event: ev.id, dir: d.dir, at: Date.now() } }));
  }

  /* ---------- Angka rilis otomatis (TradingView + ForexFactory) ----------
     Sumber utama: kalender ekonomi TradingView (bisa rentang tanggal bebas, ada
     aktual/perkiraan/sebelumnya). Diambil lewat proxy Netlify /api/econ atau Edge
     Function, karena endpoint aslinya tidak mengirim header CORS.
     Sumber cadangan: kalender mingguan ForexFactory lewat /api/calendar. */
  const FFCAL = { status: 'idle', at: 0, rows: [], error: '', windows: [] };
  const FFCAL_KEY = 'ppk.cal.v2';
  const FFCAL_TTL = 20 * 60 * 1000;

  // Ticker TradingView per peristiwa (paling akurat), lalu pola judul sebagai cadangan.
  const CAL_TICKERS = {
    nfp: ['USNFP'],
    unemployment: ['USUR'],
    adp: ['USEC'],
    cpi: ['USIRMM'],
    corecpi: ['USCIRMM'],
    ppi: ['USPPIMM'],
    coreppi: ['USCPPMM'],
    pce: ['USPCEPIMC', 'USCPCEPIMM'],
    fomc: ['USINTR', 'USFOMC'],
    gdp: ['USGDPQQ'],
    retail: ['USRSMM'],
    claims: ['USIJC'],
    pmi: ['USBCOI'],
    ismsvc: [],
    confidence: [],
    jolts: ['USJO'],
    leading: [],
    powell: []
  };
  const CAL_TITLES = {
    nfp: [/non-?farm payrolls/i, /non-?farm employment change/i],
    unemployment: [/^unemployment rate$/i],
    adp: [/adp employment change$/i, /adp non-?farm employment change/i],
    cpi: [/^inflation rate mo\/?m$/i, /^cpi mo?m$/i, /^cpi m\/m$/i],
    corecpi: [/^core inflation rate mo\/?m$/i, /^core cpi mo?m$/i, /^core cpi m\/m$/i],
    ppi: [/^ppi mo?m$/i, /^ppi m\/m$/i],
    coreppi: [/^core ppi mo?m$/i, /^core ppi m\/m$/i],
    pce: [/^pce price index mo\/?m$/i, /^pce price index m\/m$/i, /^core pce price index mo\/?m$/i, /^core pce price index m\/m$/i],
    fomc: [/federal funds rate/i, /interest rate decision/i],
    gdp: [/gdp growth rate/i, /^gdp mo?m$/i, /^gdp m\/m$/i, /prelim gdp/i],
    retail: [/^retail sales mo?m$/i, /^retail sales m\/m$/i],
    claims: [/^initial jobless claims$/i, /^unemployment claims$/i],
    pmi: [/^ism manufacturing pmi$/i],
    ismsvc: [/^ism services pmi$/i],
    confidence: [/^cb consumer confidence$/i],
    jolts: [/jolts job openings/i],
    leading: [/^cb leading index mo?m$/i],
    powell: [/fed chair/i, /fomc member/i, /powell/i]
  };
  const CAL_EXCLUDE = {
    nfp: [/adp/i, /private/i],
    unemployment: [/u6/i],
    adp: [/weekly/i],
    cpi: [/core/i, /cleveland/i, /seasonally/i, /cpi-w/i],
    ppi: [/core/i, /ex food/i],
    retail: [/ex /i, /control/i, /inventories/i, /yo?y/i],
    claims: [/continuing/i, /4-week/i],
    pmi: [/prices|employment|new orders/i],
    ismsvc: [/prices|employment|new orders|business activity/i],
    gdp: [/price index/i, /sales/i],
    pce: [/services|ex food|qoq/i]
  };

  function calNumber(raw) {
    if (raw == null || raw === '') return null;
    const m = String(raw).replace(',', '.').match(/-?\d+(?:\.\d+)?/);
    if (!m) return null;
    const v = Number(m[0]);
    return Number.isFinite(v) ? v : null;
  }

  function calAsText(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return String(v);
    return String(v);
  }

  function calHasFigure(row) {
    return calAsText(row.actual) !== null || calAsText(row.forecast) !== null || calAsText(row.previous) !== null;
  }

  function normalizeTVRow(row) {
    return {
      title: String(row.title || '').trim(),
      ticker: String(row.ticker || '').replace(/^ECONOMICS:/, '').toUpperCase(),
      country: String(row.country || 'US').toUpperCase(),
      date: row.date,
      forecast: calAsText(row.forecast),
      previous: calAsText(row.previous),
      actual: calAsText(row.actual),
      src: 'TradingView'
    };
  }

  function normalizeFFRow(row) {
    return {
      title: String(row.title || '').trim(),
      ticker: '',
      country: String(row.country || '').toUpperCase(),
      date: row.date,
      forecast: calAsText(row.forecast),
      previous: calAsText(row.previous),
      actual: calAsText(row.actual),
      src: 'ForexFactory'
    };
  }

  function calStore() {
    try {
      localStorage.setItem(FFCAL_KEY, JSON.stringify({ at: FFCAL.at, rows: FFCAL.rows.filter(calHasFigure).slice(0, 1500) }));
    } catch (err) { /* penyimpanan diblokir atau penuh */ }
  }

  function calRestore() {
    try {
      const saved = JSON.parse(localStorage.getItem(FFCAL_KEY) || 'null');
      if (saved && Array.isArray(saved.rows) && saved.rows.length) {
        FFCAL.rows = saved.rows; FFCAL.at = saved.at || 0; FFCAL.status = 'cache';
      }
    } catch (err) { /* diblokir */ }
  }

  function calMerge(rows) {
    const fresh = rows.filter(row => row && row.title && calHasFigure(row));
    if (!fresh.length) return 0;
    const map = new Map();
    for (const row of FFCAL.rows) map.set(`${row.ticker || row.title}|${row.date}`, row);
    for (const row of fresh) map.set(`${row.ticker || row.title}|${row.date}`, row); // data baru menimpa cache
    FFCAL.rows = [...map.values()].slice(-4000);
    FFCAL.at = Date.now(); FFCAL.status = 'live'; FFCAL.error = '';
    calStore();
    return fresh.length;
  }

  const calDateISO = (d) => d.toISOString().slice(0, 10);

  async function fetchCalendarRange(startISO, endISO) {
    const key = `${startISO}~${endISO}`;
    if (FFCAL.windows.includes(key) && FFCAL.status === 'live' && Date.now() - FFCAL.at < FFCAL_TTL) return 0;
    const collected = [];

    // 1) Proxy Netlify ke kalender TradingView.
    // v142: di GitHub Pages rute /api/econ tidak ada, jadi jangan dipanggil sama sekali —
    // dulu selalu 404 dan membuat tab Network penuh merah walau datanya tetap masuk lewat econ-proxy.
    const noNetlify = /github\.io$/i.test(location.hostname);
    try {
      if (noNetlify) throw new Error('bukan Netlify — langsung ke econ-proxy');
      const res = await fetch(`/api/econ?from=${startISO}&to=${endISO}&countries=US`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : (data && Array.isArray(data.result) ? data.result : []);
        collected.push(...list.map(normalizeTVRow));
      } else { FFCAL.error = `proxy HTTP ${res.status}`; }
    } catch (err) { FFCAL.error = String((err && err.message) || err); }

    // 1b) Edge Function econ-proxy: dipakai saat hosting tidak punya /api/econ
    //     (mis. GitHub Pages). Feed sama, jadi angkanya identik.
    if (!collected.length) {
      try {
        const cfg = window.APP_CONFIG || {};
        const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
        if (base) {
          const res = await fetch(`${base}/functions/v1/econ-proxy?kind=tv&from=${startISO}&to=${endISO}&countries=US`, {
            cache: 'no-store',
            headers: { apikey: cfg.supabaseAnonKey || '' },
          });
          if (res.ok) {
            const data = await res.json();
            const list = Array.isArray(data) ? data : (data && Array.isArray(data.result) ? data.result : []);
            collected.push(...list.map(normalizeTVRow));
          } else { FFCAL.error = `econ-proxy HTTP ${res.status}`; }
        }
      } catch (err) { FFCAL.error = String((err && err.message) || err); }
    }

    // 2) Edge Function (server-side, bebas CORS)
    if (!collected.length) {
      try {
        const cfg = window.APP_CONFIG || {};
        const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
        const fnUrl = cfg.adminFunctionUrl || (base ? `${base}/functions/v1/admin-members` : '');
        const token = window.memberApp && window.memberApp.session ? window.memberApp.session.access_token : null;
        if (fnUrl && token) {
          const res = await fetch(fnUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: cfg.supabaseAnonKey || '' },
            body: JSON.stringify({ action: 'economic-calendar', from: startISO, to: endISO })
          });
          if (res.ok) {
            const data = await res.json();
            const list = Array.isArray(data) ? data : (data && Array.isArray(data.result) ? data.result : []);
            collected.push(...list.map(normalizeTVRow));
          } else { FFCAL.error = `function HTTP ${res.status}`; }
        }
      } catch (err) { FFCAL.error = String((err && err.message) || err); }
    }

    // 3) Cadangan: kalender mingguan ForexFactory
    if (!collected.length) {
      try {
        const res = await fetch('/api/calendar', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) collected.push(...data.map(normalizeFFRow));
        }
      } catch (err) { /* offline */ }
    }

    // 3b) Cadangan yang sama lewat Edge Function (hosting tanpa proxy lokal).
    if (!collected.length) {
      try {
        const cfg = window.APP_CONFIG || {};
        const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
        if (base) {
          const res = await fetch(`${base}/functions/v1/econ-proxy?kind=ff`, {
            cache: 'no-store',
            headers: { apikey: cfg.supabaseAnonKey || '' },
          });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) collected.push(...data.map(normalizeFFRow));
          }
        }
      } catch (err) { /* offline */ }
    }

    FFCAL.windows.push(key);
    const added = calMerge(collected);
    if (!added && FFCAL.status !== 'cache' && !FFCAL.rows.length) FFCAL.status = 'error';
    return added;
  }

  async function ensureCalendarFor(date) {
    const anchor = date && !isNaN(new Date(date)) ? new Date(date) : new Date();
    const from = new Date(anchor); from.setDate(from.getDate() - 10);
    const to = new Date(anchor); to.setDate(to.getDate() + 14);
    return fetchCalendarRange(calDateISO(from), calDateISO(to));
  }

  function calRowsFor(event) {
    const tickers = CAL_TICKERS[event.id] || [];
    const titles = CAL_TITLES[event.id] || [];
    if (!tickers.length && !titles.length) return [];
    const skip = CAL_EXCLUDE[event.id] || [];
    return FFCAL.rows.filter(row => {
      const country = String(row.country || '').toUpperCase();
      if (country && country !== 'USD' && country !== 'US') return false;
      const title = String(row.title || '').trim();
      if (skip.some(re => re.test(title))) return false;
      if (row.ticker && tickers.includes(row.ticker)) return true;
      return titles.some(re => re.test(title));
    });
  }

  function calFor(event, date) {
    if (!event || !FFCAL.rows.length) return null;
    const rows = calRowsFor(event);
    if (!rows.length) return null;
    // Tanpa tanggal, acuannya hari ini — bukan langsung dianggap tidak cocok.
    const anchor = date && !isNaN(new Date(date)) ? new Date(date) : new Date();
    const scored = rows.map(row => {
      const rowDate = new Date(row.date);
      const gapDays = !isNaN(rowDate) ? Math.abs(rowDate - anchor) / 86400000 : 99;
      const hasActual = calAsText(row.actual) !== null;
      return { row, rowDate, gapDays, hasActual };
    }).filter(item => item.gapDays <= 6);
    if (!scored.length) return null;
    scored.sort((a, b) => (b.hasActual - a.hasActual) || (a.gapDays - b.gapDays));
    const best = scored[0];
    return {
      title: best.row.title,
      actual: calNumber(best.row.actual),
      forecast: calNumber(best.row.forecast),
      previous: calNumber(best.row.previous),
      raw: { actual: calAsText(best.row.actual), forecast: calAsText(best.row.forecast), previous: calAsText(best.row.previous) },
      date: best.row.date,
      source: best.row.src || 'TradingView'
    };
  }

  function calNote(event, live, date) {
    if (!(CAL_TITLES[event.id] || []).length && !(CAL_TICKERS[event.id] || []).length) {
      return { tone: 'muted', text: T('Peristiwa ini tidak punya angka rilis (bukan data statistik), jadi keputusan memakai bias peristiwa.',
        'This event has no release figure (not a statistic), so the call uses the event bias.') };
    }
    if (live) {
      const stamp = new Date(FFCAL.at || Date.now()).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      const raw = live.raw || {};
      const filled = [
        live.actual != null ? `${T('aktual', 'actual')} ${raw.actual}` : null,
        live.forecast != null ? `${T('perkiraan', 'forecast')} ${raw.forecast}` : null,
        live.previous != null ? `${T('sebelumnya', 'previous')} ${raw.previous}` : null
      ].filter(Boolean).join(' · ');
      return { tone: 'ok', text: T(`Angka terisi otomatis dari kalender ${live.source} (${live.title}), diperbarui ${stamp} WIB — terisi: ${filled}. Angka bisa direvisi; cek ulang saat rilis.`,
        `Figures auto-filled from the ${live.source} calendar (${live.title}), updated ${stamp} — filled: ${filled}. Figures can be revised; recheck at release.`) };
    }
    if (FFCAL.status === 'error') {
      return { tone: 'warn', text: T('Feed angka tidak bisa diakses (offline atau diblokir). Isi angkanya manual di bawah, atau coba muat ulang.',
        'The figures feed is unreachable (offline or blocked). Type the numbers below manually, or reload.') };
    }
    return { tone: 'warn', text: T('Belum ada angka untuk tanggal ini di kalender. Keputusan memakai perkiraan vs data sebelumnya bila ada; kalau tidak, memakai bias peristiwa. Angka resmi bisa muncul setelah mendekati tanggal rilis.',
      'No figures for this date in the calendar yet. The call uses forecast vs previous when available, otherwise the event bias. Official figures can appear closer to the release date.') };
  }

  function analyze(text) {
    const raw = String(text || '').trim();
    if (!raw) { lastResult = null; return null; }
    const ev = findEvent(raw);
    const date = parseDate(raw);
    // Buang bagian tanggal dulu supaya "20/11/2026" tidak dibaca sebagai angka aktual/forecast.
    const withoutDate = raw.replace(/\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}/g, ' ').replace(/\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}/g, ' ');
    const digits = parseNumbers(withoutDate);
    const live = ev ? calFor(ev, date) : null;
    const values = {
      actual: digits.actual != null ? digits.actual : (live ? live.actual : null),
      forecast: digits.forecast != null ? digits.forecast : (live ? live.forecast : null),
      previous: digits.previous != null ? digits.previous : (live ? live.previous : null)
    };
    const decision = ev ? decide(ev, values.actual, values.forecast, values.previous) : null;
    lastResult = { query: raw, event: ev, date, decision, values, live, schedule: ev ? scheduleNote(ev, date) : '' };
    return lastResult;
  }

  function saveHistory(text, result) {
    if (!result || !result.event) return;
    try {
      const key = 'ppk.news-history.v1';
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      list.unshift({ q: text, id: result.event.id, dir: result.decision ? result.decision.dir : '', at: Date.now() });
      localStorage.setItem(key, JSON.stringify(list.slice(0, 20)));
    } catch (err) { /* penyimpanan diblokir */ }
  }

  function run(query) {
    const result = analyze(query);
    if (result && result.event && !result.live) refreshFor(result.date);
    renderResult($('newsResult'));
    saveHistory(query, result);
    return result;
  }

  function refreshCalendar(date) {
    ensureCalendarFor(date).then(() => {
      if (lastResult && lastResult.event) {
        const again = analyze(lastResult.query);
        if (again) renderResult($('newsResult'));
      }
    });
  }
  function refreshFor(date) { refreshCalendar(date); }

  function mount() {
    const host = $('newsResult');
    if (!host) return;
    const form = $('newsForm');
    const input = $('newsQuery');
    if (form && !form.dataset.bound) {
      form.dataset.bound = '1';
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = input ? input.value : '';
        if (!q.trim()) { lastResult = null; renderResult(host); return; }
        run(q);
        if (input) input.blur();
      });
    }
    if (!mount.__clickBound) {
      mount.__clickBound = true;
      document.addEventListener('click', (e) => {
        const cal = e.target.closest('[data-cal]');
        if (cal) {
          const [id, date] = cal.getAttribute('data-cal').split('|');
          const ev = eventById(id);
          if (ev && date) {
            const q = `${ev.short} ${date}`;
            const field = $('newsQuery');
            if (field) field.value = q;
            run(q);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
          return;
        }
        const ex = e.target.closest('[data-news-example]');
        if (!ex) return;
        const name = ex.getAttribute('data-news-example');
        const field = $('newsQuery');
        if (field) field.value = name;
        run(name);
      });
      document.addEventListener('submit', (e) => {
        const form = e.target.closest ? e.target.closest('#newsQuick') : null;
        if (!form) return;
        e.preventDefault();
        const r = lastResult;
        if (!r || !r.event) return;
        const a = ($('newsQActual') || {}).value || '';
        const f = ($('newsQForecast') || {}).value || '';
        const pv = ($('newsQPrev') || {}).value || '';
        const parts = [r.event.short];
        if (r.date) parts.push(dmy(r.date));
        if (a.trim()) parts.push('actual ' + a.trim());
        if (f.trim()) parts.push('forecast ' + f.trim());
        if (pv.trim()) parts.push('previous ' + pv.trim());
        const q = parts.join(' ');
        const field = $('newsQuery');
        if (field) field.value = q;
        run(q);
      });
    }
    const go = $('newsGo');
    if (go) go.textContent = T('Analisa', 'Analyse');
    const hint = $('newsHint');
    if (hint) hint.innerHTML = T(
      'Tulis nama news + tanggal. Tambahkan angka agar keputusan dihitung otomatis: <code>CPI 12/12/2026 actual 3.1 forecast 2.9</code>',
      'Type the news name + date. Add the figures to get an automatic verdict: <code>CPI 12/12/2026 actual 3.1 forecast 2.9</code>'
    );
    renderCalendar($('newsCalendar'));
    updateRiskBanner();
    if (!mount.__autoFigure) {
      // Angka rilis ikut diperbarui sendiri: tiap 5 menit saat tab News terbuka,
      // dan setiap kali aplikasi kembali aktif (mis. dibuka lagi dari latar belakang).
      mount.__autoFigure = setInterval(() => {
        if (document.hidden) return;
        const host = $('newsResult');
        if (!host || host.closest('.hidden')) return;
        refreshFor(lastResult && lastResult.event ? lastResult.date : null);
      }, 5 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refreshFor(lastResult && lastResult.event ? lastResult.date : null);
      });
    }
    if (!mount.__ticker) {
      mount.__ticker = setInterval(() => { renderCalendar($('newsCalendar')); updateRiskBanner(); }, 30000);
    }
    renderResult(host);
    // contoh siap pakai
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth() + 1;
    if (input && !input.value) input.placeholder = `NFP ${String(today.getDate()).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
  }

  window.PPKNews = { mount, run, analyze, renderResult, renderCalendar, updateRiskBanner, upcoming, refreshCalendar, events: EVENTS };
  calRestore();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { mount(); refreshCalendar(null); });
  else { mount(); refreshCalendar(null); }
})();
