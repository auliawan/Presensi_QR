-- Perbaikan Tahap 10: Explicit type cast pada RPC kontrol superadmin
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Memperbaiki error: "structure of query does not match function result type"
-- (auth.users.email bertipe varchar(255), sedangkan PL/pgSQL RETURN QUERY menuntut text persis).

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

revoke execute on function public.admin_list_users() from public, anon;
revoke execute on function public.admin_list_workspaces() from public, anon;
revoke execute on function public.admin_get_workspace_members(uuid) from public, anon;

grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_list_workspaces() to authenticated;
grant execute on function public.admin_get_workspace_members(uuid) to authenticated;
