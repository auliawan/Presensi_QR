import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  downloadAllQrZip,
  downloadParticipantQrPng,
  generateQrToken,
  qrToDataUrl,
} from '../lib/qr';
import type { Participant, Workspace } from '../types/db';
import { CsvImportModal } from './CsvImportModal';
import { QrPrintSheet } from './QrPrintSheet';

interface ParticipantsPageProps {
  client: SupabaseClient;
  workspace: Workspace;
  onCountChange?: (count: number) => void;
}

interface FormState {
  id: string | null;
  name: string;
  externalId: string;
  groupName: string;
}

const EMPTY_FORM: FormState = { id: null, name: '', externalId: '', groupName: '' };

export function ParticipantsPage({
  client,
  workspace,
  onCountChange,
}: ParticipantsPageProps) {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [qrModal, setQrModal] = useState<{
    participant: Participant;
    dataUrl: string;
  } | null>(null);
  const [zipProgress, setZipProgress] = useState<string | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);

  const loadParticipants = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: loadError } = await client
      .from('participants')
      .select('id, workspace_id, external_id, name, group_name, qr_token, created_at')
      .eq('workspace_id', workspace.id)
      .order('name', { ascending: true });

    if (loadError) {
      setError(`Gagal memuat peserta: ${loadError.message}`);
      setLoading(false);
      return;
    }

    const list = (data ?? []) as Participant[];
    setParticipants(list);
    onCountChange?.(list.length);
    setLoading(false);
  }, [client, onCountChange, workspace.id]);

  useEffect(() => {
    setFormOpen(false);
    setConfirmDeleteId(null);
    setQrModal(null);
    setCsvOpen(false);
    setPrintOpen(false);
    setQuery('');
    void loadParticipants();
  }, [loadParticipants]);

  const existingExternalIds = useMemo(
    () => new Set(participants.map((p) => p.external_id)),
    [participants]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return participants;
    return participants.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.external_id.toLowerCase().includes(q) ||
        (p.group_name ?? '').toLowerCase().includes(q)
    );
  }, [participants, query]);

  function openAddForm() {
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  }

  function openEditForm(p: Participant) {
    setForm({
      id: p.id,
      name: p.name,
      externalId: p.external_id,
      groupName: p.group_name ?? '',
    });
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const name = form.name.trim();
    const externalId = form.externalId.trim();
    const groupName = form.groupName.trim() || null;

    if (!name) {
      setFormError('Nama lengkap wajib diisi.');
      return;
    }
    if (!externalId) {
      setFormError('ID peserta wajib diisi.');
      return;
    }

    setSaving(true);
    if (form.id) {
      const { error: updateError } = await client
        .from('participants')
        .update({ name, external_id: externalId, group_name: groupName })
        .eq('id', form.id)
        .eq('workspace_id', workspace.id);

      if (updateError) {
        setFormError(
          updateError.code === '23505'
            ? `ID "${externalId}" sudah dipakai di workspace ini.`
            : `Gagal menyimpan perubahan: ${updateError.message}`
        );
        setSaving(false);
        return;
      }
    } else {
      const { error: insertError } = await client.from('participants').insert({
        workspace_id: workspace.id,
        name,
        external_id: externalId,
        group_name: groupName,
        qr_token: generateQrToken(),
      });

      if (insertError) {
        setFormError(
          insertError.code === '23505'
            ? `ID "${externalId}" sudah dipakai di workspace ini.`
            : `Gagal menambah peserta: ${insertError.message}`
        );
        setSaving(false);
        return;
      }
    }

    await loadParticipants();
    setSaving(false);
    setFormOpen(false);
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setError(null);
    const { error: deleteError } = await client
      .from('participants')
      .delete()
      .eq('id', id)
      .eq('workspace_id', workspace.id);

    if (deleteError) {
      setError(`Gagal menghapus peserta: ${deleteError.message}`);
      setDeletingId(null);
      return;
    }

    setConfirmDeleteId(null);
    setDeletingId(null);
    await loadParticipants();
  }

  async function handleShowQr(p: Participant) {
    const dataUrl = await qrToDataUrl(p.qr_token, 320);
    setQrModal({ participant: p, dataUrl });
  }

  async function handleDownloadZip() {
    if (participants.length === 0) return;
    setError(null);
    try {
      setZipProgress(`0/${participants.length}`);
      await downloadAllQrZip(participants, workspace.name, (done, total) => {
        setZipProgress(`${done}/${total}`);
      });
    } catch (err) {
      setError(
        `Gagal membuat ZIP: ${err instanceof Error ? err.message : 'kesalahan tidak dikenal'}`
      );
    } finally {
      setZipProgress(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openAddForm}
            className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-accent-hover"
          >
            Tambah peserta
          </button>
          <button
            type="button"
            onClick={() => setCsvOpen(true)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Impor CSV
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={participants.length === 0 || zipProgress !== null}
            onClick={() => void handleDownloadZip()}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {zipProgress ? `Membuat ZIP (${zipProgress})` : 'Unduh ZIP QR'}
          </button>
          <button
            type="button"
            disabled={participants.length === 0}
            onClick={() => setPrintOpen(true)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cetak A4
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {formOpen && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="no-print rounded-lg border border-slate-200 bg-white p-4"
          noValidate
        >
          <h2 className="text-base font-semibold text-slate-900">
            {form.id ? 'Ubah peserta' : 'Tambah peserta'}
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="participant-name"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Nama lengkap
              </label>
              <input
                id="participant-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Budi Santoso"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            </div>
            <div>
              <label
                htmlFor="participant-id"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                ID (NIM / nomor anggota)
              </label>
              <input
                id="participant-id"
                type="text"
                value={form.externalId}
                onChange={(e) => setForm({ ...form, externalId: e.target.value })}
                placeholder="2026001"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                required
              />
            </div>
            <div>
              <label
                htmlFor="participant-group"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Kelompok (opsional)
              </label>
              <input
                id="participant-group"
                type="text"
                value={form.groupName}
                onChange={(e) => setForm({ ...form, groupName: e.target.value })}
                placeholder="Kelas A"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {formError}
            </div>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-accent px-4 py-1.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : form.id ? 'Simpan perubahan' : 'Simpan peserta'}
            </button>
          </div>
        </form>
      )}

      <div className="no-print overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div className="text-sm font-medium text-slate-900">
            Daftar peserta ({filtered.length})
          </div>
          {participants.length > 0 && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama, ID, atau kelompok"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 sm:w-64"
            />
          )}
        </div>

        {loading ? (
          <div className="px-4 py-8 text-center text-sm text-slate-600">
            Memuat data peserta...
          </div>
        ) : participants.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-600">
            Belum ada peserta di workspace ini. Klik Tambah peserta atau Impor CSV untuk mulai.
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-600">
            Tidak ada peserta yang cocok dengan pencarian &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Nama</th>
                  <th className="px-4 py-2.5">ID</th>
                  <th className="px-4 py-2.5">Kelompok</th>
                  <th className="px-4 py-2.5">QR Code</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {p.name}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                      {p.external_id}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {p.group_name ?? '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => void handleShowQr(p)}
                        className="text-sm font-medium text-accent hover:text-accent-hover"
                      >
                        Lihat QR
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {confirmDeleteId === p.id ? (
                        <span className="inline-flex items-center gap-2 text-xs">
                          <span className="text-slate-600">Hapus?</span>
                          <button
                            type="button"
                            disabled={deletingId === p.id}
                            onClick={() => void handleDelete(p.id)}
                            className="font-medium text-red-700 hover:underline disabled:opacity-50"
                          >
                            {deletingId === p.id ? 'Menghapus...' : 'Ya'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="font-medium text-slate-600 hover:underline"
                          >
                            Batal
                          </button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => openEditForm(p)}
                            className="text-sm font-medium text-slate-700 hover:text-slate-900"
                          >
                            Ubah
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(p.id)}
                            className="text-sm font-medium text-red-700 hover:text-red-800"
                          >
                            Hapus
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {qrModal && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
        >
          <div className="w-full max-w-xs rounded-lg border border-slate-200 bg-white p-5 text-center">
            <h2
              id="qr-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {qrModal.participant.name}
            </h2>
            <p className="mt-0.5 font-mono text-xs text-slate-600">
              {qrModal.participant.external_id}
              {qrModal.participant.group_name
                ? ` · ${qrModal.participant.group_name}`
                : ''}
            </p>
            <div className="my-4 flex justify-center rounded-md border border-slate-200 bg-white p-3">
              <img
                src={qrModal.dataUrl}
                alt={`QR ${qrModal.participant.name}`}
                className="h-52 w-52 object-contain"
              />
            </div>
            <p className="mb-4 truncate font-mono text-[11px] text-slate-400">
              Token: {qrModal.participant.qr_token}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setQrModal(null)}
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => void downloadParticipantQrPng(qrModal.participant)}
                className="flex-1 rounded-md bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-accent-hover"
              >
                Unduh PNG
              </button>
            </div>
          </div>
        </div>
      )}

      {csvOpen && (
        <CsvImportModal
          client={client}
          workspaceId={workspace.id}
          existingExternalIds={existingExternalIds}
          onClose={() => setCsvOpen(false)}
          onImported={loadParticipants}
        />
      )}

      {printOpen && (
        <QrPrintSheet
          participants={participants}
          workspaceName={workspace.name}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </div>
  );
}
