import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  SuperadminWorkspaceRequest,
  WorkspaceRequestStatus,
} from '../types/db';

interface ApprovalsPageProps {
  client: SupabaseClient;
  onApproved?: () => Promise<void>;
}

const STATUS_LABEL: Record<WorkspaceRequestStatus, string> = {
  pending: 'Menunggu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
};

export function ApprovalsPage({ client, onApproved }: ApprovalsPageProps) {
  const [requests, setRequests] = useState<SuperadminWorkspaceRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: rpcError } = await client.rpc(
      'list_workspace_requests'
    );
    if (rpcError) {
      setError(`Gagal memuat daftar permintaan: ${rpcError.message}`);
      setLoading(false);
      return;
    }
    setRequests((data ?? []) as SuperadminWorkspaceRequest[]);
    setLoading(false);
  }, [client]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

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
    await loadRequests();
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
    await loadRequests();
    setBusyId(null);
  }

  const pending = requests.filter((r) => r.status === 'pending');
  const history = requests.filter((r) => r.status !== 'pending');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Persetujuan workspace
          </h2>
          <p className="text-sm text-slate-600">
            Setujui atau tolak permintaan pembuatan workspace baru.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRequests()}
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
    </div>
  );
}
