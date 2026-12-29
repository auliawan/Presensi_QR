# PRD — Aplikasi Web Presensi Berbasis QR Code

## 1. Ringkasan Produk

Aplikasi web presensi multi-pengguna: banyak orang bisa mendaftar dan
masing-masing mengelola presensinya sendiri dalam satu aplikasi yang sama.
Setiap pengguna memiliki workspace (ruang kerja) sendiri berisi peserta dan
data presensinya, terpisah total dari workspace pengguna lain. Skala per
workspace 30–100 peserta.
Peserta memiliki QR code pribadi berisi identitasnya. Admin/petugas membuka
halaman scan, peserta menunjukkan QR, kamera membaca, dan data presensi
(nama, ID, tanggal, jam) langsung tersimpan ke database. Admin dapat melihat
rekap dan mengunduh laporan presensi (CSV/Excel) per tanggal.

Masalah yang diselesaikan: presensi manual di kertas lambat, mudah titip
absen, dan rekapnya harus diketik ulang.

## 2. Pengguna dan Peran

Aplikasi dipakai banyak pengguna terdaftar, tetapi membuat workspace
sendiri TIDAK otomatis. Workspace baru hanya boleh dibuat setelah
disetujui pemilik aplikasi (superadmin). Pengguna yang belum disetujui
hanya bisa masuk ke workspace tempat ia diundang sebagai admin; tanpa
undangan dan tanpa persetujuan, ia tidak punya workspace apa pun dan
melihat halaman "menunggu persetujuan".

- **Pemilik aplikasi (superadmin)**: satu akun khusus (email pemilik
  aplikasi) yang menyetujui atau menolak permintaan membuat workspace.
  Persetujuan dikelola dari halaman khusus superadmin di aplikasi, yang
  juga punya tab kontrol untuk melihat semua pengguna dan workspace
  serta mengelola admin (mengeluarkan admin dari workspace).
- **Pemilik workspace (owner)**: pengguna yang permintaan workspace-nya
  disetujui superadmin. Satu akun boleh memiliki workspace tanpa batas
  jumlah (unlimited), tetapi setiap workspace baru tetap wajib
  disetujui superadmin. Bisa semua hal di workspace-nya: kelola
  peserta, kategori, scan, rekap, laporan, pengumuman, dan mengundang
  anggota tim.
- **Anggota tim (admin)**: orang yang diundang owner lewat email untuk
  membantu scan dan melihat rekap di workspace yang sama. Tidak bisa
  menghapus workspace atau mengeluarkan owner.
- **Peserta**: memiliki QR code pribadi dan ID peserta. Peserta bisa
  masuk ke halaman peserta hanya dengan ID (plus kode workspace) atau
  dengan scan QR-nya sendiri, untuk melihat statistik kehadiran
  pribadinya dan pengumuman workspace. Peserta tidak punya akun email
  dan tidak bisa mengubah data apa pun.

Isolasi data wajib: pengguna hanya bisa melihat dan mengubah data workspace
miliknya atau workspace tempat ia menjadi anggota tim. Data workspace lain
tidak boleh bocor lewat halaman, API, maupun tebakan ID.

## 3. Fitur Inti (MVP)

### 3.1 Manajemen Peserta
- Tambah, ubah, hapus peserta: nama lengkap, ID unik (NIM/nomor anggota),
  kelompok/kelas (opsional).
- Kategori peserta bebas ditambah pengguna (mis. Kajian Bapak, Kajian
  Ibu, Remaja, Panitia). Satu peserta bisa masuk banyak kategori
  sekaligus. Kategori bisa ditambah, diubah namanya, dan dihapus tanpa
  menghapus pesertanya. Filter peserta dan rekap bisa per kategori.
- Impor peserta massal dari file CSV (kolom: nama, id, kelompok).
- Setiap peserta otomatis mendapat QR code berisi token unik acak
  (BUKAN nama/ID mentah, agar tidak bisa ditebak/dipalsukan).
- Unduh QR per peserta (PNG) dan unduh semua QR dalam satu file ZIP
  atau halaman cetak A4 berisi grid kartu QR + nama.

### 3.2 Scan Presensi
- Halaman scan memakai kamera perangkat (HP/laptop), library
  `html5-qrcode`. Kamera belakang jadi default di HP.
- Sekali scan terbaca: tampilkan nama peserta besar di layar, bunyi bip,
  getar singkat (navigator.vibrate), lalu kamera siap scan berikutnya
  tanpa klik apa pun (mode antrian cepat).
- Anti-duplikat: peserta yang sama tidak bisa tercatat dua kali pada
  tanggal yang sama. Jika scan ulang, tampilkan peringatan
  "Sudah presensi pukul HH:MM" dengan warna berbeda, data tidak dobel.
- QR tidak dikenal/token tidak valid: tampilkan pesan error jelas,
  jangan simpan apa pun.
- Input manual cadangan: ketik ID peserta bila kamera/QR bermasalah,
  hasil catatannya sama persis dengan scan.
- Status presensi: Hadir (default). Admin dapat mengubah status catatan
  menjadi Izin/Sakit/Alpa dari halaman rekap.

### 3.3 Rekap dan Laporan
- Tabel presensi: tanggal, jam, ID, nama, kelompok, status.
- Filter: per tanggal, rentang tanggal, kelompok, dan pencarian nama/ID.
- Ringkasan hari ini: total peserta, hadir, belum hadir, persentase.
- Daftar "belum hadir hari ini" (peserta terdaftar yang belum tercatat).
- Unduh laporan CSV dan Excel (.xlsx) sesuai filter aktif.
  Nama file: `laporan-presensi-YYYY-MM-DD.csv`.
- Hapus/koreksi satu catatan (dengan konfirmasi).

### 3.4 Akun Pengguna dan Workspace
- Registrasi dan login dengan email + password (Supabase Auth).
  Verifikasi email bila diaktifkan di Supabase.
- Saat registrasi, workspace TIDAK otomatis dibuat. Pengguna mengajukan
  permintaan membuat workspace (nama workspace yang diinginkan) dan
  menunggu persetujuan superadmin. Selama belum disetujui, pengguna
  hanya bisa mengakses workspace tempat ia diundang sebagai admin;
  bila tidak ada undangan, tampil halaman menunggu persetujuan.
- Superadmin melihat daftar permintaan yang masuk dan menyetujui atau
  menolaknya. Persetujuan membuat workspace dengan pengguna tersebut
  sebagai owner. Penolakan tidak membuat workspace apa pun.
- Satu akun boleh mengajukan dan memiliki workspace tanpa batas jumlah;
  setiap pengajuan tetap menunggu persetujuan superadmin. Pengguna yang
  sudah punya workspace tetap bisa mengajukan workspace berikutnya dari
  aplikasi.
- Nama workspace bisa diubah owner di pengaturan.
- Pengguna bisa menjadi anggota di lebih dari satu workspace (miliknya
  sendiri dan undangan orang lain) dan berpindah workspace lewat
  pemilih workspace di navigasi.
- Undang anggota tim lewat email; undangan diterima saat email tersebut
  registrasi/login. Owner bisa mengeluarkan anggota tim.
- Semua halaman aplikasi (scan, peserta, rekap, laporan) terkunci
  tanpa login dan hanya menampilkan data workspace aktif.
- Lupa password lewat email reset bawaan Supabase, termasuk halaman
  untuk mengatur password baru setelah klik tautan reset. Pengguna yang
  sedang login bisa mengganti password dari pengaturan akun.
- Tab kontrol superadmin: daftar semua pengguna terdaftar, daftar semua
  workspace beserta owner dan jumlah anggotanya, dan kemampuan
  mengeluarkan admin dari workspace mana pun. Hanya superadmin yang
  bisa membuka dan memakai tab ini, ditegakkan di database.

### 3.5 Halaman Peserta dan Pengumuman
- Peserta masuk tanpa akun email: ketik kode workspace + ID peserta,
  atau scan QR pribadinya dengan kamera HP. QR berisi token acak yang
  sekaligus mengidentifikasi workspace-nya.
- Setelah masuk, peserta melihat statistik kehadiran pribadinya saja:
  total hadir, izin, sakit, alpa, persentase kehadiran, dan riwayat
  tanggal kehadiran terakhir.
- Pengumuman per workspace dibuat, diubah, dan dihapus oleh owner/admin
  workspace tersebut (judul, isi, tanggal). Peserta melihat pengumuman
  workspace-nya di halaman peserta.
- Halaman peserta hanya bisa membaca data peserta itu sendiri dan
  pengumuman workspace-nya. Tidak ada akses ke peserta lain, rekap,
  atau pengaturan. Akses peserta ditegakkan di database (RPC/RLS),
  bukan hanya disembunyikan di tampilan.

## 4. Di Luar Cakupan MVP (Jangan Dibuat Dulu)

- Akun email untuk peserta (peserta cukup ID/QR, lihat Bagian 3.5).
- Notifikasi WhatsApp/email.
- GPS/geofencing, foto wajah, sidik jari.
- Aplikasi mobile native.

## 5. Model Data

```
workspaces
  id            uuid, primary key
  owner_id      uuid, FK -> auth.users
  name          text
  created_at    timestamptz

workspace_members
  workspace_id  uuid, FK -> workspaces
  user_id       uuid, FK -> auth.users
  role          enum: owner | admin
  primary key (workspace_id, user_id)

participants
  id            uuid, primary key
  workspace_id  uuid, FK -> workspaces
  external_id   text, unique        -- NIM/nomor anggota
  name          text
  group_name    text, nullable
  qr_token      text, unique        -- token acak 32 karakter
  created_at    timestamptz

attendance
  id            uuid, primary key
  workspace_id  uuid, FK -> workspaces
  participant_id uuid, FK -> participants
  date          date                -- tanggal presensi (zona Asia/Jakarta)
  checked_in_at timestamptz
  status        enum: hadir | izin | sakit | alpa
  method        enum: qr | manual
  unique(participant_id, date)      -- kunci anti-duplikat di database

workspace_invites
  workspace_id  uuid, FK -> workspaces
  email         text                -- email yang diundang (huruf kecil)
  role          enum: admin
  created_at    timestamptz
  primary key (workspace_id, email)

workspace_requests
  id            uuid, primary key
  user_id       uuid, FK -> auth.users
  workspace_name text               -- nama workspace yang diajukan
  status        enum: pending | approved | rejected
  created_at    timestamptz

categories
  id            uuid, primary key
  workspace_id  uuid, FK -> workspaces
  name          text                -- bebas ditambah pengguna
  created_at    timestamptz
  unique(workspace_id, name)

participant_categories
  participant_id uuid, FK -> participants
  category_id    uuid, FK -> categories
  primary key (participant_id, category_id)

announcements
  id            uuid, primary key
  workspace_id  uuid, FK -> workspaces
  title         text
  body          text
  created_at    timestamptz
  updated_at    timestamptz
```

Aturan penting:
- Anti-duplikat ditegakkan oleh constraint database
  `unique(participant_id, date)`, bukan hanya logika di frontend.
- `external_id` unik per workspace: `unique(workspace_id, external_id)`,
  karena NIM yang sama boleh ada di workspace berbeda.
- Row Level Security: baris participants dan attendance hanya bisa
  diakses pengguna yang tercatat di workspace_members untuk
  workspace_id baris tersebut. Ini yang menjaga data antar pengguna
  tidak tercampur.
- workspace_requests: pengguna hanya bisa membuat dan membaca
  permintaannya sendiri; hanya superadmin yang bisa membaca semua
  permintaan dan mengubah statusnya. Persetujuan membuat workspace +
  keanggotaan owner secara atomik, dan hanya superadmin yang bisa
  memicunya. Pemeriksaan superadmin ditegakkan di database, bukan
  hanya di tampilan. Tidak ada batas jumlah workspace per akun.
- categories, participant_categories, announcements: hanya anggota
  workspace terkait yang bisa membaca/mengubahnya lewat RLS. Halaman
  peserta mengakses statistik dan pengumuman lewat RPC khusus yang
  hanya mengembalikan data peserta yang ID/token-nya cocok.

## 6. Stack Teknis yang Diminta

- Frontend: React + Vite + TypeScript, Tailwind CSS.
- Scan QR: `html5-qrcode`. Generate QR: `qrcode`.
- Database + auth: Supabase (Postgres + Supabase Auth). Row Level
  Security aktif di semua tabel dengan kebijakan berbasis keanggotaan
  workspace (lihat Bagian 5).
- Export Excel: `xlsx` (SheetJS). CSV dibuat manual.
- Deploy: Vercel. HTTPS wajib (kamera tidak jalan di HTTP).
- Zona waktu semua tampilan dan penentuan tanggal: Asia/Jakarta.

## 7. Aturan Desain (Anti AI-Slop)

- Bahasa UI: Bahasa Indonesia, kalimat pendek dan konkret.
  Dilarang teks generik seperti "Selamat datang di dashboard Anda",
  "Kelola data dengan mudah dan efisien", lorem ipsum, dan statistik palsu.
- Warna: satu warna aksen saja (pilih biru tua #1D4ED8), latar putih/abu
  sangat muda, teks hampir hitam. Dilarang gradasi ungu-biru, glassmorphism,
  bayangan berlebihan, dan emoji sebagai ikon.
- Tipografi: satu font sans (Inter), ukuran judul halaman maksimal 24px,
  tidak ada huruf kapital semua kecuali label kecil.
- Layout: sidebar/navigasi sederhana (Scan, Rekap, Peserta, Laporan)
  plus pemilih workspace dan nama pengguna yang sedang login,
  tabel data rapat dan terbaca, tombol aksi jelas. Radius sudut kecil
  (6–8px), bukan kartu membulat besar di mana-mana.
- Keadaan kosong (empty state) harus jujur dan membantu, contoh:
  "Belum ada presensi hari ini. Buka halaman Scan untuk mulai."
- Semua angka di layar harus dari data asli database, tidak ada angka contoh.
- Responsif HP: halaman scan dan tombol harus nyaman satu tangan.

## 8. Alur Pengguna Utama

1. Pengguna registrasi → mengajukan permintaan workspace → superadmin
   menyetujui → workspace terbuat, pengguna menjadi owner → undang
   anggota tim bila perlu → tambah/impor peserta → bagikan QR.
   Pengguna yang diundang sebagai admin langsung masuk workspace
   undangan tanpa perlu persetujuan.
2. Admin login, memilih workspace aktif → halaman Scan → kamera menyala.
3. Peserta menunjukkan QR → terbaca < 1 detik → nama tampil + bip →
   data tersimpan → siap peserta berikutnya.
4. Selesai sesi, admin membuka Rekap, memeriksa yang belum hadir,
   mengubah status bila perlu, lalu mengunduh laporan hari itu.

## 9. Kriteria Selesai (Acceptance Criteria)

- [ ] Scan QR peserta valid mencatat presensi dengan jam yang benar
      (Asia/Jakarta) dan tampil di rekap tanpa refresh manual.
- [ ] Scan QR yang sama dua kali di hari yang sama tidak membuat data
      dobel dan menampilkan peringatan berisi jam presensi pertama.
- [ ] QR acak/tidak terdaftar ditolak dengan pesan error, tidak tersimpan.
- [ ] Impor CSV 30 peserta berhasil; QR tiap peserta bisa diunduh dan
      terbaca kamera HP biasa.
- [ ] Laporan CSV dan Excel terunduh sesuai filter, isinya cocok dengan
      tabel rekap, terbuka rapi di Excel/Google Sheets.
- [ ] Tanpa login, halaman scan/rekap tidak bisa diakses.
- [ ] Dua pengguna berbeda yang registrasi mendapat workspace terpisah;
      peserta dan presensi pengguna A tidak terlihat oleh pengguna B,
      termasuk bila B menebak ID data A.
- [ ] Pengguna baru yang registrasi tidak otomatis punya workspace;
      ia hanya bisa masuk workspace undangan, atau menunggu persetujuan
      superadmin untuk membuat workspace sendiri. Setelah disetujui,
      workspace-nya terbuat dan ia menjadi owner.
- [ ] Anggota tim yang diundang bisa scan dan melihat rekap workspace
      tersebut, dan kehilangan akses setelah dikeluarkan owner.
- [ ] Satu akun bisa mengajukan dan memiliki lebih dari satu workspace
      (tanpa batas), masing-masing tetap disetujui superadmin.
- [ ] Kategori bisa ditambah bebas; satu peserta bisa masuk beberapa
      kategori; filter peserta/rekap per kategori bekerja.
- [ ] Reset password lewat email dan ganti password saat login bekerja;
      tab kontrol superadmin hanya bisa dibuka superadmin dan bisa
      mengeluarkan admin dari workspace.
- [ ] Peserta bisa masuk halaman peserta dengan kode workspace + ID
      atau scan QR sendiri, melihat statistik kehadiran pribadinya dan
      pengumuman workspace-nya, tanpa bisa melihat data peserta lain.
- [ ] Aplikasi berjalan di HP Android lewat URL HTTPS Vercel, kamera
      belakang terpakai, scan beruntun 10 orang tanpa macet.

## 10. Instruksi untuk AI di Antigravity

- Skill: hanya gunakan skill yang ada di folder `.agents/skills/` di
  proyek ini. Skill yang terpasang: `ponytail` (kode sesederhana
  mungkin, jangan menulis kode yang tidak perlu), `taste-skill`
  (tampilan tidak generik, ikuti juga aturan desain Bagian 7), dan
  `caveman` (jawaban dan laporan singkat, tanpa basa-basi). Jangan
  memasang, mengunduh, atau mencari skill lain dari internet, dan
  jangan memakai skill global di luar folder proyek ini. Baca skill
  yang relevan dengan tahap yang sedang dikerjakan saja, tidak perlu
  membaca semuanya setiap saat.
- Kerjakan bertahap per fitur di Bagian 3, jangan sekaligus semua.
  Urutan: (1) skema database + auth + workspace + RLS, (2) CRUD peserta
  + generate QR, (3) halaman scan + anti-duplikat, (4) rekap + filter,
  (5) export, (6) undang anggota tim, (7) persetujuan pembuatan
  workspace oleh superadmin (registrasi tidak lagi otomatis membuat
  workspace; tanpa persetujuan pengguna hanya masuk lewat undangan),
  (8) workspace unlimited per akun (tetap persetujuan superadmin),
  (9) kategori peserta bebas, banyak kategori per peserta,
  (10) reset/ganti password + tab kontrol superadmin,
  (11) halaman peserta (login ID/scan QR, statistik, pengumuman).
- Setelah tiap tahap, berhenti dan laporkan cara mengetesnya.
- Jangan menambah fitur di luar PRD ini tanpa bertanya.
- Jangan memakai data dummy/seed palsu di tampilan; data contoh hanya
  untuk tes dan harus diberi label jelas.
- Jika ada keputusan yang tidak tertulis di PRD (nama tabel, struktur
  folder), pilih yang paling sederhana dan sebutkan pilihanmu.
