import { useCallback, useEffect, useState } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { getJakartaDate } from '../lib/date';
import type { Workspace, WorkspaceMembership, WorkspaceRole } from '../types/db';
import { AnnouncementsPage } from './AnnouncementsPage';
import { ApprovalsPage } from './ApprovalsPage';
import { ParticipantsPage } from './ParticipantsPage';
import { RecapPage } from './RecapPage';
import { ScanPage } from './ScanPage';
import { SettingsPage } from './SettingsPage';
import { WorkspaceRequestCard } from './WorkspaceRequestCard';

interface WorkspaceShellProps {
  client: SupabaseClient;
  session: Session;
}

type NavKey =
  | 'scan'
  | 'rekap'
  | 'peserta'
  | 'pengumuman'
  | 'pengaturan'
  | 'persetujuan'
  | 'ajukan';

interface RawMembershipRow {
  role: WorkspaceRole;
  workspaces: Workspace | Workspace[] | null;
}

export function WorkspaceShell({ client, session }: WorkspaceShellProps) {
  const [memberships, setMemberships] = useState<WorkspaceMembership[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [isSuperadmin, setIsSuperadmin] = useState(false);
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [counts, setCounts] = useState<{
    participants: number | null;
    todayAttendance: number | null;
  }>({ participants: null, todayAttendance: null });
  const [activeNav, setActiveNav] = useState<NavKey>('peserta');
  const [signingOut, setSigningOut] = useState(false);

  const user = session.user;
  const userName =
    (typeof user.user_metadata?.full_name === 'string' &&
      user.user_metadata.full_name.trim()) ||
    user.email ||
    'Pengguna';
  const today = getJakartaDate();

  const loadWorkspaces = useCallback(async () => {
    setLoadingWorkspaces(true);
    setLoadError(null);

    // Convert any pending email invites matching the signed-in user into admin memberships.
    await client.rpc('claim_my_workspace_invites');

    const [membersRes, superadminRes] = await Promise.all([
      client
        .from('workspace_members')
        .select('role, workspaces ( id, owner_id, name, code, created_at )')
        .eq('user_id', user.id),
      client.rpc('is_superadmin'),
    ]);

    if (membersRes.error) {
      setLoadError(`Gagal memuat workspace: ${membersRes.error.message}`);
      setLoadingWorkspaces(false);
      return;
    }

    const rows = (membersRes.data ?? []) as unknown as RawMembershipRow[];
    const list: WorkspaceMembership[] = rows
      .map((row) => {
        const ws = Array.isArray(row.workspaces)
          ? row.workspaces[0]
          : row.workspaces;
        return ws ? { role: row.role, workspace: ws } : null;
      })
      .filter((item): item is WorkspaceMembership => item !== null)
      .sort((a, b) =>
        a.workspace.created_at.localeCompare(b.workspace.created_at)
      );

    const superadminFlag = !superadminRes.error && superadminRes.data === true;
    setIsSuperadmin(superadminFlag);
    setMemberships(list);
    setActiveWorkspaceId((prev) => {
      if (prev && list.some((m) => m.workspace.id === prev)) return prev;
      return list[0]?.workspace.id ?? null;
    });
    setActiveNav((prev) => {
      if (list.length === 0 && superadminFlag) return 'persetujuan';
      if (prev === 'persetujuan' && !superadminFlag) return 'peserta';
      return prev;
    });
    setLoadingWorkspaces(false);
  }, [client, user.id]);

  useEffect(() => {
    void loadWorkspaces();
  }, [loadWorkspaces]);

  useEffect(() => {
    if (!activeWorkspaceId) {
      setCounts({ participants: null, todayAttendance: null });
      return;
    }

    let cancelled = false;

    async function loadCounts(workspaceId: string) {
      const [participantRes, attendanceRes] = await Promise.all([
        client
          .from('participants')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', workspaceId),
        client
          .from('attendance')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', workspaceId)
          .eq('date', today),
      ]);

      if (cancelled) return;
      setCounts({
        participants: participantRes.error ? null : (participantRes.count ?? 0),
        todayAttendance: attendanceRes.error ? null : (attendanceRes.count ?? 0),
      });
    }

    void loadCounts(activeWorkspaceId);
    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceId, client, today]);

  async function handleSignOut() {
    setSigningOut(true);
    await client.auth.signOut();
    setSigningOut(false);
  }

  const active =
    memberships.find((m) => m.workspace.id === activeWorkspaceId) ?? null;

  const navItems: { key: NavKey; label: string }[] = active
    ? [
        { key: 'scan', label: 'Scan' },
        { key: 'rekap', label: 'Rekap' },
        { key: 'peserta', label: 'Peserta' },
        { key: 'pengumuman', label: 'Pengumuman' },
        { key: 'pengaturan', label: 'Pengaturan' },
        ...(isSuperadmin
          ? [{ key: 'persetujuan' as const, label: 'Persetujuan' }]
          : []),
      ]
    : isSuperadmin
      ? [{ key: 'persetujuan', label: 'Persetujuan' }]
      : [];

  const handleWorkspaceRenamed = useCallback(
    (newName: string) => {
      if (!activeWorkspaceId) return;
      setMemberships((prev) =>
        prev.map((m) =>
          m.workspace.id === activeWorkspaceId
            ? { ...m, workspace: { ...m.workspace, name: newName } }
            : m
        )
      );
    },
    [activeWorkspaceId]
  );

  const handleParticipantCountChange = useCallback((count: number) => {
    setCounts((prev) =>
      prev.participants === count ? prev : { ...prev, participants: count }
    );
  }, []);

  const handleTodayAttendanceCountChange = useCallback((count: number) => {
    setCounts((prev) =>
      prev.todayAttendance === count
        ? prev
        : { ...prev, todayAttendance: count }
    );
  }, []);

  // No workspace and not superadmin: locked waiting-for-approval page (no scan/participants/recap access).
  if (!loadingWorkspaces && !loadError && !active && !isSuperadmin) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-lg space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
                Presensi QR
              </div>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
                Menunggu persetujuan
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Akun Anda ({user.email}) belum terhubung ke workspace mana pun.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
              className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {signingOut ? 'Keluar...' : 'Keluar'}
            </button>
          </div>

          <WorkspaceRequestCard
            client={client}
            userId={user.id}
            onRefreshWorkspaces={loadWorkspaces}
          />
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 md:flex">
      <aside className="no-print border-b border-slate-200 bg-white md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-b-0">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 md:block">
          <div className="text-sm font-semibold text-slate-900">Presensi QR</div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 md:hidden"
          >
            {signingOut ? 'Keluar...' : 'Keluar'}
          </button>
        </div>

        <div className="border-b border-slate-200 px-4 py-3">
          <label
            htmlFor="workspace-select"
            className="mb-1 block text-xs font-medium uppercase tracking-wider text-slate-500"
          >
            Workspace
          </label>
          {memberships.length > 0 ? (
            <select
              id="workspace-select"
              value={activeWorkspaceId ?? ''}
              onChange={(e) => {
                setActiveWorkspaceId(e.target.value);
                if (activeNav === 'ajukan') setActiveNav('peserta');
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              {memberships.map((m) => (
                <option key={m.workspace.id} value={m.workspace.id}>
                  {m.workspace.name} ({m.role})
                </option>
              ))}
            </select>
          ) : (
            <p className="text-sm text-slate-500">
              {loadingWorkspaces ? 'Memuat...' : 'Belum ada workspace'}
            </p>
          )}
          <button
            type="button"
            onClick={() => setActiveNav('ajukan')}
            className={`mt-2 w-full rounded-md border px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
              activeNav === 'ajukan'
                ? 'border-accent bg-blue-50 text-accent'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            + Ajukan workspace baru
          </button>
        </div>

        <nav className="flex gap-1 overflow-x-auto px-2 py-2 md:flex-1 md:flex-col md:p-3">
          {navItems.map((item) => {
            const selected = item.key === activeNav;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveNav(item.key)}
                className={`flex shrink-0 items-center justify-between rounded-md px-3 py-2 text-left text-sm font-medium transition-colors ${
                  selected
                    ? 'bg-accent text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden border-t border-slate-200 px-4 py-3 md:block">
          <div className="truncate text-sm font-medium text-slate-900">
            {userName}
          </div>
          <div className="truncate text-xs text-slate-500">{user.email}</div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            className="mt-3 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {signingOut ? 'Keluar...' : 'Keluar'}
          </button>
        </div>
      </aside>

      <main className="flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <header className="no-print flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                {activeNav === 'persetujuan'
                  ? 'Persetujuan workspace'
                  : activeNav === 'ajukan'
                    ? 'Ajukan workspace'
                    : active
                      ? active.workspace.name
                      : 'Presensi QR'}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Tanggal aktif (Asia/Jakarta): {today}
              </p>
            </div>
            {active && activeNav !== 'persetujuan' && activeNav !== 'ajukan' && (
              <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
                Peran: {active.role}
              </span>
            )}
            {isSuperadmin && activeNav === 'persetujuan' && (
              <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
                Peran: superadmin
              </span>
            )}
          </header>

          {loadError && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {loadError}
              <button
                type="button"
                onClick={() => void loadWorkspaces()}
                className="ml-3 font-medium underline"
              >
                Coba lagi
              </button>
            </div>
          )}

          {loadingWorkspaces && (
            <div className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-600">
              Memuat workspace...
            </div>
          )}

          {!loadingWorkspaces && activeNav === 'persetujuan' && isSuperadmin && (
            <ApprovalsPage client={client} onApproved={loadWorkspaces} />
          )}

          {!loadingWorkspaces && activeNav === 'ajukan' && (
            <WorkspaceRequestCard
              client={client}
              userId={user.id}
              onRefreshWorkspaces={loadWorkspaces}
            />
          )}

          {!loadingWorkspaces &&
            active &&
            activeNav !== 'persetujuan' &&
            activeNav !== 'ajukan' && (
              <>
                <section className="no-print overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-4 py-3 text-xs font-medium uppercase tracking-wider text-slate-500">
                    Data workspace aktif
                  </div>
                  <dl className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <div className="px-4 py-4">
                      <dt className="text-xs text-slate-500">
                        Peserta terdaftar
                      </dt>
                      <dd className="mt-1 text-xl font-semibold text-slate-900">
                        {counts.participants ?? '—'}
                      </dd>
                    </div>
                    <div className="px-4 py-4">
                      <dt className="text-xs text-slate-500">
                        Presensi hari ini
                      </dt>
                      <dd className="mt-1 text-xl font-semibold text-slate-900">
                        {counts.todayAttendance ?? '—'}
                      </dd>
                    </div>
                    <div className="px-4 py-4">
                      <dt className="text-xs text-slate-500">ID Workspace</dt>
                      <dd className="mt-1 truncate font-mono text-xs text-slate-700">
                        {active.workspace.id}
                      </dd>
                    </div>
                  </dl>
                </section>

                {activeNav === 'peserta' ? (
                  <ParticipantsPage
                    client={client}
                    workspace={active.workspace}
                    onCountChange={handleParticipantCountChange}
                  />
                ) : activeNav === 'scan' ? (
                  <ScanPage
                    client={client}
                    workspace={active.workspace}
                    onTodayCountChange={handleTodayAttendanceCountChange}
                  />
                ) : activeNav === 'rekap' ? (
                  <RecapPage
                    client={client}
                    workspace={active.workspace}
                    onTodayCountChange={handleTodayAttendanceCountChange}
                  />
                ) : activeNav === 'pengumuman' ? (
                  <AnnouncementsPage
                    client={client}
                    workspace={active.workspace}
                  />
                ) : (
                  <SettingsPage
                    client={client}
                    workspace={active.workspace}
                    role={active.role}
                    userEmail={user.email ?? ''}
                    onWorkspaceRenamed={handleWorkspaceRenamed}
                  />
                )}

                <section className="no-print rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
                  Pengguna aktif:{' '}
                  <span className="font-medium text-slate-900">
                    {user.email}
                  </span>
                  {' · '}
                  User ID:{' '}
                  <span className="font-mono text-slate-800">{user.id}</span>
                </section>
              </>
            )}
        </div>
      </main>
    </div>
  );
}
