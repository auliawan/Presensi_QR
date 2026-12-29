import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatAuthError } from '../lib/authErrors';

interface ResetPasswordPageProps {
  client: SupabaseClient;
  hasSession: boolean;
  linkError: string | null;
  onDone: () => void;
}

export function ResetPasswordPage({
  client,
  hasSession,
  linkError,
  onDone,
}: ResetPasswordPageProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [succeeded, setSucceeded] = useState(false);

  const invalidLink = Boolean(linkError) || !hasSession;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError('Password minimal 6 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) {
        setError(formatAuthError(updateError.message));
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setSucceeded(true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6">
        <div className="mb-5">
          <div className="mb-3 text-xs font-medium uppercase tracking-wider text-slate-500">
            Presensi QR
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Atur password baru
          </h1>
        </div>

        {succeeded ? (
          <div className="space-y-4">
            <div
              role="status"
              className="rounded-md border border-green-200 bg-green-50 px-3 py-2.5 text-sm text-green-800"
            >
              Password berhasil diperbarui. Anda dapat melanjutkan ke aplikasi.
            </div>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover"
            >
              Lanjut ke aplikasi
            </button>
          </div>
        ) : invalidLink ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
            >
              {linkError ??
                'Tautan reset password tidak valid atau sudah kedaluwarsa. Minta tautan baru dari halaman masuk.'}
            </div>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover"
            >
              Kembali ke halaman masuk
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
            <p className="text-sm text-slate-600">
              Masukkan password baru untuk akun Anda (minimal 6 karakter).
            </p>

            <div>
              <label
                htmlFor="reset-password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Password baru
              </label>
              <input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            </div>

            <div>
              <label
                htmlFor="reset-password-confirm"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Konfirmasi password baru
              </label>
              <input
                id="reset-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi password baru"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {submitting ? 'Menyimpan...' : 'Simpan password baru'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
