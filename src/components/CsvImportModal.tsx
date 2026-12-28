import { useState, type ChangeEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseParticipantsCsv, type CsvParseResult } from '../lib/csv';
import { downloadBlob, generateQrToken } from '../lib/qr';

interface CsvImportModalProps {
  client: SupabaseClient;
  workspaceId: string;
  existingExternalIds: Set<string>;
  onClose: () => void;
  onImported: () => Promise<void>;
}

export function CsvImportModal({
  client,
  workspaceId,
  existingExternalIds,
  onClose,
  onImported,
}: CsvImportModalProps) {
  const [filename, setFilename] = useState<string | null>(null);
  const [result, setResult] = useState<CsvParseResult | null>(null);
  const [importing, setImporting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setSubmitError(null);
    if (!file) {
      setFilename(null);
      setResult(null);
      return;
    }

    const text = await file.text();
    setFilename(file.name);
    setResult(parseParticipantsCsv(text, existingExternalIds));
  }

  function handleDownloadTemplate() {
    const csv = 'nama,id,kelompok\n';
    downloadBlob(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      'template-peserta.csv'
    );
  }

  async function handleImport() {
    if (!result || result.valid.length === 0) return;
    setImporting(true);
    setSubmitError(null);

    const payload = result.valid.map((row) => ({
      workspace_id: workspaceId,
      external_id: row.external_id,
      name: row.name,
      group_name: row.group_name,
      qr_token: generateQrToken(),
    }));

    const { error } = await client.from('participants').insert(payload);
    if (error) {
      if (error.code === '23505') {
        setSubmitError(
          'Gagal impor karena ada ID atau token duplikat di database. Muat ulang halaman lalu coba lagi.'
        );
      } else {
        setSubmitError(`Gagal impor CSV: ${error.message}`);
      }
      setImporting(false);
      return;
    }

    await onImported();
    setImporting(false);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-import-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="csv-import-title"
              className="text-lg font-semibold text-slate-900"
            >
              Impor peserta dari CSV
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Gunakan kolom <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">nama,id,kelompok</code>. Kolom kelompok opsional.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            Tutup
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Pilih file CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
            />
          </label>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="text-sm font-medium text-accent hover:text-accent-hover"
          >
            Unduh template CSV
          </button>
          {filename && (
            <span className="truncate text-xs text-slate-600">{filename}</span>
          )}
        </div>

        {result?.headerError && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {result.headerError}
          </div>
        )}

        {result && !result.headerError && (
          <div className="mt-4 space-y-3">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
              Siap diimpor: <span className="font-semibold">{result.valid.length}</span> baris valid
              {' · '}
              Ditolak: <span className="font-semibold">{result.errors.length}</span> baris
            </div>

            {result.errors.length > 0 && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3">
                <div className="text-xs font-medium uppercase tracking-wider text-red-700">
                  Baris bermasalah
                </div>
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-red-800">
                  {result.errors.map((err, idx) => (
                    <li key={`${err.rowNumber}-${idx}`}>
                      Baris {err.rowNumber}: {err.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.valid.length > 0 && (
              <div className="max-h-44 overflow-y-auto rounded-md border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Nama</th>
                      <th className="px-3 py-2 font-medium">ID</th>
                      <th className="px-3 py-2 font-medium">Kelompok</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.valid.slice(0, 50).map((row) => (
                      <tr key={row.external_id}>
                        <td className="px-3 py-1.5 text-slate-900">{row.name}</td>
                        <td className="px-3 py-1.5 font-mono text-slate-700">
                          {row.external_id}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600">
                          {row.group_name ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {result.valid.length > 50 && (
                  <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500">
                    Menampilkan 50 dari {result.valid.length} baris valid.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {submitError}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={importing || !result || result.valid.length === 0}
            onClick={() => void handleImport()}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {importing
              ? 'Mengimpor...'
              : `Impor ${result?.valid.length ?? 0} peserta`}
          </button>
        </div>
      </div>
    </div>
  );
}
