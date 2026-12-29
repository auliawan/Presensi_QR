import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import type { SupabaseClient } from '@supabase/supabase-js';
import { downloadBlob, qrToDataUrl, safeFilename } from '../lib/qr';
import type { AttendanceStatus, ParticipantPortalData } from '../types/db';

interface ParticipantPortalPageProps {
  client: SupabaseClient;
  onBackToLogin: () => void;
}

type EntryMode = 'code' | 'qr';

const STATUS_LABEL: Record<AttendanceStatus, string> = {
  hadir: 'Hadir',
  izin: 'Izin',
  sakit: 'Sakit',
  alpa: 'Alpa',
};

const GENERIC_ERROR =
  'Data peserta tidak ditemukan. Periksa kembali kode workspace, ID peserta, atau QR Anda.';

export function ParticipantPortalPage({
  client,
  onBackToLogin,
}: ParticipantPortalPageProps) {
  const readerId = useId().replace(/:/g, '');
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const busyRef = useRef(false);

  const [mode, setMode] = useState<EntryMode>('code');
  const [workspaceCode, setWorkspaceCode] = useState('');
  const [externalId, setExternalId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);

  const [portalData, setPortalData] = useState<ParticipantPortalData | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!portalData?.qr_token) {
      setQrDataUrl(null);
      return;
    }
    void qrToDataUrl(portalData.qr_token, 512).then((url) => {
      if (!cancelled) setQrDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [portalData?.qr_token]);

  async function handleDownloadQr() {
    if (!portalData?.qr_token) return;
    const dataUrl = await qrToDataUrl(portalData.qr_token, 512);
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    const filename = `qr-${safeFilename(portalData.external_id)}-${safeFilename(portalData.participant_name)}.png`;
    downloadBlob(blob, filename);
  }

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
      // Ignore stop errors when camera was already released by browser.
    } finally {
      setCameraActive(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const lookupByToken = useCallback(
    async (rawToken: string) => {
      const token = rawToken.trim();
      if (!token || busyRef.current) return;
      busyRef.current = true;
      setError(null);
      setSubmitting(true);

      try {
        const { data, error: rpcError } = await client.rpc(
          'get_participant_portal_by_token',
          { p_qr_token: token }
        );
        if (rpcError || !data) {
          setError(GENERIC_ERROR);
          return;
        }
        await stopCamera();
        setPortalData(data as ParticipantPortalData);
      } finally {
        setSubmitting(false);
        busyRef.current = false;
      }
    },
    [client, stopCamera]
  );

  const lookupByTokenRef = useRef(lookupByToken);
  lookupByTokenRef.current = lookupByToken;

  async function startCamera() {
    if (scannerRef.current || cameraStarting) return;
    setError(null);
    setCameraStarting(true);

    const instance = new Html5Qrcode(readerId);
    scannerRef.current = instance;

    try {
      await instance.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 }, aspectRatio: 1 },
        (decodedText) => {
          void lookupByTokenRef.current(decodedText);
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
      setError(
        msg.toLowerCase().includes('permission') ||
          msg.toLowerCase().includes('notallowed')
          ? 'Izin kamera ditolak. Aktifkan izin kamera di browser atau masuk dengan kode workspace dan ID.'
          : 'Kamera tidak bisa dibuka. Coba masuk dengan kode workspace dan ID.'
      );
    } finally {
      setCameraStarting(false);
    }
  }

  async function switchMode(next: EntryMode) {
    if (next === mode) return;
    setError(null);
    if (mode === 'qr') {
      await stopCamera();
    }
    setMode(next);
  }

  async function handleCodeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const code = workspaceCode.trim().toUpperCase();
    const id = externalId.trim();
    if (!code || !id) {
      setError('Kode workspace dan ID peserta wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const { data, error: rpcError } = await client.rpc(
        'get_participant_portal_by_code',
        {
          ws_code: code,
          participant_external_id: id,
        }
      );
      if (rpcError || !data) {
        setError(GENERIC_ERROR);
        return;
      }
      setPortalData(data as ParticipantPortalData);
    } finally {
      setSubmitting(false);
    }
  }

  if (portalData) {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-6">
        <div className="mx-auto max-w-lg space-y-4">
          <header className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
            <div className="min-w-0">
              <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
                {portalData.workspace_name}
              </div>
              <h1 className="mt-1 truncate text-xl font-semibold tracking-tight text-slate-900">
                {portalData.participant_name}
              </h1>
              <p className="mt-0.5 font-mono text-xs text-slate-600">
                {portalData.external_id}
                {portalData.group_name ? ` · ${portalData.group_name}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPortalData(null);
                setError(null);
              }}
              className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Keluar
            </button>
          </header>

          <section className="rounded-lg border border-slate-200 bg-white p-5 text-center">
            <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
              QR presensi saya
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Tunjukkan QR ini kepada petugas untuk mencatat presensi.
            </p>
            <div className="mx-auto mt-4 flex w-fit items-center justify-center rounded-md border border-slate-200 bg-white p-4">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR ${portalData.participant_name}`}
                  className="h-60 w-60 object-contain"
                />
              ) : (
                <div className="flex h-60 w-60 items-center justify-center text-xs text-slate-500">
                  Menyiapkan QR...
                </div>
              )}
            </div>
            <div className="mt-3 text-base font-semibold text-slate-900">
              {portalData.participant_name}
            </div>
            <div className="font-mono text-xs text-slate-600">
              {portalData.external_id}
            </div>
            {portalData.qr_token && (
              <button
                type="button"
                onClick={() => void handleDownloadQr()}
                className="mt-4 w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover sm:w-auto"
              >
                Unduh PNG
              </button>
            )}
          </section>

          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-slate-500">
              Statistik kehadiran pribadi
            </div>
            <dl className="grid grid-cols-2 divide-x divide-y divide-slate-200 sm:grid-cols-5 sm:divide-y-0">
              <div className="px-3 py-3">
                <dt className="text-xs text-slate-500">Hadir</dt>
                <dd className="mt-0.5 text-lg font-semibold text-slate-900">
                  {portalData.stats.hadir}
                </dd>
              </div>
              <div className="px-3 py-3">
                <dt className="text-xs text-slate-500">Izin</dt>
                <dd className="mt-0.5 text-lg font-semibold text-slate-900">
                  {portalData.stats.izin}
                </dd>
              </div>
              <div className="px-3 py-3">
                <dt className="text-xs text-slate-500">Sakit</dt>
                <dd className="mt-0.5 text-lg font-semibold text-slate-900">
                  {portalData.stats.sakit}
                </dd>
              </div>
              <div className="px-3 py-3">
                <dt className="text-xs text-slate-500">Alpa</dt>
                <dd className="mt-0.5 text-lg font-semibold text-slate-900">
                  {portalData.stats.alpa}
                </dd>
              </div>
              <div className="col-span-2 px-3 py-3 sm:col-span-1">
                <dt className="text-xs text-slate-500">Persentase</dt>
                <dd className="mt-0.5 text-lg font-semibold text-accent">
                  {portalData.stats.percentage}%
                </dd>
              </div>
            </dl>
          </section>

          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
              Pengumuman ({portalData.announcements.length})
            </div>
            {portalData.announcements.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-slate-600">
                Belum ada pengumuman dari workspace ini.
              </div>
            ) : (
              <ul className="divide-y divide-slate-200">
                {portalData.announcements.map((item) => (
                  <li key={item.id} className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-sm font-semibold text-slate-900">
                        {item.title}
                      </h2>
                      <span className="shrink-0 font-mono text-xs text-slate-500">
                        {item.created_at.slice(0, 10)}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-line text-sm text-slate-700">
                      {item.body}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
              Riwayat kehadiran terakhir ({portalData.recent_attendance.length})
            </div>
            {portalData.recent_attendance.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-slate-600">
                Belum ada catatan kehadiran.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Tanggal</th>
                      <th className="px-4 py-2">Jam</th>
                      <th className="px-4 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {portalData.recent_attendance.map((row, idx) => (
                      <tr key={`${row.date}-${idx}`}>
                        <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-slate-700">
                          {row.date}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-slate-700">
                          {row.time} WIB
                        </td>
                        <td className="px-4 py-2 text-xs font-medium text-slate-800">
                          {STATUS_LABEL[row.status]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6">
        <div className="mb-5">
          <div className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
            Presensi QR · Halaman Peserta
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Cek kehadiran
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Lihat statistik kehadiran pribadi dan pengumuman workspace Anda.
          </p>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void switchMode('code')}
            className={`rounded-md px-3 py-2 text-xs font-medium ${
              mode === 'code'
                ? 'bg-accent text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Kode & ID
          </button>
          <button
            type="button"
            onClick={() => void switchMode('qr')}
            className={`rounded-md px-3 py-2 text-xs font-medium ${
              mode === 'qr'
                ? 'bg-accent text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Scan QR saya
          </button>
        </div>

        {mode === 'code' ? (
          <form onSubmit={(e) => void handleCodeSubmit(e)} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="ws-code"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Kode workspace
              </label>
              <input
                id="ws-code"
                type="text"
                autoCapitalize="characters"
                value={workspaceCode}
                onChange={(e) => setWorkspaceCode(e.target.value.toUpperCase())}
                placeholder="Contoh: AB3K7M9Q"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase tracking-wider text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
            </div>

            <div>
              <label
                htmlFor="participant-ext-id"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                ID peserta
              </label>
              <input
                id="participant-ext-id"
                type="text"
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                placeholder="NIM / nomor anggota"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {submitting ? 'Memeriksa...' : 'Lihat kehadiran'}
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <div
              id={readerId}
              className={`w-full overflow-hidden rounded-md border border-slate-200 bg-slate-900 ${
                cameraActive || cameraStarting ? 'min-h-[240px]' : 'hidden'
              }`}
            />
            {!cameraActive && !cameraStarting && (
              <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
                Arahkan kamera ke QR pribadi Anda untuk masuk.
              </div>
            )}
            <button
              type="button"
              disabled={cameraStarting || submitting}
              onClick={() => void (cameraActive ? stopCamera() : startCamera())}
              className={`w-full rounded-md px-4 py-2.5 text-sm font-medium disabled:opacity-60 ${
                cameraActive
                  ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  : 'bg-accent text-white hover:bg-accent-hover'
              }`}
            >
              {cameraStarting
                ? 'Membuka kamera...'
                : submitting
                  ? 'Memeriksa QR...'
                  : cameraActive
                    ? 'Hentikan kamera'
                    : 'Mulai kamera'}
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <div className="mt-5 border-t border-slate-200 pt-4 text-center text-sm">
          <button
            type="button"
            onClick={() => {
              void stopCamera();
              onBackToLogin();
            }}
            className="font-medium text-accent hover:text-accent-hover"
          >
            Kembali ke halaman masuk
          </button>
        </div>
      </div>
    </main>
  );
}
