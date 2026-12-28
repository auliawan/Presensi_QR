import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Workspace,
  WorkspaceInvite,
  WorkspaceMemberInfo,
  WorkspaceRole,
} from '../types/db';

interface SettingsPageProps {
  client: SupabaseClient;
  workspace: Workspace;
  role: WorkspaceRole;
  onWorkspaceRenamed?: (name: string) => void;
}

export function SettingsPage({
  client,
  workspace,
  role,
  onWorkspaceRenamed,
}: SettingsPageProps) {
  const isOwner = role === 'owner';

  const [workspaceName, setWorkspaceName] = useState(workspace.name);
  const [renaming, setRenaming] = useState(false);
  const [renameMessage, setRenameMessage] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);

  const [members, setMembers] = useState<WorkspaceMemberInfo[]>([]);
  const [invites, setInvites] = useState<WorkspaceInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteNotice, setInviteNotice] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadSettingsData = useCallback(async () => {
    setLoading(true);
    setError(null);

    const membersPromise = client.rpc('get_workspace_members', {
      ws_id: workspace.id,
    });
    const invitesPromise = isOwner
      ? client
          .from('workspace_invites')
          .select('workspace_id, email, role, created_at')
          .eq('workspace_id', workspace.id)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null });

    const [membersRes, invitesRes] = await Promise.all([
      membersPromise,
      invitesPromise,
    ]);

    if (membersRes.error) {
      setError(`Gagal memuat daftar anggota: ${membersRes.error.message}`);
      setLoading(false);
      return;
    }
    if (invitesRes.error) {
      setError(`Gagal memuat undangan tertunda: ${invitesRes.error.message}`);
      setLoading(false);
      return;
    }

    setMembers((membersRes.data ?? []) as WorkspaceMemberInfo[]);
    setInvites((invitesRes.data ?? []) as WorkspaceInvite[]);
    setLoading(false);
  }, [client, isOwner, workspace.id]);

  useEffect(() => {
    setWorkspaceName(workspace.name);
    setRenameMessage(null);
    setRenameError(null);
    setInviteNotice(null);
    setInviteError(null);
    setConfirmRemoveId(null);
    void loadSettingsData();
  }, [loadSettingsData, workspace.name]);

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOwner) return;

    const cleanName = workspaceName.trim();
    setRenameMessage(null);
    setRenameError(null);
    if (!cleanName) {
      setRenameError('Nama workspace wajib diisi.');
      return;
    }

    setRenaming(true);
    const { error: updateError } = await client
      .from('workspaces')
      .update({ name: cleanName })
      .eq('id', workspace.id);

    if (updateError) {
      setRenameError(`Gagal mengubah nama workspace: ${updateError.message}`);
      setRenaming(false);
      return;
    }

    onWorkspaceRenamed?.(cleanName);
    setRenameMessage('Nama workspace diperbarui.');
    setRenaming(false);
  }

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOwner) return;

    const cleanEmail = inviteEmail.trim().toLowerCase();
    setInviteNotice(null);
    setInviteError(null);

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setInviteError('Masukkan alamat email yang valid.');
      return;
    }

    setInviting(true);
    const { data, error: rpcError } = await client.rpc(
      'invite_workspace_member',
      {
        ws_id: workspace.id,
        invite_email: cleanEmail,
      }
    );

    if (rpcError) {
      setInviteError(`Gagal mengundang anggota: ${rpcError.message}`);
      setInviting(false);
      return;
    }

    if (data === 'added') {
      setInviteNotice(
        `${cleanEmail} sudah memiliki akun dan langsung ditambahkan sebagai admin.`
      );
      setInviteEmail('');
    } else if (data === 'invited') {
      setInviteNotice(
        `Undangan dibuat untuk ${cleanEmail}. Akses admin aktif saat email tersebut mendaftar atau masuk.`
      );
      setInviteEmail('');
    } else if (data === 'already_member') {
      setInviteError(`${cleanEmail} sudah menjadi anggota workspace ini.`);
    } else if (data === 'already_invited') {
      setInviteError(`${cleanEmail} sudah memiliki undangan tertunda.`);
    }

    await loadSettingsData();
    setInviting(false);
  }

  async function handleRemoveMember(userId: string) {
    if (!isOwner) return;
    setBusyKey(`member:${userId}`);
    setError(null);

    const { error: deleteError } = await client
      .from('workspace_members')
      .delete()
      .eq('workspace_id', workspace.id)
      .eq('user_id', userId);

    if (deleteError) {
      setError(`Gagal mengeluarkan anggota: ${deleteError.message}`);
      setBusyKey(null);
      return;
    }

    setConfirmRemoveId(null);
    setBusyKey(null);
    await loadSettingsData();
  }

  async function handleCancelInvite(email: string) {
    if (!isOwner) return;
    setBusyKey(`invite:${email}`);
    setError(null);

    const { error: deleteError } = await client
      .from('workspace_invites')
      .delete()
      .eq('workspace_id', workspace.id)
      .eq('email', email);

    if (deleteError) {
      setError(`Gagal membatalkan undangan: ${deleteError.message}`);
      setBusyKey(null);
      return;
    }

    setBusyKey(null);
    await loadSettingsData();
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">
          Nama workspace
        </h2>
        {isOwner ? (
          <form
            onSubmit={(e) => void handleRename(e)}
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            noValidate
          >
            <input
              type="text"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              aria-label="Nama workspace"
              className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
            <button
              type="submit"
              disabled={renaming}
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {renaming ? 'Menyimpan...' : 'Simpan nama'}
            </button>
          </form>
        ) : (
          <p className="mt-1 text-sm text-slate-600">
            {workspace.name}. Hanya owner yang dapat mengubah nama workspace,
            mengundang, atau mengeluarkan anggota.
          </p>
        )}
        {renameError && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {renameError}
          </p>
        )}
        {renameMessage && (
          <p role="status" className="mt-2 text-sm text-green-700">
            {renameMessage}
          </p>
        )}
      </section>

      {isOwner && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Undang anggota tim
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Anggota yang diundang menjadi admin: bisa scan, kelola peserta, dan
            lihat rekap. Tidak bisa mengelola anggota atau menghapus workspace.
          </p>
          <form
            onSubmit={(e) => void handleInvite(e)}
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            noValidate
          >
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="rekan@domain.com"
              aria-label="Email anggota tim"
              className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
            <button
              type="submit"
              disabled={inviting}
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {inviting ? 'Mengundang...' : 'Undang'}
            </button>
          </form>
          {inviteError && (
            <div
              role="alert"
              className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {inviteError}
            </div>
          )}
          {inviteNotice && (
            <div
              role="status"
              className="mt-3 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-slate-800"
            >
              {inviteNotice}
            </div>
          )}
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
          Anggota workspace ({members.length})
        </div>
        {loading ? (
          <div className="px-4 py-6 text-center text-sm text-slate-600">
            Memuat anggota...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Email</th>
                  <th className="px-4 py-2.5">Peran</th>
                  {isOwner && <th className="px-4 py-2.5 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {members.map((member) => (
                  <tr key={member.user_id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 text-slate-900">
                      {member.email || member.user_id}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-medium text-slate-700">
                      {member.role}
                    </td>
                    {isOwner && (
                      <td className="px-4 py-2.5 text-right">
                        {member.role === 'owner' ? (
                          <span className="text-xs text-slate-400">Owner</span>
                        ) : confirmRemoveId === member.user_id ? (
                          <span className="inline-flex items-center gap-2 text-xs">
                            <span className="text-slate-600">Keluarkan?</span>
                            <button
                              type="button"
                              disabled={busyKey === `member:${member.user_id}`}
                              onClick={() => void handleRemoveMember(member.user_id)}
                              className="font-medium text-red-700 hover:underline disabled:opacity-50"
                            >
                              Ya
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(null)}
                              className="font-medium text-slate-600 hover:underline"
                            >
                              Batal
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(member.user_id)}
                            className="text-xs font-medium text-red-700 hover:text-red-800"
                          >
                            Keluarkan
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isOwner && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
            Undangan tertunda ({invites.length})
          </div>
          {loading ? (
            <div className="px-4 py-6 text-center text-sm text-slate-600">
              Memuat undangan...
            </div>
          ) : invites.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-slate-600">
              Belum ada undangan tertunda.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Email</th>
                    <th className="px-4 py-2.5">Peran</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {invites.map((inv) => (
                    <tr key={inv.email} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-slate-900">
                        {inv.email}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium text-slate-700">
                        {inv.role}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={busyKey === `invite:${inv.email}`}
                          onClick={() => void handleCancelInvite(inv.email)}
                          className="text-xs font-medium text-red-700 hover:text-red-800 disabled:opacity-50"
                        >
                          Batalkan
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
