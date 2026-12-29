import * as XLSX from 'xlsx';
import { downloadBlob } from './qr';

export interface AttendanceExportRow {
  tanggal: string;
  jam: string;
  id: string;
  nama: string;
  kelompok: string;
  kategori: string;
  status: string;
  metode: string;
}

const HEADERS = [
  'Tanggal',
  'Jam (HH:MM WIB)',
  'ID',
  'Nama',
  'Kelompok',
  'Kategori',
  'Status',
  'Metode',
] as const;

export function buildReportBasename(
  mode: 'single' | 'range',
  singleDate: string,
  rangeStart: string,
  rangeEnd: string
): string {
  return mode === 'single'
    ? `laporan-presensi-${singleDate}`
    : `laporan-presensi-${rangeStart}_sampai_${rangeEnd}`;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function serializeAttendanceCsv(rows: AttendanceExportRow[]): string {
  const lines = [HEADERS.join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.tanggal,
        row.jam,
        row.id,
        row.nama,
        row.kelompok,
        row.kategori,
        row.status,
        row.metode,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function downloadAttendanceCsv(
  rows: AttendanceExportRow[],
  basename: string
): void {
  const csv = serializeAttendanceCsv(rows);
  downloadBlob(
    new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
    `${basename}.csv`
  );
}

export function downloadAttendanceExcel(
  rows: AttendanceExportRow[],
  basename: string
): void {
  const aoa: string[][] = [
    [...HEADERS],
    ...rows.map((r) => [
      r.tanggal,
      r.jam,
      r.id,
      r.nama,
      r.kelompok,
      r.kategori,
      r.status,
      r.metode,
    ]),
  ];

  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  sheet['!cols'] = [
    { wch: 12 }, // Tanggal
    { wch: 16 }, // Jam (HH:MM WIB)
    { wch: 16 }, // ID
    { wch: 28 }, // Nama
    { wch: 18 }, // Kelompok
    { wch: 24 }, // Kategori
    { wch: 10 }, // Status
    { wch: 10 }, // Metode
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Presensi');
  const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  downloadBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `${basename}.xlsx`
  );
}
