import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Announcement, Workspace } from '../types/db';

interface AnnouncementsPageProps {
  client: SupabaseClient;
  workspace: Workspace;
}

export function AnnouncementsPage({
  client,
  workspace,
}: AnnouncementsPageProps) {
  const [items, setItems] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadAnnouncements = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: loadError } = await client
      .from('announcements')
      .select('id, workspace_id, title, body, created_at, updated_at')
      .eq('workspace_id', workspace.id)
      .order('created_at', { ascending: false });

    if (loadError) {
      setError(`Gagal memuat pengumuman: ${loadError.message}`);
      setLoading(false);
      return;
    }

    setItems((data ?? []) as Announcement[]);
    setLoading(false);
  }, [client, workspace.id]);

  useEffect(() => {
    setEditingId(null);
    setTitle('');
    setBody('');
    setConfirmDeleteId(null);
    void loadAnnouncements();
  }, [loadAnnouncements]);

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setBody('');
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle) {
      setError('Judul pengumuman wajib diisi.');
      return;
    }
    if (!cleanBody) {
      setError('Isi pengumuman wajib diisi.');
      return;
    }

    setSaving(true);
    if (editingId) {
      const { error: updateError } = await client
        .from('announcements')
        .update({
          title: cleanTitle,
          body: cleanBody,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editingId)
        .eq('workspace_id', workspace.id);
      if (updateError) {
        setError(`Gagal memperbarui pengumuman: ${updateError.message}`);
        setSaving(false);
        return;
      }
    } else {
      const { error: insertError } = await client
        .from('announcements')
        .insert({
          workspace_id: workspace.id,
          title: cleanTitle,
          body: cleanBody,
        });
      if (insertError) {
        setError(`Gagal membuat pengumuman: ${insertError.message}`);
        setSaving(false);
        return;
      }
    }

    resetForm();
    await loadAnnouncements();
    setSaving(false);
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setError(null);
    const { error: deleteError } = await client
      .from('announcements')
      .delete()
      .eq('id', id)
      .eq('workspace_id', workspace.id);

    if (deleteError) {
      setError(`Gagal menghapus pengumuman: ${deleteError.message}`);
      setDeletingId(null);
      return;
    }

    if (editingId === id) resetForm();
    setConfirmDeleteId(null);
    setDeletingId(null);
    await loadAnnouncements();
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-lg border border-slate-200 bg-white p-4"
        noValidate
      >
        <h2 className="text-base font-semibold text-slate-900">
          {editingId ? 'Ubah pengumuman' : 'Buat pengumuman'}
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Pengumuman tampil di halaman peserta workspace ini, dari yang terbaru.
        </p>

        <div className="mt-3 space-y-3">
          <div>
            <label
              htmlFor="announcement-title"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Judul
            </label>
            <input
              id="announcement-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Jadwal pertemuan pekan ini"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>

          <div>
            <label
              htmlFor="announcement-body"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Isi pengumuman
            </label>
            <textarea
              id="announcement-body"
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Tulis informasi untuk peserta..."
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-accent px-4 py-1.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {saving
              ? 'Menyimpan...'
              : editingId
                ? 'Simpan perubahan'
                : 'Terbitkan'}
          </button>
        </div>
      </form>

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-900">
          Daftar pengumuman ({items.length})
        </div>

        {loading ? (
          <div className="px-4 py-8 text-center text-sm text-slate-600">
            Memuat pengumuman...
          </div>
        ) : items.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-600">
            Belum ada pengumuman di workspace ini.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">
            {items.map((item) => (
              <li key={item.id} className="px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {item.title}
                    </h3>
                    <div className="mt-0.5 font-mono text-xs text-slate-500">
                      {item.created_at.slice(0, 10)}
                    </div>
                  </div>

                  {confirmDeleteId === item.id ? (
                    <span className="inline-flex items-center gap-2 text-xs">
                      <span className="text-slate-600">Hapus?</span>
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDelete(item.id)}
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
                    <span className="inline-flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setTitle(item.title);
                          setBody(item.body);
                          setConfirmDeleteId(null);
                          setError(null);
                        }}
                        className="font-medium text-slate-700 hover:text-slate-900"
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="font-medium text-red-700 hover:text-red-800"
                      >
                        Hapus
                      </button>
                    </span>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-line text-sm text-slate-700">
                  {item.body}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
