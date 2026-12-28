import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatJakartaTime, getJakartaDate } from '../lib/date';
import {
  signalScanDuplicate,
  signalScanError,
  signalScanSuccess,
} from '../lib/feedback';
import type { AttendanceMethod, Workspace } from '../types/db';

interface ScanPageProps {
  client: SupabaseClient;
  workspace: Workspace;
  onTodayCountChange?: (count: number) => void;
}

interface ScannedParticipant {
  id: string;
  external_id: string;
  name: string;
  group_name: string | null;
}

type ScanResult =
  | {
      kind: 'success';
      name: string;
      externalId: string;
      groupName: string | null;
      time: string;
      method: AttendanceMethod;
    }
  | {
      kind: 'duplicate';
      name: string;
      externalId: string;
      message: string;
    }
  | {
      kind: 'error';
      message: string;
      detail?: string;
    };

const COOLDOWN_MS = 2500;

export function ScanPage({
  client,
  workspace,
  onTodayCountChange,
}: ScanPageProps) {
  const readerId = useId().replace(/:/g, '');
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const busyRef = useRef(false);
  const lastScanRef = useRef<{ value: string; at: number } | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [todayCount, setTodayCount] = useState<number | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);

  const [manualId, setManualId] = useState('');
  const [manualSubmitting, setManualSubmitting] = useState(false);

  const today = getJakartaDate();

  const refreshTodayCount = useCallback(async () => {
    const { count, error } = await client
      .from('attendance')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspace.id)
      .eq('date', today);

    if (!error) {
      const next = count ?? 0;
      setTodayCount(next);
      onTodayCountChange?.(next);
    }
  }, [client, onTodayCountChange, today, workspace.id]);

  const recordAttendance = useCallback(
    async (participant: ScannedParticipant, method: AttendanceMethod) => {
      const { data: inserted, error: insertError } = await client
        .from('attendance')
        .insert({
          workspace_id: workspace.id,
          participant_id: participant.id,
          date: today,
          status: 'hadir',
          method,
        })
        .select('checked_in_at')
        .single();

      if (insertError) {
        if (insertError.code === '23505') {
          const { data: existing } = await client
            .from('attendance')
            .select('checked_in_at')
            .eq('workspace_id', workspace.id)
            .eq('participant_id', participant.id)
            .eq('date', today)
            .maybeSingle();

          const hhmm = existing?.checked_in_at
            ? formatJakartaTime(existing.checked_in_at)
            : '--:--';
          signalScanDuplicate();
          setResult({
            kind: 'duplicate',
            name: participant.name,
            externalId: participant.external_id,
            message: `Sudah presensi pukul ${hhmm}`,
          });
          return true;
        }

        signalScanError();
        setResult({
          kind: 'error',
          message: 'Gagal menyimpan presensi.',
          detail: insertError.message,
        });
        return false;
      }

      const time = inserted?.checked_in_at
        ? formatJakartaTime(inserted.checked_in_at)
        : formatJakartaTime(new Date().toISOString());

      signalScanSuccess();
      setResult({
        kind: 'success',
        name: participant.name,
        externalId: participant.external_id,
        groupName: participant.group_name,
        time,
        method,
      });
      await refreshTodayCount();
      return true;
    },
    [client, refreshTodayCount, today, workspace.id]
  );

  const handleQrToken = useCallback(
    async (rawText: string) => {
      const token = rawText.trim();
      if (!token) return;

      const now = Date.now();
      const last = lastScanRef.current;
      if (last && last.value === token && now - last.at < COOLDOWN_MS) {
        return;
      }
      if (busyRef.current) return;

      busyRef.current = true;
      lastScanRef.current = { value: token, at: now };

      try {
        const { data: participant, error: lookupError } = await client
          .from('participants')
          .select('id, external_id, name, group_name')
          .eq('workspace_id', workspace.id)
          .eq('qr_token', token)
          .maybeSingle();

        if (lookupError) {
          signalScanError();
          setResult({
            kind: 'error',
            message: 'Gagal memeriksa QR di database.',
            detail: lookupError.message,
          });
          return;
        }

        if (!participant) {
          signalScanError();
          setResult({
            kind: 'error',
            message: 'QR tidak dikenal atau tidak terdaftar di workspace ini.',
          });
          return;
        }

        await recordAttendance(participant as ScannedParticipant, 'qr');
      } finally {
        busyRef.current = false;
      }
    },
    [client, recordAttendance, workspace.id]
  );

  const handleQrTokenRef = useRef(handleQrToken);
  handleQrTokenRef.current = handleQrToken;

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (!instance) {
      setCameraActive(false);
      return;
    }
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
      instance.clear();
    } catch {
      // Ignore stop errors when camera was already released by the browser.
    } finally {
      setCameraActive(false);
    }
  }, []);

  const startCamera = useCallback(async () => {
    if (scannerRef.current || cameraStarting) return;
    setCameraError(null);
    setCameraStarting(true);

    const instance = new Html5Qrcode(readerId);
    scannerRef.current = instance;

    try {
      await instance.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 230, height: 230 },
          aspectRatio: 1,
        },
        (decodedText) => {
          void handleQrTokenRef.current(decodedText);
        },
        () => {
          // Ignore per-frame decode misses.
        }
      );
      if (scannerRef.current === instance) {
        setCameraActive(true);
      } else {
        await instance.stop().catch(() => undefined);
        instance.clear();
      }
    } catch (err) {
      scannerRef.current = null;
      setCameraActive(false);
      const msg = err instanceof Error ? err.message : String(err);
      setCameraError(
        msg.toLowerCase().includes('permission') ||
          msg.toLowerCase().includes('notallowed')
          ? 'Izin kamera ditolak. Aktifkan izin kamera di browser lalu coba lagi.'
          : `Kamera tidak bisa dibuka: ${msg}`
      );
    } finally {
      setCameraStarting(false);
    }
  }, [cameraStarting, readerId]);

  useEffect(() => {
    setResult(null);
    lastScanRef.current = null;
    void refreshTodayCount();

    return () => {
      void stopCamera();
    };
  }, [refreshTodayCount, stopCamera]);

  async function handleManualSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const externalId = manualId.trim();
    if (!externalId) {
      setResult({ kind: 'error', message: 'Masukkan ID peserta terlebih dahulu.' });
      return;
    }

    setManualSubmitting(true);
    try {
      const { data: participant, error: lookupError } = await client
        .from('participants')
        .select('id, external_id, name, group_name')
        .eq('workspace_id', workspace.id)
        .eq('external_id', externalId)
        .maybeSingle();

      if (lookupError) {
        signalScanError();
        setResult({
          kind: 'error',
          message: 'Gagal memeriksa ID peserta.',
          detail: lookupError.message,
        });
        return;
      }

      if (!participant) {
        signalScanError();
        setResult({
          kind: 'error',
          message: `ID "${externalId}" tidak ditemukan di workspace ini.`,
        });
        return;
      }

      const ok = await recordAttendance(
        participant as ScannedParticipant,
        'manual'
      );
      if (ok) setManualId('');
    } finally {
      setManualSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Presensi hari ini ({today})
          </div>
          <div className="mt-0.5 text-2xl font-semibold text-slate-900">
            {todayCount ?? '—'} <span className="text-sm font-normal text-slate-600">hadir</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void (cameraActive ? stopCamera() : startCamera())}
          disabled={cameraStarting}
          className={`rounded-md px-4 py-2.5 text-sm font-medium transition-colors disabled:opacity-60 ${
            cameraActive
              ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              : 'bg-accent text-white hover:bg-accent-hover'
          }`}
        >
          {cameraStarting
            ? 'Membuka kamera...'
            : cameraActive
              ? 'Hentikan kamera'
              : 'Mulai kamera'}
        </button>
      </div>

      {result && (
        <div
          role={result.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`rounded-lg border px-4 py-5 text-center ${
            result.kind === 'success'
              ? 'border-green-300 bg-green-50 text-green-900'
              : result.kind === 'duplicate'
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          {result.kind === 'success' && (
            <>
              <div className="text-xs font-medium uppercase tracking-wider text-green-700">
                Presensi tercatat ({result.method === 'qr' ? 'QR' : 'Manual'}) · {result.time} WIB
              </div>
              <div className="mt-1 text-2xl font-semibold tracking-tight text-green-950 sm:text-3xl">
                {result.name}
              </div>
              <div className="mt-1 font-mono text-xs text-green-800">
                {result.externalId}
                {result.groupName ? ` · ${result.groupName}` : ''}
              </div>
            </>
          )}

          {result.kind === 'duplicate' && (
            <>
              <div className="text-sm font-semibold text-amber-900">
                {result.message}
              </div>
              <div className="mt-1 text-2xl font-semibold tracking-tight text-amber-950">
                {result.name}
              </div>
              <div className="mt-1 font-mono text-xs text-amber-800">
                {result.externalId}
              </div>
            </>
          )}

          {result.kind === 'error' && (
            <>
              <div className="text-base font-semibold text-red-800">
                {result.message}
              </div>
              {result.detail && (
                <div className="mt-1 text-xs text-red-700">{result.detail}</div>
              )}
            </>
          )}
        </div>
      )}

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-slate-500">
          Kamera scan QR (kamera belakang otomatis di HP)
        </div>
        <div className="p-4">
          <div
            id={readerId}
            className={`mx-auto w-full max-w-sm overflow-hidden rounded-md border border-slate-200 bg-slate-900 ${
              cameraActive || cameraStarting ? 'min-h-[260px]' : 'hidden'
            }`}
          />
          {!cameraActive && !cameraStarting && (
            <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm text-slate-600">
              Kamera belum aktif. Tekan <span className="font-medium text-slate-900">Mulai kamera</span> untuk memindai QR peserta.
            </div>
          )}
          {cameraError && (
            <div
              role="alert"
              className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {cameraError}
            </div>
          )}
          <p className="mt-3 text-center text-xs text-slate-500">
            Setelah terbaca, kamera langsung siap memindai peserta berikutnya tanpa perlu klik apa pun.
          </p>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">
          Input manual (cadangan)
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Ketik ID peserta (NIM / nomor anggota) jika kamera atau QR bermasalah.
        </p>
        <form
          onSubmit={(e) => void handleManualSubmit(e)}
          className="mt-3 flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder="Contoh: 2026001"
            aria-label="ID peserta"
            className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
          <button
            type="submit"
            disabled={manualSubmitting}
            className="rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {manualSubmitting ? 'Mencatat...' : 'Catat hadir'}
          </button>
        </form>
      </section>
    </div>
  );
}
