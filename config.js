// ProjectPrivateKey browser configuration. This publishable key is designed for client use with RLS.
// Never put a Supabase secret/service-role key in this file.
window.APP_CONFIG = {
  supabaseUrl: "https://xktjtnxwukvgdtuptzkm.supabase.co",
  supabaseAnonKey: "sb_publishable_ruIgtVvVs6DAJ5ktGIxSGQ_3lYPNsy-",
  adminFunctionUrl: "",
  // Opsional: isi kalau Edge Function scanner dipasang dengan nama lain.
  // Kosong = otomatis pakai <supabaseUrl>/functions/v1/scanner-data (disarankan).
  scannerFunctionUrl: "",
  // Opsional: isi kalau memakai Edge Function terpisah bernama "register-member".
  registerFunctionUrl: "",
  // Opsional: isi kalau memakai Edge Function AI terpisah bernama "ai-helper".
  // Kunci API (AI_KEY) disimpan di Supabase Secrets, BUKAN di file ini.
  aiFunctionUrl: "",
  // AI DARING BERBAYAR: biarkan false. Panel "Tanya AI" tetap jalan penuh dalam
  // MODE LOKAL GRATIS (menjawab dari data aplikasi, tanpa jaringan, tanpa biaya).
  // Ubah ke true HANYA kalau sudah memasang AI_KEY dan paham ada biaya per panggilan.
  aiEnabled: false,
  // Teks balasan "Tanya AI" kalau pertanyaannya tidak dikenali.
  // Diminta oleh member; ganti/tambah kalimat di sini kalau mau diubah lagi.
  // Bisa satu teks, atau dua bahasa (dipakai sesuai bahasa aplikasi: ID / EN).
  aiFallback: { id: "Aku Tidak Tahu Kontol", en: "I Do Not Know" },
  // Nomor WhatsApp admin untuk tombol bantuan pendaftaran, format 08xx atau 62xx.
  // Nomor WhatsApp admin resmi (dipakai tombol bantuan daftar, tombol "Kirim bukti",
  // dan menu Membership). Boleh ditulis 08xx — kode menormalkan sendiri ke 62xx.
  adminWhatsapp: "0882-3806-9282",

  // ---- Identitas merek. Ubah bagian ini saja untuk membuat versi klien baru (white-label). ----
  branding: {
    name: "ProjectPrivateKey",          // nama yang tampil di header & halaman login
    mark: "PK",                         // 1–3 huruf di kotak logo (logo candle dipakai kalau tetap "PK")
    tagline: "MEMBER SIGNAL TERMINAL · XAU / BTC / US100", // teks kecil di bawah nama
    gateSub: "JUSTMARKETS COMMUNITY",   // sub-judul di halaman login
    symbol: "XAUUSD",                   // instrumen yang ditampilkan
    accent: "#1e88e5",                  // warna aksen utama (biru JM)
    accent2: "#0b5cad"                  // warna aksen kedua (gradien tombol)
  }
};
