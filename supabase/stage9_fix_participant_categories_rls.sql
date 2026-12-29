-- Perbaikan Tahap 9: RLS insert pada participant_categories
-- Jalankan script ini di Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Tidak melemahkan isolasi: link antar workspace berbeda tetap ditolak.

-- 1. Pastikan grant eksplisit untuk participant_categories sesuai (tanpa UPDATE karena hanya join table)
grant select, insert, delete
  on public.participant_categories
  to authenticated;

-- 2. Helper SECURITY DEFINER agar validasi join ke participants & categories tidak terpengaruh nested RLS
--    dan selalu memverifikasi: (a) keduanya di workspace yang sama, (b) auth.uid() anggota workspace itu.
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

-- 3. Drop & buat ulang semua policy participant_categories dengan referensi kolom eksplisit
alter table public.participant_categories enable row level security;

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
