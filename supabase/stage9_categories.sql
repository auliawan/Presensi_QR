-- Tahap 9: Kategori peserta bebas (PRD Bagian 3.1 dan 5)
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Aman dijalankan pada database yang sudah memiliki tabel Tahap 1-8.

-- 1. Tables
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table if not exists public.participant_categories (
  participant_id uuid not null references public.participants (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  primary key (participant_id, category_id)
);

create index if not exists idx_categories_workspace_id
  on public.categories (workspace_id);

create index if not exists idx_participant_categories_category_id
  on public.participant_categories (category_id);

-- 2. Explicit grants (for projects with automatic API grants disabled)
grant select, insert, update, delete
  on public.categories
  to authenticated;

grant select, insert, delete
  on public.participant_categories
  to authenticated;

-- 3. Enable RLS
alter table public.categories enable row level security;
alter table public.participant_categories enable row level security;

-- 4. RLS Policies: categories (workspace members only)
drop policy if exists "categories_select_member" on public.categories;
create policy "categories_select_member"
  on public.categories for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "categories_insert_member" on public.categories;
create policy "categories_insert_member"
  on public.categories for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "categories_update_member" on public.categories;
create policy "categories_update_member"
  on public.categories for update
  to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "categories_delete_member" on public.categories;
create policy "categories_delete_member"
  on public.categories for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));

-- 5. Helper & RLS Policies: participant_categories (workspace members only, same workspace enforced)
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

drop policy if exists "participant_categories_select_member" on public.participant_categories;
create policy "participant_categories_select_member"
  on public.participant_categories for select
  to authenticated
  using (
    public.can_link_participant_category(
      participant_categories.participant_id,
      participant_categories.category_id
    )
  );

drop policy if exists "participant_categories_insert_member" on public.participant_categories;
create policy "participant_categories_insert_member"
  on public.participant_categories for insert
  to authenticated
  with check (
    public.can_link_participant_category(
      participant_categories.participant_id,
      participant_categories.category_id
    )
  );

drop policy if exists "participant_categories_delete_member" on public.participant_categories;
create policy "participant_categories_delete_member"
  on public.participant_categories for delete
  to authenticated
  using (
    public.can_link_participant_category(
      participant_categories.participant_id,
      participant_categories.category_id
    )
  );
