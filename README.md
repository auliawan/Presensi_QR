# Presensi QR

Aplikasi web presensi multi-pengguna berbasis QR code. Setiap workspace terpisah dengan isolasi data menggunakan Supabase Row Level Security (RLS).

## Fitur utama

- **Autentikasi & workspace:** Login, registrasi, reset password, dan perpindahan workspace. Pembuatan workspace baru memerlukan persetujuan superadmin; undangan admin via email aktif otomatis.
- **Peserta & QR:** CRUD peserta, impor massal CSV (`nama,id,kelompok`), token QR acak 32 karakter, unduh PNG per peserta, unduh ZIP, dan cetak kartu A4.
- **Scan presensi:** Kamera belakang default di HP (`html5-qrcode`), mode antrian cepat, anti-duplikat per hari (`Asia/Jakarta`), bunyi bip & getar, serta input manual cadangan.
- **Rekap & ekspor:** Filter tanggal, rentang tanggal, kelompok, pencarian, ringkasan hadir/belum hadir, ubah status (`hadir`/`izin`/`sakit`/`alpa`), dan unduh laporan CSV/Excel.
- **Tim & pengaturan:** Ubah nama workspace, undang anggota admin via email, keluarkan anggota, dan kelola undangan tertunda.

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

## Deploy

Deploy ke Vercel lewat GitHub (HTTPS aktif otomatis untuk akses kamera di HP).
