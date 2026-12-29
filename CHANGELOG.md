# Changelog

## 2026-12-29 — Tambahan Tahap 11: Tampilkan QR Pribadi & Unduh PNG di Portal Peserta

### Perubahan
- Halaman peserta sekarang menampilkan QR code pribadi berukuran besar (latar putih) lengkap dengan nama dan ID di bawahnya setelah peserta berhasil masuk (baik lewat **Kode & ID** maupun **Scan QR saya**), sehingga bisa langsung ditunjukkan ke petugas untuk dipindai.
- Ditambahkan tombol **Unduh PNG** untuk menyimpan QR pribadi.
- QR berisi `qr_token` yang sama persis dengan yang dipakai halaman **Scan** petugas.
- RPC portal peserta (`build_participant_portal_payload`) diperbarui agar hanya mengembalikan `qr_token` milik peserta yang cocok setelah validasi kode+ID atau token berhasil. Tetap tidak pernah mengembalikan token atau data peserta lain.

### Migrasi SQL
- `supabase/stage11_add_portal_qr.sql` (`create or replace function`, aman dijalankan ulang).
- `supabase/stage11_participant_portal.sql` dan `supabase/schema.sql` ikut diperbarui untuk instalasi baru.

### Cara tes
1. Jalankan `supabase/stage11_add_portal_qr.sql` di Supabase Dashboard → **SQL Editor**.
2. Buka halaman peserta (`Saya peserta`), masuk dengan **Kode workspace + ID peserta** yang valid.
3. Pastikan kartu **QR presensi saya** tampil besar dengan latar putih, nama, ID, dan tombol **Unduh PNG**.
4. Klik **Unduh PNG** dan pastikan file `.png` terunduh.
5. Dari sesi lain (atau perangkat lain), login sebagai owner/admin dan buka halaman **Scan**.
6. Pindai QR dari layar HP peserta (atau gambar PNG yang diunduh).
7. Pastikan presensi tercatat untuk peserta yang benar dengan jam WIB sesuai, dan di halaman rekap muncul tercatat dengan metode `QR`.

## 2026-12-29 — Perbaikan Bug Tahap 11: Syntax Error Tanda Kurung di SQL

### Bug
- Menjalankan `supabase/stage11_participant_portal.sql` gagal dengan error `42601: mismatched parentheses at or near ")"` pada baris `v_ext_id text := btrim(coalesce(participant_external_id, '')));`.

### Penyebab
- Kelebihan satu tanda kurung tutup `)` pada fungsi `get_participant_portal_by_code` (baik di `supabase/stage11_participant_portal.sql` maupun `supabase/schema.sql`).

### Perbaikan
- Menghapus satu `)` berlebih menjadi `v_ext_id text := btrim(coalesce(participant_external_id, ''));` di kedua file SQL.
- Audit keseimbangan tanda kurung di seluruh kedua file SQL: `0` error tersisa.
- Seluruh pernyataan di `supabase/stage11_participant_portal.sql` sudah idempoten (`if not exists`, `create or replace`, `drop policy if exists`, backfill hanya `where code is null or btrim(code) = ''`), sehingga aman dijalankan ulang dari atas tanpa menimpa kode workspace yang sudah ada.

### Cara tes
1. Jalankan ulang seluruh isi `supabase/stage11_participant_portal.sql` di Supabase Dashboard → **SQL Editor** dan pastikan berhasil tanpa error.
2. Pastikan kode workspace yang sudah ada tidak berubah, dan fungsi `get_participant_portal_by_code` serta `get_participant_portal_by_token` tersedia.

## 2026-12-29 — Tahap 11: Halaman Peserta & Pengumuman Workspace

### Perubahan
- **Kode workspace:** setiap workspace sekarang memiliki kode pendek unik 8 karakter (`workspaces.code`), dibuat otomatis untuk workspace lama maupun baru, dan tampil bagi owner di halaman **Pengaturan** dengan tombol **Salin**.
- **Halaman peserta (tanpa akun email):** tautan **Saya peserta (cek kehadiran & pengumuman)** di halaman login membuka halaman peserta mobile-first. Peserta bisa masuk dengan **(a) Kode workspace + ID peserta** atau **(b) Scan QR pribadi** (kamera belakang default).
- **Tampilan peserta read-only:** hanya menampilkan nama peserta, nama workspace, statistik pribadi (hadir, izin, sakit, alpa, persentase), 30 riwayat kehadiran terakhir (`Asia/Jakarta`), dan pengumuman workspace terbaru.
- **Pengumuman:** ditambahkan menu **Pengumuman** untuk owner/admin membuat, mengubah, dan menghapus pengumuman (`title`, `body`) khusus workspace aktif.
- **Keamanan database:** tidak ada `GRANT` tabel baru untuk role `anon`. Data peserta dan pengumuman hanya diakses lewat RPC `SECURITY DEFINER` (`get_participant_portal_by_code` dan `get_participant_portal_by_token`) yang tidak pernah mengembalikan peserta lain, `qr_token`, maupun data anggota workspace, serta selalu menampilkan pesan error generik jika kode/ID/QR tidak cocok.

### Migrasi SQL
- `supabase/stage11_participant_portal.sql` (jalankan di Supabase Dashboard → **SQL Editor**).
- `supabase/schema.sql` juga diperbarui untuk instalasi baru.

### Cara tes
1. Jalankan `supabase/stage11_participant_portal.sql` di Supabase Dashboard → **SQL Editor**.
2. Login sebagai owner, buka **Pengaturan**, catat **Kode workspace** (8 karakter).
3. Buka menu **Pengumuman**, buat 1–2 pengumuman, coba ubah dan hapus dengan konfirmasi.
4. Logout, klik **Saya peserta (cek kehadiran & pengumuman)** di halaman login.
5. Masuk dengan **Kode workspace + ID peserta** yang valid — pastikan hanya statistik, riwayat, dan pengumuman milik peserta/workspace tersebut yang tampil (read-only).
6. Tes **Scan QR saya** dengan kamera pada QR peserta valid — pastikan menampilkan data peserta yang sama.
7. **Tes negatif:** masukkan ID peserta valid dengan kode workspace yang salah — pastikan muncul pesan error generik yang tidak membocorkan bagian mana yang salah dan tidak menampilkan data peserta mana pun.

### Catatan deploy
- SQL: wajib jalankan `supabase/stage11_participant_portal.sql` di Supabase.
- Environment variables: tidak ada perubahan (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- Redeploy Vercel: **perlu** (push commit terbaru ke GitHub).
- Catatan keamanan: akses via kode workspace + ID peserta bersifat knowledge-based tanpa rate limit per-IP bawaan di RPC Postgres; batasi percobaan di layer edge/proxy (mis. Cloudflare/Vercel) jika aplikasi dibuka ke publik luas.

## 2026-12-29 — Perbaikan Bug Tahap 10: Tipe Kolom `RETURNS TABLE` RPC Superadmin

### Bug
- Tab **Pengguna** dan **Workspace** di kontrol superadmin gagal memuat dengan error `structure of query does not match function result type`.

### Penyebab
- Kolom `auth.users.email` bertipe `varchar(255)`, sedangkan `RETURNS TABLE` pada RPC PL/pgSQL (`admin_list_users`, `admin_list_workspaces`, `admin_get_workspace_members`) mendeklarasikan `text`; PL/pgSQL `RETURN QUERY` mewajibkan tipe kolom persis sama tanpa cast implisit.

### Perbaikan & Migrasi SQL
- File migrasi inkremental: `supabase/stage10_fix_superadmin_rpc_types.sql` (`create or replace function` dengan explicit cast `::uuid`, `::text`, `::timestamptz`, `::bigint`, `::public.workspace_role`).
- Pemeriksaan `is_superadmin()`, `revoke`/`grant`, dan proteksi penghapusan owner tetap sama.
- `supabase/stage10_superadmin_control.sql` dan `supabase/schema.sql` ikut diperbarui untuk instalasi baru.

### Cara tes
1. Jalankan `supabase/stage10_fix_superadmin_rpc_types.sql` di Supabase Dashboard → **SQL Editor**.
2. Login sebagai superadmin (`iqbalauliawan@gmail.com`), buka **Persetujuan**.
3. Klik sub-tab **Pengguna**: pastikan daftar pengguna muncul tanpa error dengan kolom email, tanggal daftar, jumlah workspace owner, dan jumlah workspace admin.
4. Klik sub-tab **Workspace**: pastikan semua workspace muncul tanpa error dengan nama, email owner, jumlah anggota, dan jumlah peserta.
5. Klik **Kelola anggota** pada salah satu workspace: pastikan daftar anggota (`admin_get_workspace_members`) terbuka tanpa error, owner tidak bisa dikeluarkan, dan admin bisa dikeluarkan.

## 2026-12-29 — Tahap 10: Layanan Password & Tab Kontrol Superadmin

### Perubahan
- **Lupa / reset password:** tautan **Lupa password?** di halaman login mengirim tautan reset Supabase (`resetPasswordForEmail`) tanpa membocorkan apakah email terdaftar. Ditambahkan halaman khusus **Atur password baru** (`ResetPasswordPage`) yang menangani sesi `PASSWORD_RECOVERY`, tautan kedaluwarsa/tidak valid, password lemah, dan konfirmasi password.
- **Ganti password saat login:** ditambahkan bagian **Ganti password akun** di halaman **Pengaturan** (berlaku untuk owner dan admin) dengan verifikasi password saat ini, password baru, dan konfirmasi.
- **Tab kontrol superadmin:** halaman **Persetujuan** khusus superadmin (`is_superadmin()`) kini memiliki 3 sub-tab: **Permintaan**, **Pengguna** (email, tanggal daftar, jumlah workspace owner/admin), dan **Workspace** (nama, email owner, jumlah anggota, jumlah peserta, serta aksi keluarkan admin dengan konfirmasi; owner tidak bisa dikeluarkan).
- Seluruh query dan aksi kontrol superadmin ditegakkan di database melalui RPC `SECURITY DEFINER` yang memeriksa `is_superadmin()` tanpa mengekspos password hash atau data internal auth.

### Migrasi SQL
- `supabase/stage10_superadmin_control.sql` (jalankan di Supabase Dashboard → **SQL Editor**).
- `supabase/schema.sql` juga diperbarui untuk instalasi baru.

### Cara tes
1. Jalankan `supabase/stage10_superadmin_control.sql` di Supabase Dashboard → **SQL Editor**.
2. Konfigurasi **Redirect URLs** di Supabase Authentication (lihat bagian **Catatan deploy** di bawah).
3. Tes **Lupa password?**: masukkan email terdaftar dan email tidak terdaftar — keduanya harus menampilkan pesan netral yang sama. Buka tautan dari email, pastikan halaman **Atur password baru** terbuka, tes password tidak cocok / < 6 karakter, lalu simpan password baru yang valid dan login ulang.
4. Tes tautan kedaluwarsa/rusak: buka URL dengan `?error=access_denied&error_code=otp_expired`, pastikan muncul pesan tautan tidak valid/kedaluwarsa dengan tombol kembali ke halaman masuk.
5. Tes **Ganti password akun** di **Pengaturan**: coba password saat ini yang salah (harus ditolak), lalu masukkan password saat ini yang benar + password baru, simpan, keluar, dan login dengan password baru.
6. Login sebagai superadmin (`iqbalauliawan@gmail.com`), buka **Persetujuan**, cek sub-tab **Pengguna** dan **Workspace**. Klik **Kelola anggota**, coba keluarkan seorang **admin** (konfirmasi **Ya**), dan pastikan **owner** tidak bisa dikeluarkan.
7. Dari DevTools Console sebagai non-superadmin, panggil RPC `admin_list_users`, `admin_list_workspaces`, `admin_get_workspace_members`, dan `admin_remove_workspace_admin` — semuanya harus ditolak dengan status `403` / `42501`.

### Catatan deploy
- SQL: wajib jalankan `supabase/stage10_superadmin_control.sql` di Supabase.
- Supabase Auth **URL Configuration → Redirect URLs** wajib menambahkan:
  - Lokal: `http://localhost:5173/?mode=reset-password` (atau `http://localhost:5173/**`)
  - Produksi: `https://<domain-vercel-anda>/?mode=reset-password` (atau `https://<domain-vercel-anda>/**`)
- Environment variables: tidak ada perubahan (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- Redeploy Vercel: **perlu** (push commit terbaru ke GitHub).

## 2026-12-29 — Perbaikan Bug Tahap 9: RLS Insert `participant_categories`

### Bug
- Saat menyimpan peserta dengan kategori dicentang, muncul error: `Peserta tersimpan, tetapi gagal menyimpan kategori: new row violates row-level security policy for table participant_categories`.

### Penyebab
- Policy `participant_categories_insert_member` sebelumnya memakai subquery `JOIN` langsung dengan nama kolom tanpa kualifikasi tabel (`participant_id`, `category_id`) di dalam `WITH CHECK` yang ikut mengevaluasi nested RLS pada `participants` dan `categories`.

### Perbaikan & Migrasi SQL
- File migrasi inkremental: `supabase/stage9_fix_participant_categories_rls.sql`.
- Menambahkan fungsi `SECURITY DEFINER` `public.can_link_participant_category(p_id, c_id)` yang secara eksplisit memastikan `participants` dan `categories` berada di `workspace_id` yang sama dan `auth.uid()` adalah anggota workspace tersebut.
- Menghapus dan membuat ulang policy `select`, `insert`, dan `delete` pada `participant_categories` dengan referensi kolom eksplisit (`participant_categories.participant_id`, `participant_categories.category_id`), serta memastikan `GRANT select, insert, delete` untuk `authenticated` (tanpa `UPDATE` karena tabel ini hanya join key).
- `supabase/stage9_categories.sql` dan `supabase/schema.sql` ikut diperbarui untuk instalasi baru.

### Cara tes
1. Jalankan `supabase/stage9_fix_participant_categories_rls.sql` di Supabase Dashboard → **SQL Editor**.
2. Buka halaman **Peserta**, tambah atau ubah peserta, centang 1–2 kategori, lalu simpan. Pastikan tersimpan tanpa error dan label kategori muncul di tabel.
3. Ubah pilihan kategori peserta (hapus centang satu, tambah yang lain), simpan, lalu refresh halaman dan pastikan perubahan tersimpan.
4. Pastikan isolasi tetap aman: lewat DevTools Console, coba insert `participant_id` dari Workspace A dengan `category_id` dari Workspace B — harus tetap ditolak dengan status `403`.

## 2026-12-29 — Tahap 9: Kategori Peserta Bebas

### Perubahan
- Ditambahkan tabel `categories` (unik per workspace) dan `participant_categories` (banyak kategori per peserta). Menghapus kategori hanya menghapus relasinya, tidak menghapus peserta.
- Halaman **Peserta**: panel **Kelola kategori** (tambah, ubah nama, hapus dengan konfirmasi), pilihan banyak kategori (checkbox) di form tambah/ubah peserta, kolom **Kategori** di tabel peserta, dan filter berdasarkan kategori.
- Halaman **Rekap**: filter **Kategori** yang bekerja bersama filter tanggal/rentang tanggal, kelompok, dan pencarian. Ringkasan harian menyesuaikan filter kelompok dan kategori. Kolom **Kategori** ditambahkan di tabel rekap serta di ekspor CSV dan Excel.
- Kolom `kelompok` (`group_name`) tetap ada seperti semula; perilaku impor CSV tidak diubah pada tahap ini.

### Migrasi SQL
- `supabase/stage9_categories.sql` (jalankan di Supabase Dashboard → SQL Editor).
- `supabase/schema.sql` juga diperbarui untuk instalasi baru.

### Cara tes
1. Jalankan `supabase/stage9_categories.sql` di Supabase Dashboard → SQL Editor.
2. Buka halaman **Peserta**, klik **Kategori**, tambahkan beberapa kategori (misal: `Kajian Bapak`, `Remaja`, `Panitia`). Coba tambah nama duplikat dan pastikan ditolak.
3. Ubah nama salah satu kategori dan pastikan nama di daftar berubah.
4. Tambah atau ubah peserta, centang lebih dari satu kategori, lalu simpan. Pastikan semua label kategori muncul di tabel peserta.
5. Gunakan dropdown **Semua kategori** di halaman **Peserta** dan pastikan daftar terfilter sesuai kategori yang dipilih.
6. Hapus satu kategori (konfirmasi **Ya**), lalu pastikan peserta yang sebelumnya memakai kategori tersebut tetap ada.
7. Buka halaman **Rekap**, pilih filter **Kategori** (gabungkan dengan filter tanggal/kelompok/pencarian), dan pastikan tabel, ringkasan, serta daftar **Belum hadir** ikut terfilter.
8. Klik **Unduh CSV** dan **Unduh Excel**, lalu pastikan kolom **Kategori** terisi dengan benar (dipisahkan koma jika lebih dari satu).

### Catatan deploy
- SQL: wajib jalankan `supabase/stage9_categories.sql` di Supabase sebelum memakai fitur ini.
- Environment variables: tidak ada perubahan (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- Redeploy Vercel: **perlu** (push commit terbaru ke GitHub).

## 2026-12-29 — Tahap 8: Workspace Unlimited per Akun

### Perubahan
- Semua pengguna yang sudah login (termasuk yang sudah memiliki satu atau lebih workspace) sekarang bisa mengajukan workspace baru kapan saja melalui tombol **+ Ajukan workspace baru** di bawah pemilih workspace.
- Formulir dan riwayat status permintaan tetap memakai komponen yang sama (`WorkspaceRequestCard`).
- Setiap pengajuan tetap wajib disetujui superadmin, dan setiap pengguna tetap hanya boleh memiliki satu permintaan `pending` dalam satu waktu.
- Alur persetujuan superadmin, klaim undangan admin, dan RLS tidak berubah.
- Verifikasi skema database (`workspaces`, `workspace_members`, `workspace_requests`, `approve_workspace_request`): tidak ada constraint, index, atau RPC yang membatasi satu workspace per owner.

### Migrasi SQL
- Tidak ada (skema Tahap 7 sudah mendukung banyak workspace per akun dengan batas satu permintaan `pending` per pengguna melalui `idx_workspace_requests_one_pending`).

### Cara tes
1. Login sebagai pengguna yang sudah memiliki minimal 1 workspace (owner).
2. Pastikan tombol **+ Ajukan workspace baru** muncul di bawah pemilih workspace di sidebar.
3. Klik **+ Ajukan workspace baru**, isi nama workspace baru (contoh: `Workspace Kedua`), lalu klik **Ajukan workspace**.
4. Pastikan muncul banner `Menunggu persetujuan superadmin` dan riwayat permintaan menampilkan permintaan baru berstatus `Menunggu persetujuan` (tanpa form kedua saat masih `pending`).
5. Login sebagai superadmin (`iqbalauliawan@gmail.com`), buka **Persetujuan**, lalu klik **Setujui** pada permintaan tersebut.
6. Kembali ke akun pemohon (klik **Muat ulang status** atau refresh halaman).
7. Pastikan workspace baru muncul di pemilih workspace dengan peran `(owner)`, workspace lama tetap ada dan terpisah datanya, dan tombol **+ Ajukan workspace baru** bisa dipakai lagi untuk mengajukan workspace ketiga.

### Catatan deploy
- Environment variables: tidak ada perubahan (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- Redeploy Vercel: **perlu** (push commit terbaru ke GitHub agar Vercel membangun ulang frontend).

## 2026-12-29 — Persiapan Deploy (setelah Tahap 7): Kecualikan `.agents/` dari Git

### Perubahan
- Folder `.agents/` ditambahkan ke `.gitignore` dan dihapus dari git index (file tetap ada di disk lokal).
- Commit awal diperbarui (amend) ke `b2533f5` agar riwayat repository tetap bersih dan ringkas (37 file ter-track, dari sebelumnya 3.627 file).
- Tidak ada perubahan fitur atau tampilan aplikasi.

### Migrasi SQL
- Tidak ada.

### Cara tes
1. Jalankan `git status` — pastikan working tree bersih.
2. Jalankan `git ls-files .agents` — pastikan tidak ada output.
3. Jalankan `git ls-files .env` — pastikan tidak ada output.
4. Jalankan `(git ls-files).Count` di PowerShell — pastikan jumlah file `37`.
5. Pastikan folder `.agents/` masih ada di disk (`Test-Path .agents` menghasilkan `True`).

### Catatan deploy
- Environment variables: tidak ada perubahan (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- Redeploy Vercel: tidak perlu (hanya perubahan file yang di-track git; push ke GitHub jadi jauh lebih cepat).
