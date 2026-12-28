-- Tahap 7: Persetujuan pembuatan workspace oleh superadmin (PRD Bagian 2, 3.4, 5)
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Aman dijalankan pada database yang sudah memiliki tabel Tahap 1-6.
-- Pengguna dan workspace lama tidak diubah.

-- 1. Enum & table workspace_requests
do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'workspace_request_status'
  ) then
    create type public.workspace_request_status as enum ('pending', 'approved', 'rejected');
  end if;
end;
$$;

create table if not exists public.workspace_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  workspace_name text not null check (btrim(workspace_name) <> ''),
  status public.workspace_request_status not null default 'pending',
  created_at timestamptz not null default now()
);

create index if not exists idx_workspace_requests_user_id
  on public.workspace_requests (user_id);

create index if not exists idx_workspace_requests_status
  on public.workspace_requests (status, created_at);

create unique index if not exists idx_workspace_requests_one_pending
  on public.workspace_requests (user_id)
  where status = 'pending';

-- 2. Superadmin helper (checked against auth.users.email in DB, never client metadata)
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

revoke execute on function public.is_superadmin() from public, anon;
grant execute on function public.is_superadmin() to authenticated;

-- 3. Explicit grants (for projects with automatic API grants disabled)
grant select, insert, update
  on public.workspace_requests
  to authenticated;

-- 4. RLS on workspace_requests
alter table public.workspace_requests enable row level security;

drop policy if exists "workspace_requests_select_own_or_superadmin" on public.workspace_requests;
create policy "workspace_requests_select_own_or_superadmin"
  on public.workspace_requests for select
  to authenticated
  using (user_id = auth.uid() or public.is_superadmin());

drop policy if exists "workspace_requests_insert_own" on public.workspace_requests;
create policy "workspace_requests_insert_own"
  on public.workspace_requests for insert
  to authenticated
  with check (user_id = auth.uid() and status = 'pending');

drop policy if exists "workspace_requests_update_superadmin" on public.workspace_requests;
create policy "workspace_requests_update_superadmin"
  on public.workspace_requests for update
  to authenticated
  using (public.is_superadmin())
  with check (public.is_superadmin());

-- 5. Close direct workspace creation bypass: only superadmin (or atomic approval RPC) can create workspaces
drop policy if exists "workspaces_insert_owner" on public.workspaces;
drop policy if exists "workspaces_insert_superadmin" on public.workspaces;
create policy "workspaces_insert_superadmin"
  on public.workspaces for insert
  to authenticated
  with check (public.is_superadmin());

-- 6. RPCs for superadmin approval workflow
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

-- 7. Update signup trigger: remove auto-create workspace, keep pending invite claiming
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
