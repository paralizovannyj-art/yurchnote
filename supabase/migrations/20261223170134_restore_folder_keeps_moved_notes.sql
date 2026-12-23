-- Восстановление папки больше не забирает заметки, которые после удаления переложили в другую папку.
-- Только добавляет новое: старая версия сайта продолжает работать.

-- Куда вынесли заметки при удалении. Если ту папку стёрли, её заметки оказываются без папки — и здесь тоже null
alter table public.note_folders
  add column moved_to uuid references public.note_folders(id) on delete set null;

create index note_folders_moved_to_idx on public.note_folders (moved_to) where moved_to is not null;

create or replace function public.delete_folder(p_folder uuid, p_target uuid, p_with_notes boolean, p_at timestamptz) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  moved uuid[] := '{}';
begin
  if p_folder = p_target then
    raise exception 'Нельзя перенести заметки в удаляемую папку';
  end if;
  if p_with_notes then
    update public.notes set deleted_at = p_at, deleted_by = (select auth.uid())
    where folder_id = p_folder and deleted_at is null;
  else
    select coalesce(array_agg(id), '{}') into moved
    from public.notes where folder_id = p_folder and deleted_at is null;
    update public.notes set folder_id = p_target where id = any (moved);
  end if;
  update public.note_folders
  set deleted_at = p_at, deleted_by = (select auth.uid()), moved_note_ids = moved,
      moved_to = case when p_with_notes then null else p_target end
  where id = p_folder;
end $$;

create or replace function public.restore_folder(p_folder uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  f public.note_folders;
begin
  select * into f from public.note_folders where id = p_folder for update;
  if f.deleted_at is null then
    return;
  end if;
  update public.notes set deleted_at = null, deleted_by = null
  where folder_id = p_folder and deleted_at = f.deleted_at;
  -- Только те, что остались там, куда их вынесло удаление
  update public.notes set folder_id = p_folder
  where id = any (f.moved_note_ids) and folder_id is not distinct from f.moved_to;
  update public.note_folders set deleted_at = null, deleted_by = null, moved_note_ids = '{}', moved_to = null
  where id = p_folder;
end $$;
