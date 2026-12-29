import { Fragment, useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminUserSummary,
  AdminWorkspaceSummary,
  SuperadminWorkspaceRequest,
  WorkspaceMemberInfo,
  WorkspaceRequestStatus,
} from '../types/db';

interface ApprovalsPageProps {
  client: SupabaseClient;
  onApproved?: () => Promise<void>;
}

type AdminTab = 'requests' | 'users' | 'workspaces';

const STATUS_LABEL: Record<WorkspaceRequestStatus, string> = {
  pending: 'Menunggu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
};

export function ApprovalsPage({ client, onApproved }: ApprovalsPageProps) {
  const [tab, setTab] = useState<AdminTab>('requests');

  const [requests, setRequests] = useState<SuperadminWorkspaceRequest[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [workspaces, setWorkspaces] = useState<AdminWorkspaceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [expandedWorkspaceId, setExpandedWorkspaceId] = useState<string | null>(null);
  const [wsMembers, setWsMembers] = useState<WorkspaceMemberInfo[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<{
    wsId: string;
    userId: string;
  } | null>(null);

  const loadActiveTab = useCallback(async () => {
    setLoading(true);
    setError(null);

    if (tab === 'requests') {
      const { data, error: rpcError } = await client.rpc(
        'list_workspace_requests'
      );
      if (rpcError) {
        setError(`Gagal memuat daftar permintaan: ${rpcError.message}`);
      } else {
        setRequests((data ?? []) as SuperadminWorkspaceRequest[]);
      }
    } else if (tab === 'users') {
      const { data, error: rpcError } = await client.rpc('admin_list_users');
      if (rpcError) {
        setError(`Gagal memuat daftar pengguna: ${rpcError.message}`);
      } else {
        setUsers((data ?? []) as AdminUserSummary[]);
      }
    } else {
      const { data, error: rpcError } = await client.rpc(
        'admin_list_workspaces'
      );
      if (rpcError) {
        setError(`Gagal memuat daftar workspace: ${rpcError.message}`);
      } else {
        setWorkspaces((data ?? []) as AdminWorkspaceSummary[]);
      }
    }

    setLoading(false);
  }, [client, tab]);

  useEffect(() => {
    setNotice(null);
    setConfirmRemove(null);
    setExpandedWorkspaceId(null);
    setWsMembers([]);
    void loadActiveTab();
  }, [loadActiveTab]);

  async function handleApprove(req: SuperadminWorkspaceRequest) {
    setBusyId(req.id);
    setError(null);
    setNotice(null);

    const { error: rpcError } = await client.rpc('approve_workspace_request', {
      req_id: req.id,
    });
    if (rpcError) {
      setError(`Gagal menyetujui permintaan: ${rpcError.message}`);
      setBusyId(null);
      return;
    }

    setNotice(
      `Workspace "${req.workspace_name}" dibuat untuk ${req.email || req.user_id}.`
    );
    await loadActiveTab();
    await onApproved?.();
    setBusyId(null);
  }

  async function handleReject(req: SuperadminWorkspaceRequest) {
    setBusyId(req.id);
    setError(null);
    setNotice(null);

    const { error: rpcError } = await client.rpc('reject_workspace_request', {
      req_id: req.id,
    });
    if (rpcError) {
      setError(`Gagal menolak permintaan: ${rpcError.message}`);
      setBusyId(null);
      return;
    }

    setNotice(`Permintaan "${req.workspace_name}" ditolak.`);
    await loadActiveTab();
    setBusyId(null);
  }

  async function handleToggleMembers(wsId: string) {
    setConfirmRemove(null);
    if (expandedWorkspaceId === wsId) {
      setExpandedWorkspaceId(null);
      setWsMembers([]);
      return;
    }

    setExpandedWorkspaceId(wsId);
    setLoadingMembers(true);
    setError(null);
    const { data, error: rpcError } = await client.rpc(
      'admin_get_workspace_members',
      { ws_id: wsId }
    );
    if (rpcError) {
      setError(`Gagal memuat anggota workspace: ${rpcError.message}`);
      setWsMembers([]);
    } else {
      setWsMembers((data ?? []) as WorkspaceMemberInfo[]);
    }
    setLoadingMembers(false);
  }

  async function handleRemoveAdmin(wsId: string, userId: string, email: string) {
    setBusyId(`${wsId}:${userId}`);
    setError(null);
    setNotice(null);

    const { error: rpcError } = await client.rpc(
      'admin_remove_workspace_admin',
      {
        ws_id: wsId,
        target_user_id: userId,
      }
    );
    if (rpcError) {
      setError(`Gagal mengeluarkan admin: ${rpcError.message}`);
      setBusyId(null);
      return;
    }

    setConfirmRemove(null);
    setNotice(`Admin ${email || userId} dikeluarkan dari workspace.`);

    const [wsRes, membersRes] = await Promise.all([
      client.rpc('admin_list_workspaces'),
      client.rpc('admin_get_workspace_members', { ws_id: wsId }),
    ]);
    if (!wsRes.error) setWorkspaces((wsRes.data ?? []) as AdminWorkspaceSummary[]);
    if (!membersRes.error) setWsMembers((membersRes.data ?? []) as WorkspaceMemberInfo[]);
    await onApproved?.();
    setBusyId(null);
  }

  const pending = requests.filter((r) => r.status === 'pending');
  const history = requests.filter((r) => r.status !== 'pending');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: 'requests', label: 'Permintaan' },
              { key: 'users', label: 'Pengguna' },
              { key: 'workspaces', label: 'Workspace' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === item.key
                  ? 'bg-accent text-white'
                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadActiveTab()}
          disabled={loading}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {loading ? 'Memuat...' : 'Muat ulang'}
        </button>
      </div>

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

      {tab === 'requests' && (
        <>
          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
              Menunggu persetujuan ({pending.length})
            </div>
            {loading ? (
              <div className="px-4 py-6 text-center text-sm text-slate-600">
                Memuat permintaan...
              </div>
            ) : pending.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-600">
                Tidak ada permintaan workspace yang menunggu persetujuan.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Nama workspace</th>
                      <th className="px-4 py-2.5">Pemohon</th>
                      <th className="px-4 py-2.5">Tanggal</th>
                      <th className="px-4 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {pending.map((req) => (
                      <tr key={req.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {req.workspace_name}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {req.email || req.user_id}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-600">
                          {req.created_at.slice(0, 10)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          <span className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyId === req.id}
                              onClick={() => void handleReject(req)}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                              Tolak
                            </button>
                            <button
                              type="button"
                              disabled={busyId === req.id}
                              onClick={() => void handleApprove(req)}
                              className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                            >
                              {busyId === req.id ? 'Memproses...' : 'Setujui'}
                            </button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {history.length > 0 && (
            <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
                Riwayat permintaan ({history.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Nama workspace</th>
                      <th className="px-4 py-2.5">Pemohon</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Tanggal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {history.map((req) => (
                      <tr key={req.id}>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {req.workspace_name}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {req.email || req.user_id}
                        </td>
                        <td className="px-4 py-2.5 text-xs font-medium text-slate-700">
                          {STATUS_LABEL[req.status]}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-600">
                          {req.created_at.slice(0, 10)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {tab === 'users' && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
            Pengguna terdaftar ({users.length})
          </div>
          {loading ? (
            <div className="px-4 py-6 text-center text-sm text-slate-600">
              Memuat pengguna...
            </div>
          ) : users.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-600">
              Belum ada pengguna terdaftar.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Email</th>
                    <th className="px-4 py-2.5">Tanggal daftar</th>
                    <th className="px-4 py-2.5 text-right">Owner</th>
                    <th className="px-4 py-2.5 text-right">Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {users.map((u) => (
                    <tr key={u.user_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {u.email || u.user_id}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-600">
                        {u.created_at.slice(0, 10)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700">
                        {u.owned_workspaces_count}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700">
                        {u.admin_workspaces_count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'workspaces' && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
            Semua workspace ({workspaces.length})
          </div>
          {loading ? (
            <div className="px-4 py-6 text-center text-sm text-slate-600">
              Memuat workspace...
            </div>
          ) : workspaces.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-600">
              Belum ada workspace.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Nama</th>
                    <th className="px-4 py-2.5">Owner</th>
                    <th className="px-4 py-2.5 text-right">Anggota</th>
                    <th className="px-4 py-2.5 text-right">Peserta</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {workspaces.map((ws) => {
                    const expanded = expandedWorkspaceId === ws.workspace_id;
                    return (
                      <Fragment key={ws.workspace_id}>
                        <tr className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-medium text-slate-900">
                            {ws.name}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">
                            {ws.owner_email || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700">
                            {ws.member_count}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700">
                            {ws.participant_count}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleMembers(ws.workspace_id)
                              }
                              className="text-xs font-medium text-accent hover:text-accent-hover"
                            >
                              {expanded ? 'Tutup anggota' : 'Kelola anggota'}
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-slate-50">
                            <td colSpan={5} className="px-4 py-3">
                              {loadingMembers ? (
                                <p className="text-xs text-slate-600">
                                  Memuat anggota...
                                </p>
                              ) : wsMembers.length === 0 ? (
                                <p className="text-xs text-slate-600">
                                  Tidak ada anggota tercatat.
                                </p>
                              ) : (
                                <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
                                  {wsMembers.map((member) => {
                                    const confirming =
                                      confirmRemove?.wsId === ws.workspace_id &&
                                      confirmRemove.userId === member.user_id;
                                    const key = `${ws.workspace_id}:${member.user_id}`;
                                    return (
                                      <li
                                        key={member.user_id}
                                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                                      >
                                        <div>
                                          <span className="font-medium text-slate-900">
                                            {member.email || member.user_id}
                                          </span>
                                          <span className="ml-2 text-slate-500">
                                            ({member.role})
                                          </span>
                                        </div>
                                        {member.role === 'owner' ? (
                                          <span className="text-slate-400">
                                            Owner tidak bisa dikeluarkan
                                          </span>
                                        ) : confirming ? (
                                          <span className="inline-flex items-center gap-2">
                                            <span className="text-slate-600">
                                              Keluarkan?
                                            </span>
                                            <button
                                              type="button"
                                              disabled={busyId === key}
                                              onClick={() =>
                                                void handleRemoveAdmin(
                                                  ws.workspace_id,
                                                  member.user_id,
                                                  member.email
                                                )
                                              }
                                              className="font-medium text-red-700 hover:underline disabled:opacity-50"
                                            >
                                              Ya
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setConfirmRemove(null)
                                              }
                                              className="font-medium text-slate-600 hover:underline"
                                            >
                                              Batal
                                            </button>
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setConfirmRemove({
                                                wsId: ws.workspace_id,
                                                userId: member.user_id,
                                              })
                                            }
                                            className="font-medium text-red-700 hover:text-red-800"
                                          >
                                            Keluarkan
                                          </button>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
