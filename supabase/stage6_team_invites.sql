-- Tahap 6: Undangan anggota tim (PRD Bagian 3.4)
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Aman dijalankan pada database yang sudah memiliki tabel Tahap 1-5.

-- 1. Table workspace_invites
create table if not exists public.workspace_invites (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  role public.workspace_role not null default 'admin' check (role = 'admin'),
  created_at timestamptz not null default now(),
  primary key (workspace_id, email)
);

create index if not exists idx_workspace_invites_email
  on public.workspace_invites (email);

-- 2. Explicit grants (for projects with automatic API grants disabled)
grant select, insert, delete
  on public.workspace_invites
  to authenticated;

-- 3. Enable RLS + owner-only policies on workspace_invites
alter table public.workspace_invites enable row level security;

drop policy if exists "workspace_invites_select_owner" on public.workspace_invites;
create policy "workspace_invites_select_owner"
  on public.workspace_invites for select
  to authenticated
  using (public.is_workspace_owner(workspace_id));

drop policy if exists "workspace_invites_insert_owner" on public.workspace_invites;
create policy "workspace_invites_insert_owner"
  on public.workspace_invites for insert
  to authenticated
  with check (public.is_workspace_owner(workspace_id) and role = 'admin');

drop policy if exists "workspace_invites_delete_owner" on public.workspace_invites;
create policy "workspace_invites_delete_owner"
  on public.workspace_invites for delete
  to authenticated
  using (public.is_workspace_owner(workspace_id));

-- 4. RPC: invite member by email (adds immediately if account exists, else saves pending invite)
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

-- 5. RPC: list members with email for workspace members only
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

-- 6. RPC: claim pending invites matching the logged-in user's email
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

-- 7. Extend signup trigger to also convert pending invites into admin memberships
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_workspace_id uuid;
  v_name text;
  v_email text;
begin
  v_email := lower(btrim(coalesce(new.email, '')));
  v_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'Workspace Saya'
  );

  insert into public.workspaces (owner_id, name)
  values (new.id, v_name)
  returning id into v_workspace_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_workspace_id, new.id, 'owner');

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
