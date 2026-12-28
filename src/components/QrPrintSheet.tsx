import { useEffect, useState } from 'react';
import { qrToDataUrl } from '../lib/qr';
import type { Participant } from '../types/db';

interface QrPrintSheetProps {
  participants: Participant[];
  workspaceName: string;
  onClose: () => void;
}

export function QrPrintSheet({
  participants,
  workspaceName,
  onClose,
}: QrPrintSheetProps) {
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function generateAll() {
      setLoading(true);
      const next: Record<string, string> = {};
      for (const p of participants) {
        next[p.id] = await qrToDataUrl(p.qr_token, 280);
        if (cancelled) return;
      }
      setQrMap(next);
      setLoading(false);
    }
    void generateAll();
    return () => {
      cancelled = true;
    };
  }, [participants]);

  return (
    <div className="print-sheet fixed inset-0 z-50 overflow-y-auto bg-white">
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Cetak kartu QR (A4)
          </h2>
          <p className="text-xs text-slate-600">
            {workspaceName} · {participants.length} peserta
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={loading || participants.length === 0}
            onClick={() => window.print()}
            className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {loading ? 'Menyiapkan QR...' : 'Cetak / Simpan PDF'}
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-[210mm] p-6 print:max-w-none print:p-0">
        {loading ? (
          <p className="py-12 text-center text-sm text-slate-600">
            Membuat {participants.length} gambar QR...
          </p>
        ) : (
          <div className="print-grid grid grid-cols-2 gap-3 sm:grid-cols-3">
            {participants.map((p) => (
              <div
                key={p.id}
                className="print-card flex flex-col items-center rounded-md border border-slate-300 bg-white p-3 text-center"
              >
                {qrMap[p.id] && (
                  <img
                    src={qrMap[p.id]}
                    alt={`QR ${p.name}`}
                    className="h-36 w-36 object-contain"
                  />
                )}
                <div className="mt-2 w-full truncate text-sm font-semibold text-slate-900">
                  {p.name}
                </div>
                <div className="w-full truncate font-mono text-xs text-slate-600">
                  {p.external_id}
                </div>
                {p.group_name && (
                  <div className="w-full truncate text-xs text-slate-500">
                    {p.group_name}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
