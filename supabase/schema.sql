-- Tahap 1: Skema Database Presensi QR + Row Level Security (PRD Bagian 5)
-- Jalankan seluruh script ini di Supabase Dashboard -> SQL Editor -> New query -> Run.

-- 1. Enum types
create type public.workspace_role as enum ('owner', 'admin');
create type public.workspace_request_status as enum ('pending', 'approved', 'rejected');
create type public.attendance_status as enum ('hadir', 'izin', 'sakit', 'alpa');
create type public.attendance_method as enum ('qr', 'manual');

-- 2. Tables
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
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

-- Indexes
create index idx_workspace_members_user_id on public.workspace_members (user_id);
create index idx_workspace_invites_email on public.workspace_invites (email);
create index idx_workspace_requests_user_id on public.workspace_requests (user_id);
create index idx_workspace_requests_status on public.workspace_requests (status, created_at);
create unique index idx_workspace_requests_one_pending on public.workspace_requests (user_id) where status = 'pending';
create index idx_participants_workspace_id on public.participants (workspace_id);
create index idx_attendance_workspace_date on public.attendance (workspace_id, date);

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

-- 6. Enable Row Level Security on all tables
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.workspace_requests enable row level security;
alter table public.participants enable row level security;
alter table public.attendance enable row level security;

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
