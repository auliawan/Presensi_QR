-- Tahap 11: Halaman peserta (kode workspace / scan QR) & pengumuman (PRD Bagian 2, 3.5, 5)
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Aman dijalankan pada database yang sudah memiliki tabel Tahap 1-10.
-- Tidak menambah GRANT tabel untuk role anon; akses peserta hanya lewat RPC SECURITY DEFINER.

-- 1. Helper generator kode workspace pendek (8 karakter, tanpa 0/O/1/I agar mudah diketik)
create or replace function public.generate_workspace_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  i integer;
begin
  loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.workspaces w where w.code = v_code);
  end loop;
  return v_code;
end;
$$;

revoke execute on function public.generate_workspace_code() from public, anon, authenticated;

-- 2. Tambah kolom code unik pada workspaces & backfill workspace yang sudah ada
alter table public.workspaces
  add column if not exists code text;

update public.workspaces
set code = public.generate_workspace_code()
where code is null or btrim(code) = '';

alter table public.workspaces
  alter column code set not null;

alter table public.workspaces
  alter column code set default public.generate_workspace_code();

create unique index if not exists idx_workspaces_code
  on public.workspaces (code);

-- 3. Tabel announcements (hanya owner/admin workspace lewat RLS; tidak ada GRANT ke anon)
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  body text not null check (btrim(body) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_announcements_workspace_created
  on public.announcements (workspace_id, created_at desc);

grant select, insert, update, delete
  on public.announcements
  to authenticated;

alter table public.announcements enable row level security;

drop policy if exists "announcements_select_member" on public.announcements;
create policy "announcements_select_member"
  on public.announcements for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "announcements_insert_member" on public.announcements;
create policy "announcements_insert_member"
  on public.announcements for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "announcements_update_member" on public.announcements;
create policy "announcements_update_member"
  on public.announcements for update
  to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "announcements_delete_member" on public.announcements;
create policy "announcements_delete_member"
  on public.announcements for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));

-- 4. Helper internal pembentuk payload portal peserta (hanya mengembalikan data & qr_token milik peserta sendiri)
create or replace function public.build_participant_portal_payload(p_participant_id uuid, p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_workspace_name text;
  v_name text;
  v_external_id text;
  v_group_name text;
  v_qr_token text;
  v_hadir integer := 0;
  v_izin integer := 0;
  v_sakit integer := 0;
  v_alpa integer := 0;
  v_total integer := 0;
  v_pct integer := 0;
  v_recent jsonb;
  v_announcements jsonb;
begin
  select w.name into v_workspace_name
  from public.workspaces w
  where w.id = p_workspace_id;

  select p.name, p.external_id, p.group_name, p.qr_token
    into v_name, v_external_id, v_group_name, v_qr_token
  from public.participants p
  where p.id = p_participant_id
    and p.workspace_id = p_workspace_id;

  select
    count(*) filter (where a.status = 'hadir')::int,
    count(*) filter (where a.status = 'izin')::int,
    count(*) filter (where a.status = 'sakit')::int,
    count(*) filter (where a.status = 'alpa')::int,
    count(*)::int
  into v_hadir, v_izin, v_sakit, v_alpa, v_total
  from public.attendance a
  where a.workspace_id = p_workspace_id
    and a.participant_id = p_participant_id;

  if v_total > 0 then
    v_pct := round((v_hadir::numeric / v_total::numeric) * 100)::int;
  end if;

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into v_recent
  from (
    select jsonb_build_object(
      'date', a.date::text,
      'time', to_char(a.checked_in_at at time zone 'Asia/Jakarta', 'HH24:MI'),
      'status', a.status::text,
      'method', a.method::text
    ) as item
    from public.attendance a
    where a.workspace_id = p_workspace_id
      and a.participant_id = p_participant_id
    order by a.date desc, a.checked_in_at desc
    limit 30
  ) sub;

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into v_announcements
  from (
    select jsonb_build_object(
      'id', an.id::text,
      'title', an.title::text,
      'body', an.body::text,
      'created_at', an.created_at,
      'updated_at', an.updated_at
    ) as item
    from public.announcements an
    where an.workspace_id = p_workspace_id
    order by an.created_at desc
    limit 30
  ) sub;

  return jsonb_build_object(
    'workspace_name', coalesce(v_workspace_name, ''),
    'participant_name', coalesce(v_name, ''),
    'external_id', coalesce(v_external_id, ''),
    'group_name', v_group_name,
    'qr_token', coalesce(v_qr_token, ''),
    'stats', jsonb_build_object(
      'hadir', v_hadir,
      'izin', v_izin,
      'sakit', v_sakit,
      'alpa', v_alpa,
      'total_records', v_total,
      'percentage', v_pct
    ),
    'recent_attendance', v_recent,
    'announcements', v_announcements
  );
end;
$$;

revoke execute on function public.build_participant_portal_payload(uuid, uuid) from public, anon, authenticated;

-- 5. RPC publik (anon & authenticated): masuk lewat kode workspace + ID peserta
create or replace function public.get_participant_portal_by_code(ws_code text, participant_external_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text := upper(btrim(coalesce(ws_code, '')));
  v_ext_id text := btrim(coalesce(participant_external_id, ''));
  v_workspace_id uuid;
  v_participant_id uuid;
begin
  if v_code = '' or v_ext_id = '' then
    raise exception 'Data peserta tidak ditemukan. Periksa kembali kode workspace dan ID peserta.'
      using errcode = 'P0002';
  end if;

  select w.id
    into v_workspace_id
  from public.workspaces w
  where upper(w.code) = v_code
  limit 1;

  if v_workspace_id is null then
    raise exception 'Data peserta tidak ditemukan. Periksa kembali kode workspace dan ID peserta.'
      using errcode = 'P0002';
  end if;

  select p.id
    into v_participant_id
  from public.participants p
  where p.workspace_id = v_workspace_id
    and p.external_id = v_ext_id
  limit 1;

  if v_participant_id is null then
    raise exception 'Data peserta tidak ditemukan. Periksa kembali kode workspace dan ID peserta.'
      using errcode = 'P0002';
  end if;

  return public.build_participant_portal_payload(v_participant_id, v_workspace_id);
end;
$$;

-- 6. RPC publik (anon & authenticated): masuk lewat scan QR pribadi (qr_token)
create or replace function public.get_participant_portal_by_token(p_qr_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_token text := btrim(coalesce(p_qr_token, ''));
  v_workspace_id uuid;
  v_participant_id uuid;
begin
  if v_token = '' then
    raise exception 'QR tidak valid atau peserta tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  select p.id, p.workspace_id
    into v_participant_id, v_workspace_id
  from public.participants p
  where p.qr_token = v_token
  limit 1;

  if v_participant_id is null then
    raise exception 'QR tidak valid atau peserta tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  return public.build_participant_portal_payload(v_participant_id, v_workspace_id);
end;
$$;

revoke execute on function public.get_participant_portal_by_code(text, text) from public;
revoke execute on function public.get_participant_portal_by_token(text) from public;
grant execute on function public.get_participant_portal_by_code(text, text) to anon, authenticated;
grant execute on function public.get_participant_portal_by_token(text) to anon, authenticated;
