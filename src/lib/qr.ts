import QRCode from 'qrcode';
import JSZip from 'jszip';
import type { Participant } from '../types/db';

/** Generates a 32-character random hex token using CSPRNG. */
export function generateQrToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function qrToDataUrl(token: string, width = 320): Promise<string> {
  return QRCode.toDataURL(token, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#FFFFFF' },
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mime = header.match(/:(.*?);/)?.[1] ?? 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function safeFilename(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'file'
  );
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function downloadParticipantQrPng(
  participant: Participant
): Promise<void> {
  const dataUrl = await qrToDataUrl(participant.qr_token, 512);
  const filename = `qr-${safeFilename(participant.external_id)}-${safeFilename(participant.name)}.png`;
  downloadBlob(dataUrlToBlob(dataUrl), filename);
}

export async function downloadAllQrZip(
  participants: Participant[],
  workspaceName: string,
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  const zip = new JSZip();
  const total = participants.length;

  for (let i = 0; i < total; i += 1) {
    const p = participants[i];
    const dataUrl = await qrToDataUrl(p.qr_token, 512);
    const filename = `${safeFilename(p.external_id)}-${safeFilename(p.name)}.png`;
    zip.file(filename, dataUrlToBlob(dataUrl));
    onProgress?.(i + 1, total);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, `qr-${safeFilename(workspaceName)}.zip`);
}
