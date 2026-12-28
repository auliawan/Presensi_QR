import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AuthForm } from './components/AuthForm';
import { WorkspaceShell } from './components/WorkspaceShell';
import { isSupabaseConfigured, supabase } from './lib/supabase';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(isSupabaseConfigured);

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
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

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

  if (!session) {
    return <AuthForm client={supabase} />;
  }

  return <WorkspaceShell client={supabase} session={session} />;
}
