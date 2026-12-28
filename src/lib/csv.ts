export interface CsvParticipantRow {
  rowNumber: number;
  name: string;
  external_id: string;
  group_name: string | null;
}

export interface CsvRowError {
  rowNumber: number;
  reason: string;
  raw?: string;
}

export interface CsvParseResult {
  headerError?: string;
  valid: CsvParticipantRow[];
  errors: CsvRowError[];
}

/** Parses RFC-4180 style CSV text (handles quoted fields, escaped quotes, CRLF, BOM). */
function parseCsvLines(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];

    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

export function parseParticipantsCsv(
  text: string,
  existingExternalIds: Set<string>
): CsvParseResult {
  const rows = parseCsvLines(text).filter((r) =>
    r.some((cell) => cell.trim().length > 0)
  );

  if (rows.length === 0) {
    return { headerError: 'File CSV kosong.', valid: [], errors: [] };
  }

  const header = rows[0].map((col) => col.trim().toLowerCase());
  const nameIdx = header.indexOf('nama');
  const idIdx = header.indexOf('id');
  const groupIdx = header.indexOf('kelompok');

  if (nameIdx === -1 || idIdx === -1) {
    return {
      headerError:
        'Header CSV wajib memiliki kolom "nama" dan "id" (kolom "kelompok" opsional). Contoh: nama,id,kelompok',
      valid: [],
      errors: [],
    };
  }

  const valid: CsvParticipantRow[] = [];
  const errors: CsvRowError[] = [];
  const seenInFile = new Set<string>();
  const existingLower = new Set(
    Array.from(existingExternalIds, (id) => id.trim().toLowerCase())
  );

  for (let i = 1; i < rows.length; i += 1) {
    const rowNumber = i + 1;
    const cols = rows[i];
    const name = (cols[nameIdx] ?? '').trim();
    const externalId = (cols[idIdx] ?? '').trim();
    const rawGroup = groupIdx >= 0 ? (cols[groupIdx] ?? '').trim() : '';
    const rawLabel = cols.join(',');

    if (!name && !externalId) {
      errors.push({
        rowNumber,
        reason: 'Nama dan ID kosong.',
        raw: rawLabel,
      });
      continue;
    }
    if (!name) {
      errors.push({ rowNumber, reason: 'Nama wajib diisi.', raw: rawLabel });
      continue;
    }
    if (!externalId) {
      errors.push({ rowNumber, reason: 'ID wajib diisi.', raw: rawLabel });
      continue;
    }

    const idKey = externalId.toLowerCase();
    if (seenInFile.has(idKey)) {
      errors.push({
        rowNumber,
        reason: `ID "${externalId}" duplikat di dalam file CSV.`,
        raw: rawLabel,
      });
      continue;
    }
    if (existingLower.has(idKey)) {
      errors.push({
        rowNumber,
        reason: `ID "${externalId}" sudah terdaftar di workspace ini.`,
        raw: rawLabel,
      });
      continue;
    }

    seenInFile.add(idKey);
    valid.push({
      rowNumber,
      name,
      external_id: externalId,
      group_name: rawGroup || null,
    });
  }

  return { valid, errors };
}
