import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatAuthError } from '../lib/authErrors';

type AuthMode = 'login' | 'register' | 'reset';

interface AuthFormProps {
  client: SupabaseClient;
  onOpenParticipantPortal: () => void;
}

export function AuthForm({ client, onOpenParticipantPortal }: AuthFormProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function switchMode(next: AuthMode) {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Email wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        const { error: signInError } = await client.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) setError(formatAuthError(signInError.message));
        return;
      }

      if (mode === 'register') {
        const cleanName = fullName.trim();
        if (!cleanName) {
          setError('Nama lengkap wajib diisi.');
          return;
        }
        if (password.length < 6) {
          setError('Password minimal 6 karakter.');
          return;
        }
        const { data, error: signUpError } = await client.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { full_name: cleanName },
          },
        });
        if (signUpError) {
          setError(formatAuthError(signUpError.message));
          return;
        }
        if (data.user && !data.session) {
          setNotice(
            'Akun dibuat. Cek email Anda untuk konfirmasi sebelum masuk. Setelah masuk, ajukan permintaan workspace atau buka workspace undangan.'
          );
          setPassword('');
        }
        return;
      }

      const { error: resetError } = await client.auth.resetPasswordForEmail(
        cleanEmail,
        { redirectTo: `${window.location.origin}/?mode=reset-password` }
      );
      if (resetError && resetError.message.toLowerCase().includes('rate limit')) {
        setError(formatAuthError(resetError.message));
        return;
      }
      setNotice(
        'Jika email terdaftar, tautan reset password telah dikirim. Periksa kotak masuk atau folder spam.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  const title =
    mode === 'login'
      ? 'Masuk ke Presensi QR'
      : mode === 'register'
        ? 'Daftar akun baru'
        : 'Reset password';

  const subtitle =
    mode === 'login'
      ? 'Akses workspace presensi Anda.'
      : mode === 'register'
        ? 'Pembuatan workspace baru memerlukan persetujuan pemilik aplikasi. Undangan admin aktif otomatis.'
        : 'Masukkan email akun Anda untuk menerima tautan reset password.';

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6">
        <div className="mb-6">
          <div className="mb-3 text-xs font-medium uppercase tracking-wider text-slate-500">
            Presensi QR
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {title}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {mode === 'register' && (
            <div>
              <label
                htmlFor="full-name"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Nama lengkap
              </label>
              <input
                id="full-name"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            </div>
          )}

          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@domain.com"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              required
            />
          </div>

          {mode !== 'reset' && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-slate-700"
                >
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs font-medium text-accent hover:text-accent-hover"
                  >
                    Lupa password?
                  </button>
                )}
              </div>
              <input
                id="password"
                type="password"
                autoComplete={
                  mode === 'login' ? 'current-password' : 'new-password'
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  mode === 'register' ? 'Minimal 6 karakter' : 'Password Anda'
                }
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-slate-800"
            >
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-hover focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting
              ? 'Memproses...'
              : mode === 'login'
                ? 'Masuk'
                : mode === 'register'
                  ? 'Daftar akun'
                  : 'Kirim tautan reset'}
          </button>
        </form>

        <div className="mt-5 space-y-2 border-t border-slate-200 pt-4 text-center text-sm text-slate-600">
          <div>
            {mode === 'login' ? (
              <>
                Belum punya akun?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-medium text-accent hover:text-accent-hover"
                >
                  Daftar
                </button>
              </>
            ) : (
              <>
                Sudah punya akun?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-medium text-accent hover:text-accent-hover"
                >
                  Masuk
                </button>
              </>
            )}
          </div>
          <div>
            <button
              type="button"
              onClick={onOpenParticipantPortal}
              className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
            >
              Saya peserta (cek kehadiran & pengumuman)
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
