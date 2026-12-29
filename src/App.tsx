import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AuthForm } from './components/AuthForm';
import { ParticipantPortalPage } from './components/ParticipantPortalPage';
import { ResetPasswordPage } from './components/ResetPasswordPage';
import { WorkspaceShell } from './components/WorkspaceShell';
import { isSupabaseConfigured, supabase } from './lib/supabase';

function readRecoveryState(): { active: boolean; linkError: string | null } {
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const isResetPath =
    search.get('mode') === 'reset-password' ||
    search.get('type') === 'recovery' ||
    hash.get('type') === 'recovery';

  const errorCode = hash.get('error_code') ?? search.get('error_code');
  const errorParam = hash.get('error') ?? search.get('error');
  if (errorParam || errorCode) {
    return {
      active: true,
      linkError:
        'Tautan reset password tidak valid atau sudah kedaluwarsa. Minta tautan baru dari halaman masuk.',
    };
  }

  return { active: isResetPath, linkError: null };
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(isSupabaseConfigured);
  const [recovery, setRecovery] = useState<{
    active: boolean;
    linkError: string | null;
  }>(() => readRecoveryState());
  const [participantMode, setParticipantMode] = useState<boolean>(
    () => new URLSearchParams(window.location.search).get('mode') === 'peserta'
  );

  useEffect(() => {
    if (!supabase) return;

    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setCheckingSession(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        setRecovery({ active: true, linkError: null });
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  function exitRecoveryMode() {
    window.history.replaceState({}, document.title, window.location.pathname);
    setRecovery({ active: false, linkError: null });
  }

  if (!supabase) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6">
          <h1 className="text-xl font-semibold text-slate-900">
            Konfigurasi Supabase belum diisi
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Salin <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">.env.example</code> menjadi{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">.env</code>, isi{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">VITE_SUPABASE_URL</code> dan{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">VITE_SUPABASE_ANON_KEY</code>, lalu jalankan ulang{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">npm run dev</code>.
          </p>
        </div>
      </main>
    );
  }

  if (checkingSession) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Memuat sesi...
      </main>
    );
  }

  function openParticipantPortal() {
    window.history.replaceState({}, document.title, `${window.location.pathname}?mode=peserta`);
    setParticipantMode(true);
  }

  function closeParticipantPortal() {
    window.history.replaceState({}, document.title, window.location.pathname);
    setParticipantMode(false);
  }

  if (recovery.active) {
    return (
      <ResetPasswordPage
        client={supabase}
        hasSession={Boolean(session)}
        linkError={recovery.linkError}
        onDone={exitRecoveryMode}
      />
    );
  }

  if (participantMode) {
    return (
      <ParticipantPortalPage
        client={supabase}
        onBackToLogin={closeParticipantPortal}
      />
    );
  }

  if (!session) {
    return (
      <AuthForm
        client={supabase}
        onOpenParticipantPortal={openParticipantPortal}
      />
    );
  }

  return <WorkspaceShell client={supabase} session={session} />;
}
