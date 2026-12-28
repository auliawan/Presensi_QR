import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { WorkspaceRequest, WorkspaceRequestStatus } from '../types/db';

interface WorkspaceRequestCardProps {
  client: SupabaseClient;
  userId: string;
  onRefreshWorkspaces?: () => Promise<void>;
}

const STATUS_LABEL: Record<WorkspaceRequestStatus, string> = {
  pending: 'Menunggu persetujuan',
  approved: 'Disetujui',
  rejected: 'Ditolak',
};

export function WorkspaceRequestCard({
  client,
  userId,
  onRefreshWorkspaces,
}: WorkspaceRequestCardProps) {
  const [requests, setRequests] = useState<WorkspaceRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [workspaceName, setWorkspaceName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: loadError } = await client
      .from('workspace_requests')
      .select('id, user_id, workspace_name, status, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (loadError) {
      setError(`Gagal memuat status permintaan: ${loadError.message}`);
      setLoading(false);
      return;
    }

    setRequests((data ?? []) as WorkspaceRequest[]);
    setLoading(false);
  }, [client, userId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const pendingRequest = requests.find((r) => r.status === 'pending') ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const cleanName = workspaceName.trim();
    if (!cleanName) {
      setError('Nama workspace wajib diisi.');
      return;
    }

    setSubmitting(true);
    const { error: insertError } = await client
      .from('workspace_requests')
      .insert({
        user_id: userId,
        workspace_name: cleanName,
        status: 'pending',
      });

    if (insertError) {
      setError(
        insertError.code === '23505'
          ? 'Anda sudah memiliki permintaan workspace yang menunggu persetujuan.'
          : `Gagal mengirim permintaan: ${insertError.message}`
      );
      setSubmitting(false);
      return;
    }

    setWorkspaceName('');
    setNotice('Permintaan workspace dikirim. Tunggu persetujuan superadmin.');
    await loadRequests();
    setSubmitting(false);
  }

  async function handleRefresh() {
    await loadRequests();
    await onRefreshWorkspaces?.();
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Permintaan pembuatan workspace
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Workspace baru harus disetujui pemilik aplikasi (superadmin)
              sebelum dapat digunakan.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={loading}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {loading ? 'Memuat...' : 'Muat ulang status'}
          </button>
        </div>

        {pendingRequest ? (
          <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <div className="font-medium">Menunggu persetujuan superadmin</div>
            <p className="mt-1 text-amber-900">
              Nama workspace diajukan:{' '}
              <span className="font-semibold">
                {pendingRequest.workspace_name}
              </span>
            </p>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="mt-4 flex flex-col gap-2 sm:flex-row"
            noValidate
          >
            <input
              type="text"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="Nama workspace (contoh: Kelas XII A)"
              aria-label="Nama workspace"
              className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {submitting ? 'Mengirim...' : 'Ajukan workspace'}
            </button>
          </form>
        )}

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mt-3 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-slate-800"
          >
            {notice}
          </div>
        )}
      </section>

      {requests.length > 0 && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
            Status permintaan ({requests.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Nama workspace</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Tanggal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {requests.map((req) => (
                  <tr key={req.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {req.workspace_name}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium ${
                          req.status === 'approved'
                            ? 'border-green-200 bg-green-50 text-green-800'
                            : req.status === 'rejected'
                              ? 'border-red-200 bg-red-50 text-red-800'
                              : 'border-amber-200 bg-amber-50 text-amber-900'
                        }`}
                      >
                        {STATUS_LABEL[req.status]}
                      </span>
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
    </div>
  );
}
