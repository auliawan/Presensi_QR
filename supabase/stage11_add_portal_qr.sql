-- Tambahan Tahap 11: Kembalikan qr_token milik peserta sendiri pada portal peserta
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Aman dijalankan ulang (create or replace). Tidak pernah mengembalikan token peserta lain.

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
