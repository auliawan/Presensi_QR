-- Tahap 1: Skema Database Presensi QR + Row Level Security (PRD Bagian 5)
-- Jalankan seluruh script ini di Supabase Dashboard -> SQL Editor -> New query -> Run.

-- 1. Enum types
create type public.workspace_role as enum ('owner', 'admin');
create type public.workspace_request_status as enum ('pending', 'approved', 'rejected');
create type public.attendance_status as enum ('hadir', 'izin', 'sakit', 'alpa');
create type public.attendance_method as enum ('qr', 'manual');

-- 2. Tables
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

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  code text not null unique default public.generate_workspace_code(),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.workspace_role not null,
  primary key (workspace_id, user_id)
);

create table public.workspace_invites (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  role public.workspace_role not null default 'admin' check (role = 'admin'),
  created_at timestamptz not null default now(),
  primary key (workspace_id, email)
);

create table public.workspace_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  workspace_name text not null check (btrim(workspace_name) <> ''),
  status public.workspace_request_status not null default 'pending',
  created_at timestamptz not null default now()
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  external_id text not null,
  name text not null,
  group_name text,
  qr_token text not null unique,
  created_at timestamptz not null default now(),
  unique (workspace_id, external_id),
  unique (id, workspace_id)
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  participant_id uuid not null,
  date date not null,
  checked_in_at timestamptz not null default now(),
  status public.attendance_status not null default 'hadir',
  method public.attendance_method not null,
  unique (participant_id, date),
  foreign key (participant_id, workspace_id)
    references public.participants (id, workspace_id) on delete cascade
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table public.participant_categories (
  participant_id uuid not null references public.participants (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  primary key (participant_id, category_id)
);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  body text not null check (btrim(body) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes
create index idx_workspace_members_user_id on public.workspace_members (user_id);
create index idx_workspace_invites_email on public.workspace_invites (email);
create index idx_workspace_requests_user_id on public.workspace_requests (user_id);
create index idx_workspace_requests_status on public.workspace_requests (status, created_at);
create unique index idx_workspace_requests_one_pending on public.workspace_requests (user_id) where status = 'pending';
create index idx_participants_workspace_id on public.participants (workspace_id);
create index idx_attendance_workspace_date on public.attendance (workspace_id, date);
create index idx_categories_workspace_id on public.categories (workspace_id);
create index idx_participant_categories_category_id on public.participant_categories (category_id);
create index idx_announcements_workspace_created on public.announcements (workspace_id, created_at desc);

-- 3. Helper functions for RLS (SECURITY DEFINER avoids policy recursion)
create or replace function public.is_workspace_member(ws_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = ws_id
      and wm.user_id = auth.uid()
  );
$$;

create or replace function public.is_workspace_owner(ws_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspaces w
    where w.id = ws_id
      and w.owner_id = auth.uid()
  );
$$;

create or replace function public.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = auth.uid()
      and lower(btrim(coalesce(u.email, ''))) = 'iqbalauliawan@gmail.com'
  );
$$;

revoke execute on function public.is_workspace_member(uuid) from public, anon;
revoke execute on function public.is_workspace_owner(uuid) from public, anon;
revoke execute on function public.is_superadmin() from public, anon;
grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.is_workspace_owner(uuid) to authenticated;
grant execute on function public.is_superadmin() to authenticated;

-- 4. Claim pending invites on user registration (workspace creation requires superadmin approval)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
begin
  v_email := lower(btrim(coalesce(new.email, '')));

  if v_email <> '' then
    with claimed as (
      delete from public.workspace_invites wi
      where wi.email = v_email
      returning wi.workspace_id
    )
    insert into public.workspace_members (workspace_id, user_id, role)
    select c.workspace_id, new.id, 'admin'
    from claimed c
    on conflict (workspace_id, user_id) do nothing;
  end if;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4b. Team invite RPC helpers
create or replace function public.invite_workspace_member(ws_id uuid, invite_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_user_id uuid;
begin
  if not public.is_workspace_owner(ws_id) then
    raise exception 'Hanya owner workspace yang dapat mengundang anggota.'
      using errcode = '42501';
  end if;

  v_email := lower(btrim(coalesce(invite_email, '')));
  if v_email = '' or position('@' in v_email) <= 1 then
    raise exception 'Format email tidak valid.'
      using errcode = '22023';
  end if;

  select u.id
    into v_user_id
  from auth.users u
  where lower(u.email) = v_email
  limit 1;

  if v_user_id is not null then
    if exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = ws_id
        and wm.user_id = v_user_id
    ) then
      return 'already_member';
    end if;

    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_id, v_user_id, 'admin')
    on conflict (workspace_id, user_id) do nothing;

    delete from public.workspace_invites wi
    where wi.workspace_id = ws_id
      and wi.email = v_email;

    return 'added';
  end if;

  if exists (
    select 1
    from public.workspace_invites wi
    where wi.workspace_id = ws_id
      and wi.email = v_email
  ) then
    return 'already_invited';
  end if;

  insert into public.workspace_invites (workspace_id, email, role)
  values (ws_id, v_email, 'admin')
  on conflict (workspace_id, email) do nothing;

  return 'invited';
end;
$$;

create or replace function public.get_workspace_members(ws_id uuid)
returns table (
  user_id uuid,
  email text,
  role public.workspace_role
)
language sql
stable
security definer
set search_path = public
as $$
  select wm.user_id, coalesce(u.email, '') as email, wm.role
  from public.workspace_members wm
  left join auth.users u on u.id = wm.user_id
  where wm.workspace_id = ws_id
    and public.is_workspace_member(ws_id)
  order by (wm.role = 'owner') desc, email asc;
$$;

create or replace function public.claim_my_workspace_invites()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_count integer := 0;
begin
  if v_user_id is null then
    return 0;
  end if;

  select lower(btrim(u.email))
    into v_email
  from auth.users u
  where u.id = v_user_id;

  if v_email is null or v_email = '' then
    return 0;
  end if;

  with claimed as (
    delete from public.workspace_invites wi
    where wi.email = v_email
    returning wi.workspace_id
  ),
  inserted as (
    insert into public.workspace_members (workspace_id, user_id, role)
    select c.workspace_id, v_user_id, 'admin'
    from claimed c
    on conflict (workspace_id, user_id) do nothing
    returning 1
  )
  select count(*)::integer into v_count from inserted;

  return v_count;
end;
$$;

revoke execute on function public.invite_workspace_member(uuid, text) from public, anon;
revoke execute on function public.get_workspace_members(uuid) from public, anon;
revoke execute on function public.claim_my_workspace_invites() from public, anon;
grant execute on function public.invite_workspace_member(uuid, text) to authenticated;
grant execute on function public.get_workspace_members(uuid) to authenticated;
grant execute on function public.claim_my_workspace_invites() to authenticated;

-- 4c. Superadmin approval RPC helpers
create or replace function public.list_workspace_requests()
returns table (
  id uuid,
  user_id uuid,
  email text,
  workspace_name text,
  status public.workspace_request_status,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    wr.id,
    wr.user_id,
    coalesce(u.email, '') as email,
    wr.workspace_name,
    wr.status,
    wr.created_at
  from public.workspace_requests wr
  left join auth.users u on u.id = wr.user_id
  where public.is_superadmin()
  order by (wr.status = 'pending') desc, wr.created_at desc;
$$;

create or replace function public.approve_workspace_request(req_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.workspace_requests%rowtype;
  v_workspace_id uuid;
begin
  if not public.is_superadmin() then
    raise exception 'Hanya superadmin yang dapat menyetujui permintaan workspace.'
      using errcode = '42501';
  end if;

  select *
    into v_req
  from public.workspace_requests
  where id = req_id
  for update;

  if not found then
    raise exception 'Permintaan workspace tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Permintaan ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  insert into public.workspaces (owner_id, name)
  values (v_req.user_id, btrim(v_req.workspace_name))
  returning id into v_workspace_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_workspace_id, v_req.user_id, 'owner')
  on conflict (workspace_id, user_id) do update set role = 'owner';

  update public.workspace_requests
  set status = 'approved'
  where id = req_id;

  return v_workspace_id;
end;
$$;

create or replace function public.reject_workspace_request(req_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.workspace_requests%rowtype;
begin
  if not public.is_superadmin() then
    raise exception 'Hanya superadmin yang dapat menolak permintaan workspace.'
      using errcode = '42501';
  end if;

  select *
    into v_req
  from public.workspace_requests
  where id = req_id
  for update;

  if not found then
    raise exception 'Permintaan workspace tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Permintaan ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  update public.workspace_requests
  set status = 'rejected'
  where id = req_id;
end;
$$;

revoke execute on function public.list_workspace_requests() from public, anon;
revoke execute on function public.approve_workspace_request(uuid) from public, anon;
revoke execute on function public.reject_workspace_request(uuid) from public, anon;
grant execute on function public.list_workspace_requests() to authenticated;
grant execute on function public.approve_workspace_request(uuid) to authenticated;
grant execute on function public.reject_workspace_request(uuid) to authenticated;

-- 4d. Superadmin control RPC helpers
create or replace function public.admin_list_users()
returns table (
  user_id uuid,
  email text,
  created_at timestamptz,
  owned_workspaces_count bigint,
  admin_workspaces_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_superadmin() then
    raise exception 'Hanya superadmin yang dapat mengakses daftar pengguna.'
      using errcode = '42501';
  end if;

  return query
    select
      u.id::uuid as user_id,
      coalesce(u.email, '')::text as email,
      u.created_at::timestamptz as created_at,
      count(distinct w.id)::bigint as owned_workspaces_count,
      (count(distinct wm.workspace_id) filter (where wm.role = 'admin'))::bigint as admin_workspaces_count
    from auth.users u
    left join public.workspaces w on w.owner_id = u.id
    left join public.workspace_members wm on wm.user_id = u.id
    group by u.id, u.email, u.created_at
    order by u.created_at desc;
end;
$$;

create or replace function public.admin_list_workspaces()
returns table (
  workspace_id uuid,
  name text,
  owner_email text,
  member_count bigint,
  participant_count bigint,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_superadmin() then
    raise exception 'Hanya superadmin yang dapat mengakses daftar workspace.'
      using errcode = '42501';
  end if;

  return query
    select
      w.id::uuid as workspace_id,
      w.name::text as name,
      coalesce(ou.email, '')::text as owner_email,
      (select count(*)::bigint from public.workspace_members wm where wm.workspace_id = w.id) as member_count,
      (select count(*)::bigint from public.participants p where p.workspace_id = w.id) as participant_count,
      w.created_at::timestamptz as created_at
    from public.workspaces w
    left join auth.users ou on ou.id = w.owner_id
    order by w.created_at desc;
end;
$$;

create or replace function public.admin_get_workspace_members(ws_id uuid)
returns table (
  user_id uuid,
  email text,
  role public.workspace_role
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_superadmin() then
    raise exception 'Hanya superadmin yang dapat mengakses anggota workspace.'
      using errcode = '42501';
  end if;

  return query
    select
      wm.user_id::uuid as user_id,
      coalesce(u.email, '')::text as email,
      wm.role::public.workspace_role as role
    from public.workspace_members wm
    left join auth.users u on u.id = wm.user_id
    where wm.workspace_id = ws_id
    order by (wm.role = 'owner') desc, email asc;
end;
$$;

create or replace function public.admin_remove_workspace_admin(ws_id uuid, target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
begin
  if not public.is_superadmin() then
    raise exception 'Hanya superadmin yang dapat mengeluarkan admin workspace.'
      using errcode = '42501';
  end if;

  select w.owner_id
    into v_owner_id
  from public.workspaces w
  where w.id = ws_id;

  if not found then
    raise exception 'Workspace tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_owner_id = target_user_id then
    raise exception 'Owner workspace tidak dapat dikeluarkan.'
      using errcode = '42501';
  end if;

  delete from public.workspace_members wm
  where wm.workspace_id = ws_id
    and wm.user_id = target_user_id
    and wm.role = 'admin';

  if not found then
    raise exception 'Admin tidak ditemukan di workspace ini.'
      using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.admin_list_users() from public, anon;
revoke execute on function public.admin_list_workspaces() from public, anon;
revoke execute on function public.admin_get_workspace_members(uuid) from public, anon;
revoke execute on function public.admin_remove_workspace_admin(uuid, uuid) from public, anon;

grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_list_workspaces() to authenticated;
grant execute on function public.admin_get_workspace_members(uuid) to authenticated;
grant execute on function public.admin_remove_workspace_admin(uuid, uuid) to authenticated;

-- 4e. Participant portal RPC helpers (read-only, no anon table grants)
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

-- 5. Table privileges (explicit for projects with automatic API grants disabled)
grant select, insert, update, delete
  on public.workspaces, public.workspace_members, public.participants, public.attendance
  to authenticated;
grant select, insert, delete
  on public.workspace_invites
  to authenticated;
grant select, insert, update
  on public.workspace_requests
  to authenticated;
grant select, insert, update, delete
  on public.categories
  to authenticated;
grant select, insert, delete
  on public.participant_categories
  to authenticated;
grant select, insert, update, delete
  on public.announcements
  to authenticated;

-- 6. Enable Row Level Security on all tables
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.workspace_requests enable row level security;
alter table public.participants enable row level security;
alter table public.attendance enable row level security;
alter table public.categories enable row level security;
alter table public.participant_categories enable row level security;
alter table public.announcements enable row level security;

-- 7. RLS Policies: workspaces
create policy "workspaces_select_member"
  on public.workspaces for select
  to authenticated
  using (public.is_workspace_member(id) or owner_id = auth.uid());

create policy "workspaces_insert_superadmin"
  on public.workspaces for insert
  to authenticated
  with check (public.is_superadmin());

create policy "workspaces_update_owner"
  on public.workspaces for update
  to authenticated
  using (public.is_workspace_owner(id))
  with check (owner_id = auth.uid());

create policy "workspaces_delete_owner"
  on public.workspaces for delete
  to authenticated
  using (public.is_workspace_owner(id));

-- 7. RLS Policies: workspace_members
create policy "workspace_members_select_member"
  on public.workspace_members for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "workspace_members_insert_owner"
  on public.workspace_members for insert
  to authenticated
  with check (public.is_workspace_owner(workspace_id));

create policy "workspace_members_update_owner"
  on public.workspace_members for update
  to authenticated
  using (public.is_workspace_owner(workspace_id) and role <> 'owner')
  with check (public.is_workspace_owner(workspace_id) and role <> 'owner');

create policy "workspace_members_delete_owner"
  on public.workspace_members for delete
  to authenticated
  using (public.is_workspace_owner(workspace_id) and role <> 'owner');

-- 7b. RLS Policies: workspace_invites (owner only)
create policy "workspace_invites_select_owner"
  on public.workspace_invites for select
  to authenticated
  using (public.is_workspace_owner(workspace_id));

create policy "workspace_invites_insert_owner"
  on public.workspace_invites for insert
  to authenticated
  with check (public.is_workspace_owner(workspace_id) and role = 'admin');

create policy "workspace_invites_delete_owner"
  on public.workspace_invites for delete
  to authenticated
  using (public.is_workspace_owner(workspace_id));

-- 7c. RLS Policies: workspace_requests (own or superadmin)
create policy "workspace_requests_select_own_or_superadmin"
  on public.workspace_requests for select
  to authenticated
  using (user_id = auth.uid() or public.is_superadmin());

create policy "workspace_requests_insert_own"
  on public.workspace_requests for insert
  to authenticated
  with check (user_id = auth.uid() and status = 'pending');

create policy "workspace_requests_update_superadmin"
  on public.workspace_requests for update
  to authenticated
  using (public.is_superadmin())
  with check (public.is_superadmin());

-- 8. RLS Policies: participants
create policy "participants_select_member"
  on public.participants for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "participants_insert_member"
  on public.participants for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "participants_update_member"
  on public.participants for update
  to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

create policy "participants_delete_member"
  on public.participants for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));

-- 9. RLS Policies: attendance
create policy "attendance_select_member"
  on public.attendance for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "attendance_insert_member"
  on public.attendance for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "attendance_update_member"
  on public.attendance for update
  to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

create policy "attendance_delete_member"
  on public.attendance for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));

-- 10. RLS Policies: categories (workspace members only)
create policy "categories_select_member"
  on public.categories for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "categories_insert_member"
  on public.categories for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "categories_update_member"
  on public.categories for update
  to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

create policy "categories_delete_member"
  on public.categories for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));

-- 11. Helper & RLS Policies: participant_categories (workspace members only, same workspace enforced)
create or replace function public.can_link_participant_category(p_id uuid, c_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.participants p
    join public.categories c on c.id = c_id
    where p.id = p_id
      and p.workspace_id = c.workspace_id
      and public.is_workspace_member(p.workspace_id)
  );
$$;

revoke execute on function public.can_link_participant_category(uuid, uuid) from public, anon;
grant execute on function public.can_link_participant_category(uuid, uuid) to authenticated;

create policy "participant_categories_select_member"
  on public.participant_categories for select
  to authenticated
  using (
    public.can_link_participant_category(
      participant_categories.participant_id,
      participant_categories.category_id
    )
  );

create policy "participant_categories_insert_member"
  on public.participant_categories for insert
  to authenticated
  with check (
    public.can_link_participant_category(
      participant_categories.participant_id,
      participant_categories.category_id
    )
  );

create policy "participant_categories_delete_member"
  on public.participant_categories for delete
  to authenticated
  using (
    public.can_link_participant_category(
      participant_categories.participant_id,
      participant_categories.category_id
    )
  );

-- 12. RLS Policies: announcements (workspace members only)
create policy "announcements_select_member"
  on public.announcements for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "announcements_insert_member"
  on public.announcements for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "announcements_update_member"
  on public.announcements for update
  to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

create policy "announcements_delete_member"
  on public.announcements for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));
