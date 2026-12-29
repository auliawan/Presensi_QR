# Presensi QR

Aplikasi web presensi multi-pengguna berbasis QR code. Setiap workspace terpisah dengan isolasi data menggunakan Supabase Row Level Security (RLS).

## Fitur utama

- **Autentikasi & workspace:** Login, registrasi, lupa/reset password lewat email (dengan halaman khusus atur password baru), ganti password saat login, perpindahan workspace, dan pengajuan workspace baru tanpa batas jumlah per akun (setiap workspace tetap wajib disetujui superadmin; satu permintaan `pending` dalam satu waktu). Undangan admin via email aktif otomatis.
- **Peserta & QR:** CRUD peserta, kategori bebas (banyak kategori per peserta), filter kategori, impor massal CSV (`nama,id,kelompok`), token QR acak 32 karakter, unduh PNG per peserta, unduh ZIP, dan cetak kartu A4.
- **Scan presensi:** Kamera belakang default di HP (`html5-qrcode`), mode antrian cepat, anti-duplikat per hari (`Asia/Jakarta`), bunyi bip & getar, serta input manual cadangan.
- **Rekap & ekspor:** Filter tanggal, rentang tanggal, kelompok, kategori, pencarian, ringkasan hadir/belum hadir, ubah status (`hadir`/`izin`/`sakit`/`alpa`), dan unduh laporan CSV/Excel.
- **Tim & pengaturan:** Ubah nama workspace, undang anggota admin via email, keluarkan anggota, kelola undangan tertunda, dan ganti password akun.
- **Kontrol superadmin:** Khusus akun superadmin — setujui/tolak permintaan workspace, lihat daftar pengguna terdaftar dan semua workspace, serta keluarkan admin dari workspace mana pun.
- **Halaman peserta & pengumuman:** Peserta masuk tanpa akun email lewat **kode workspace + ID peserta** atau **scan QR pribadi** untuk melihat QR presensi pribadi (bisa diunduh PNG), statistik kehadiran pribadi, riwayat terbaru, dan pengumuman workspace (read-only, diakses melalui RPC `SECURITY DEFINER` tanpa membuka akses tabel ke `anon`). Owner/admin dapat mengelola pengumuman di menu **Pengumuman**.

## Stack

- React, Vite, TypeScript, Tailwind CSS
- Supabase (Postgres, Auth, RLS)
- `html5-qrcode`, `qrcode`, `jszip`, `xlsx`
- Zona waktu tampilan dan tanggal: `Asia/Jakarta`

## Menjalankan secara lokal

1. Pasang dependensi:
   ```bash
   npm install
   ```
2. Salin `.env.example` menjadi `.env`, lalu isi nilainya dari project Supabase Anda.
3. Jalankan SQL schema di Supabase (lihat bagian **Skema database** di bawah).
4. Jalankan server pengembangan:
   ```bash
   npm run dev
   ```
5. Build produksi:
   ```bash
   npm run build
   ```

## Environment variables

Isi di file `.env` (lokal) dan di Vercel (**Settings → Environment Variables**):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Jangan pernah meng-commit file `.env` ke repository.

## Skema database

- Install baru: jalankan seluruh isi `supabase/schema.sql` di **Supabase Dashboard → SQL Editor**.
- Migrasi bertahap yang sudah dijalankan pada database existing:
  - `supabase/stage6_team_invites.sql`
  - `supabase/stage7_workspace_approval.sql`
  - `supabase/stage9_categories.sql`
  - `supabase/stage9_fix_participant_categories_rls.sql`
  - `supabase/stage10_superadmin_control.sql`
  - `supabase/stage10_fix_superadmin_rpc_types.sql`
  - `supabase/stage11_participant_portal.sql`
  - `supabase/stage11_add_portal_qr.sql`

## Deploy

Deploy ke Vercel lewat GitHub (HTTPS aktif otomatis untuk akses kamera di HP).
Tambahkan URL berikut di **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs** agar tautan reset password bekerja:

- `http://localhost:5173/?mode=reset-password`
- `https://<domain-vercel-anda>/?mode=reset-password`
