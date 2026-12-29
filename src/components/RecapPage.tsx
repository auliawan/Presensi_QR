import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatJakartaTime, getJakartaDate } from '../lib/date';
import {
  buildReportBasename,
  downloadAttendanceCsv,
  downloadAttendanceExcel,
  type AttendanceExportRow,
} from '../lib/export';
import type {
  AttendanceMethod,
  AttendanceStatus,
  Category,
  Participant,
  ParticipantCategory,
  Workspace,
} from '../types/db';

interface RecapPageProps {
  client: SupabaseClient;
  workspace: Workspace;
  onTodayCountChange?: (count: number) => void;
}

interface AttendanceRow {
  id: string;
  workspace_id: string;
  participant_id: string;
  date: string;
  checked_in_at: string;
  status: AttendanceStatus;
  method: AttendanceMethod;
}

const STATUS_OPTIONS: { value: AttendanceStatus; label: string }[] = [
  { value: 'hadir', label: 'Hadir' },
  { value: 'izin', label: 'Izin' },
  { value: 'sakit', label: 'Sakit' },
  { value: 'alpa', label: 'Alpa' },
];

export function RecapPage({
  client,
  workspace,
  onTodayCountChange,
}: RecapPageProps) {
  const today = getJakartaDate();

  const [filterMode, setFilterMode] = useState<'single' | 'range'>('single');
  const [selectedDate, setSelectedDate] = useState(today);
  const [rangeStart, setRangeStart] = useState(today);
  const [rangeEnd, setRangeEnd] = useState(today);
  const [selectedGroup, setSelectedGroup] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [query, setQuery] = useState('');

  const [participants, setParticipants] = useState<Participant[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [participantCategories, setParticipantCategories] = useState<ParticipantCategory[]>([]);
  const [records, setRecords] = useState<AttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);

    const startDate = filterMode === 'single' ? selectedDate : rangeStart;
    const endDate = filterMode === 'single' ? selectedDate : rangeEnd;

    if (filterMode === 'range' && startDate > endDate) {
      setError('Tanggal mulai tidak boleh lebih besar dari tanggal akhir.');
      setRecords([]);
      setLoading(false);
      return;
    }

    const [participantRes, attendanceRes, categoryRes] = await Promise.all([
      client
        .from('participants')
        .select('id, workspace_id, external_id, name, group_name, qr_token, created_at')
        .eq('workspace_id', workspace.id)
        .order('name', { ascending: true }),
      client
        .from('attendance')
        .select('id, workspace_id, participant_id, date, checked_in_at, status, method')
        .eq('workspace_id', workspace.id)
        .gte('date', startDate)
        .lte('date', endDate)
        .order('date', { ascending: false })
        .order('checked_in_at', { ascending: false }),
      client
        .from('categories')
        .select('id, workspace_id, name, created_at')
        .eq('workspace_id', workspace.id)
        .order('name', { ascending: true }),
    ]);

    if (participantRes.error) {
      setError(`Gagal memuat peserta: ${participantRes.error.message}`);
      setLoading(false);
      return;
    }
    if (attendanceRes.error) {
      setError(`Gagal memuat presensi: ${attendanceRes.error.message}`);
      setLoading(false);
      return;
    }
    if (categoryRes.error) {
      setError(`Gagal memuat kategori: ${categoryRes.error.message}`);
      setLoading(false);
      return;
    }

    const nextParticipants = (participantRes.data ?? []) as Participant[];
    const nextRecords = (attendanceRes.data ?? []) as AttendanceRow[];
    const nextCategories = (categoryRes.data ?? []) as Category[];

    let links: ParticipantCategory[] = [];
    if (nextCategories.length > 0 && nextParticipants.length > 0) {
      const { data: linkData, error: linkError } = await client
        .from('participant_categories')
        .select('participant_id, category_id')
        .in(
          'category_id',
          nextCategories.map((c) => c.id)
        );
      if (linkError) {
        setError(`Gagal memuat relasi kategori: ${linkError.message}`);
        setLoading(false);
        return;
      }
      links = (linkData ?? []) as ParticipantCategory[];
    }

    setParticipants(nextParticipants);
    setCategories(nextCategories);
    setParticipantCategories(links);
    setSelectedCategoryId((prev) =>
      prev && nextCategories.some((c) => c.id === prev) ? prev : ''
    );
    setRecords(nextRecords);

    if (filterMode === 'single' && selectedDate === today) {
      onTodayCountChange?.(nextRecords.length);
    }
    setLoading(false);
  }, [
    client,
    filterMode,
    onTodayCountChange,
    rangeEnd,
    rangeStart,
    selectedDate,
    today,
    workspace.id,
  ]);

  useEffect(() => {
    setConfirmDeleteId(null);
    void loadData();
  }, [loadData]);

  const participantById = useMemo(() => {
    const map = new Map<string, Participant>();
    for (const p of participants) map.set(p.id, p);
    return map;
  }, [participants]);

  const categoryById = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const categoryIdsByParticipant = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const link of participantCategories) {
      if (!categoryById.has(link.category_id)) continue;
      const existing = map.get(link.participant_id) ?? [];
      existing.push(link.category_id);
      map.set(link.participant_id, existing);
    }
    for (const ids of map.values()) {
      ids.sort((a, b) =>
        (categoryById.get(a)?.name ?? '').localeCompare(
          categoryById.get(b)?.name ?? ''
        )
      );
    }
    return map;
  }, [categoryById, participantCategories]);

  const getCategoryNames = useCallback(
    (participantId: string) =>
      (categoryIdsByParticipant.get(participantId) ?? [])
        .map((id) => categoryById.get(id)?.name ?? '')
        .filter(Boolean),
    [categoryById, categoryIdsByParticipant]
  );

  const groupOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of participants) {
      if (p.group_name?.trim()) set.add(p.group_name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [participants]);

  const normalizedQuery = query.trim().toLowerCase();

  const matchesParticipantFilter = useCallback(
    (p: Participant | undefined) => {
      if (!p) return false;
      if (selectedGroup && (p.group_name ?? '') !== selectedGroup) return false;
      if (selectedCategoryId) {
        const ids = categoryIdsByParticipant.get(p.id) ?? [];
        if (!ids.includes(selectedCategoryId)) return false;
      }
      if (normalizedQuery) {
        return (
          p.name.toLowerCase().includes(normalizedQuery) ||
          p.external_id.toLowerCase().includes(normalizedQuery)
        );
      }
      return true;
    },
    [categoryIdsByParticipant, normalizedQuery, selectedCategoryId, selectedGroup]
  );

  const filteredRecords = useMemo(
    () => records.filter((r) => matchesParticipantFilter(participantById.get(r.participant_id))),
    [matchesParticipantFilter, participantById, records]
  );

  // Single-date summary is scoped to the selected group and category (not text search) so totals reconcile cleanly.
  const groupParticipants = useMemo(
    () =>
      participants.filter((p) => {
        if (selectedGroup && (p.group_name ?? '') !== selectedGroup) return false;
        if (selectedCategoryId) {
          const ids = categoryIdsByParticipant.get(p.id) ?? [];
          if (!ids.includes(selectedCategoryId)) return false;
        }
        return true;
      }),
    [categoryIdsByParticipant, participants, selectedCategoryId, selectedGroup]
  );

  const recordedIdsForSelectedDate = useMemo(
    () => new Set(records.map((r) => r.participant_id)),
    [records]
  );

  const summary = useMemo(() => {
    const total = groupParticipants.length;
    const groupIds = new Set(groupParticipants.map((p) => p.id));
    const groupRecords = records.filter((r) => groupIds.has(r.participant_id));
    const hadir = groupRecords.filter((r) => r.status === 'hadir').length;
    const belumHadir = groupParticipants.filter(
      (p) => !recordedIdsForSelectedDate.has(p.id)
    ).length;
    const percent = total > 0 ? Math.round((hadir / total) * 100) : 0;
    return { total, hadir, belumHadir, percent, otherRecorded: groupRecords.length - hadir };
  }, [groupParticipants, recordedIdsForSelectedDate, records]);

  const absentParticipants = useMemo(
    () =>
      filterMode === 'single'
        ? participants.filter(
            (p) =>
              !recordedIdsForSelectedDate.has(p.id) &&
              matchesParticipantFilter(p)
          )
        : [],
    [filterMode, matchesParticipantFilter, participants, recordedIdsForSelectedDate]
  );

  async function syncTodayHeaderCount() {
    if (filterMode === 'single' && selectedDate === today) return;
    const { count, error: countError } = await client
      .from('attendance')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspace.id)
      .eq('date', today);
    if (!countError) onTodayCountChange?.(count ?? 0);
  }

  async function handleStatusChange(recordId: string, status: AttendanceStatus) {
    setUpdatingId(recordId);
    setError(null);
    const { error: updateError } = await client
      .from('attendance')
      .update({ status })
      .eq('id', recordId)
      .eq('workspace_id', workspace.id);

    if (updateError) {
      setError(`Gagal mengubah status: ${updateError.message}`);
      setUpdatingId(null);
      return;
    }

    setRecords((prev) =>
      prev.map((row) => (row.id === recordId ? { ...row, status } : row))
    );
    setUpdatingId(null);
  }

  async function handleDelete(recordId: string) {
    setUpdatingId(recordId);
    setError(null);
    const { error: deleteError } = await client
      .from('attendance')
      .delete()
      .eq('id', recordId)
      .eq('workspace_id', workspace.id);

    if (deleteError) {
      setError(`Gagal menghapus catatan: ${deleteError.message}`);
      setUpdatingId(null);
      return;
    }

    setConfirmDeleteId(null);
    setUpdatingId(null);
    await loadData();
    await syncTodayHeaderCount();
  }

  async function handleQuickMark(
    participant: Participant,
    status: 'izin' | 'sakit'
  ) {
    setMarkingId(participant.id);
    setError(null);
    const { error: insertError } = await client.from('attendance').insert({
      workspace_id: workspace.id,
      participant_id: participant.id,
      date: selectedDate,
      status,
      method: 'manual',
    });

    if (insertError) {
      setError(
        insertError.code === '23505'
          ? `${participant.name} sudah memiliki catatan presensi pada ${selectedDate}.`
          : `Gagal mencatat ${status}: ${insertError.message}`
      );
      setMarkingId(null);
      await loadData();
      return;
    }

    setMarkingId(null);
    await loadData();
    await syncTodayHeaderCount();
  }

  const STATUS_LABEL: Record<AttendanceStatus, string> = {
    hadir: 'Hadir',
    izin: 'Izin',
    sakit: 'Sakit',
    alpa: 'Alpa',
  };

  function getExportPayload(): {
    rows: AttendanceExportRow[];
    basename: string;
  } {
    const rows: AttendanceExportRow[] = filteredRecords.map((row) => {
      const p = participantById.get(row.participant_id);
      return {
        tanggal: row.date,
        jam: `${formatJakartaTime(row.checked_in_at)} WIB`,
        id: p?.external_id ?? '',
        nama: p?.name ?? '',
        kelompok: p?.group_name ?? '',
        kategori: p ? getCategoryNames(p.id).join(', ') : '',
        status: STATUS_LABEL[row.status],
        metode: row.method === 'qr' ? 'QR' : 'Manual',
      };
    });
    const basename = buildReportBasename(
      filterMode,
      selectedDate,
      rangeStart,
      rangeEnd
    );
    return { rows, basename };
  }

  function handleExportCsv() {
    if (filteredRecords.length === 0) return;
    const { rows, basename } = getExportPayload();
    downloadAttendanceCsv(rows, basename);
  }

  function handleExportExcel() {
    if (filteredRecords.length === 0) return;
    const { rows, basename } = getExportPayload();
    downloadAttendanceExcel(rows, basename);
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setFilterMode('single')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              filterMode === 'single'
                ? 'bg-accent text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Satu tanggal
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('range')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              filterMode === 'range'
                ? 'bg-accent text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Rentang tanggal
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {filterMode === 'single' ? (
            <div>
              <label
                htmlFor="recap-date"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Tanggal
              </label>
              <input
                id="recap-date"
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="recap-start"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Dari tanggal
                </label>
                <input
                  id="recap-start"
                  type="date"
                  value={rangeStart}
                  onChange={(e) => setRangeStart(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                />
              </div>
              <div>
                <label
                  htmlFor="recap-end"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Sampai tanggal
                </label>
                <input
                  id="recap-end"
                  type="date"
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                />
              </div>
            </>
          )}

          <div>
            <label
              htmlFor="recap-group"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Kelompok
            </label>
            <select
              id="recap-group"
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              <option value="">Semua kelompok</option>
              {groupOptions.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="recap-category"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Kategori
            </label>
            <select
              id="recap-category"
              value={selectedCategoryId}
              onChange={(e) => setSelectedCategoryId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              <option value="">Semua kategori</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="recap-search"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Cari nama atau ID
            </label>
            <input
              id="recap-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Contoh: Budi atau 2026001"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {filterMode === 'single' && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-slate-500">
            Ringkasan {selectedDate}
            {selectedGroup ? ` · ${selectedGroup}` : ''}
            {selectedCategoryId ? ` · ${categoryById.get(selectedCategoryId)?.name ?? ''}` : ''}
          </div>
          <dl className="grid grid-cols-2 divide-x divide-y divide-slate-200 sm:grid-cols-4 sm:divide-y-0">
            <div className="px-4 py-3">
              <dt className="text-xs text-slate-500">Total peserta</dt>
              <dd className="mt-0.5 text-xl font-semibold text-slate-900">
                {summary.total}
              </dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-xs text-slate-500">Hadir</dt>
              <dd className="mt-0.5 text-xl font-semibold text-slate-900">
                {summary.hadir}
                {summary.otherRecorded > 0 && (
                  <span className="ml-1.5 text-xs font-normal text-slate-500">
                    (+{summary.otherRecorded} izin/sakit/alpa)
                  </span>
                )}
              </dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-xs text-slate-500">Belum hadir</dt>
              <dd className="mt-0.5 text-xl font-semibold text-slate-900">
                {summary.belumHadir}
              </dd>
            </div>
            <div className="px-4 py-3">
              <dt className="text-xs text-slate-500">Persentase hadir</dt>
              <dd className="mt-0.5 text-xl font-semibold text-slate-900">
                {summary.percent}%
              </dd>
            </div>
          </dl>
        </section>
      )}

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div className="text-sm font-medium text-slate-900">
            Tabel presensi ({filteredRecords.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || filteredRecords.length === 0}
              onClick={handleExportCsv}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Unduh CSV
            </button>
            <button
              type="button"
              disabled={loading || filteredRecords.length === 0}
              onClick={handleExportExcel}
              className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              Unduh Excel
            </button>
          </div>
        </div>

        {loading ? (
          <div className="px-4 py-8 text-center text-sm text-slate-600">
            Memuat data presensi...
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-600">
            {filterMode === 'single' &&
            selectedDate === today &&
            !selectedGroup &&
            !selectedCategoryId &&
            !query
              ? 'Belum ada presensi hari ini. Buka halaman Scan untuk mulai.'
              : 'Tidak ada catatan presensi yang cocok dengan filter ini.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5">Jam</th>
                  <th className="px-3 py-2.5">ID</th>
                  <th className="px-3 py-2.5">Nama</th>
                  <th className="px-3 py-2.5">Kelompok</th>
                  <th className="px-3 py-2.5">Kategori</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Metode</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRecords.map((row) => {
                  const p = participantById.get(row.participant_id);
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-700">
                        {row.date}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-700">
                        {formatJakartaTime(row.checked_in_at)} WIB
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-700">
                        {p?.external_id ?? '—'}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {p?.name ?? '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {p?.group_name ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        {(() => {
                          const names = p ? getCategoryNames(p.id) : [];
                          if (names.length === 0) {
                            return <span className="text-slate-400">—</span>;
                          }
                          return (
                            <div className="flex flex-wrap gap-1">
                              {names.map((name) => (
                                <span
                                  key={name}
                                  className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700"
                                >
                                  {name}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          aria-label={`Status ${p?.name ?? row.id}`}
                          value={row.status}
                          disabled={updatingId === row.id}
                          onChange={(e) =>
                            void handleStatusChange(
                              row.id,
                              e.target.value as AttendanceStatus
                            )
                          }
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-60"
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">
                        {row.method === 'qr' ? 'QR' : 'Manual'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {confirmDeleteId === row.id ? (
                          <span className="inline-flex items-center gap-2 text-xs">
                            <span className="text-slate-600">Hapus?</span>
                            <button
                              type="button"
                              disabled={updatingId === row.id}
                              onClick={() => void handleDelete(row.id)}
                              className="font-medium text-red-700 hover:underline disabled:opacity-50"
                            >
                              Ya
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
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(row.id)}
                            className="text-xs font-medium text-red-700 hover:text-red-800"
                          >
                            Hapus
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {filterMode === 'single' && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
            Belum hadir ({absentParticipants.length})
          </div>

          {loading ? (
            <div className="px-4 py-6 text-center text-sm text-slate-600">
              Memuat daftar belum hadir...
            </div>
          ) : participants.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-600">
              Belum ada peserta terdaftar di workspace ini.
            </div>
          ) : absentParticipants.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-600">
              Tidak ada peserta belum hadir untuk filter ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">ID</th>
                    <th className="px-4 py-2.5">Nama</th>
                    <th className="px-4 py-2.5">Kelompok</th>
                    <th className="px-4 py-2.5 text-right">Tandai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {absentParticipants.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-slate-700">
                        {p.external_id}
                      </td>
                      <td className="px-4 py-2 font-medium text-slate-900">
                        {p.name}
                      </td>
                      <td className="px-4 py-2 text-slate-600">
                        {p.group_name ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        <span className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={markingId === p.id}
                            onClick={() => void handleQuickMark(p, 'izin')}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Izin
                          </button>
                          <button
                            type="button"
                            disabled={markingId === p.id}
                            onClick={() => void handleQuickMark(p, 'sakit')}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Sakit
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
      )}
    </div>
  );
}
