-- Общая корзина, история заметок, упоминания и цельные операции удаления.
-- Только добавляет новое: старая версия сайта продолжает работать.

-- ===== Корзина =====
alter table public.tasks
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles(id) on delete set null;

alter table public.notes
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles(id) on delete set null;

alter table public.note_folders
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles(id) on delete set null,
  -- Заметки, которые вынесли из папки при удалении: вернутся вместе с ней
  add column moved_note_ids uuid[] not null default '{}';

create index tasks_deleted_by_idx on public.tasks (deleted_by) where deleted_by is not null;
create index notes_deleted_by_idx on public.notes (deleted_by) where deleted_by is not null;
create index note_folders_deleted_by_idx on public.note_folders (deleted_by) where deleted_by is not null;

-- ===== Упоминания =====
alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check check (type in ('assigned', 'comment', 'mention'));

-- ===== История версий =====
create table public.note_versions (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.notes(id) on delete cascade,
  title text not null,
  content text not null,
  -- Кто и когда последним правил этот вариант
  author_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null,
  saved_at timestamptz not null default now()
);

create index note_versions_note_saved_idx on public.note_versions (note_id, saved_at desc);
create index note_versions_author_id_idx on public.note_versions (author_id);

alter table public.note_versions enable row level security;
revoke all on public.note_versions from public, anon, authenticated;
grant select, insert on public.note_versions to authenticated;
grant select, insert, update, delete on public.note_versions to service_role;

create policy "team_versions_select" on public.note_versions
  for select to authenticated using (true);
create policy "team_versions_insert" on public.note_versions
  for insert to authenticated with check (true);

-- Сохраняет прежний текст не чаще раза в 10 минут, а при смене автора
-- или потере больше половины текста — сразу. На заметку хранится 50 версий.
create function public.save_note_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if btrim(old.content) = '' then
    return null;
  end if;
  if old.updated_by is not distinct from new.updated_by
     and length(new.content) * 2 >= length(old.content)
     and exists (
       select 1 from public.note_versions v
       where v.note_id = old.id and v.saved_at > now() - interval '10 minutes'
     ) then
    return null;
  end if;

  insert into public.note_versions (note_id, title, content, author_id, created_at)
  values (old.id, old.title, old.content, old.updated_by, old.updated_at);

  delete from public.note_versions v
  where v.note_id = old.id
    and v.id not in (
      select k.id from public.note_versions k
      where k.note_id = old.id
      order by k.saved_at desc, k.id
      limit 50
    );
  return null;
end $$;

create trigger notes_save_version after update of content on public.notes
  for each row when (old.content is distinct from new.content)
  execute function public.save_note_version();

revoke all on function public.save_note_version() from public, anon, authenticated;

-- ===== Цельные операции: выполняются полностью или не выполняются совсем =====
create function public.delete_column(p_column uuid, p_target uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if p_column = p_target or not exists (select 1 from public.columns where id = p_target) then
    raise exception 'Некуда перенести задачи';
  end if;
  update public.tasks set column_id = p_target where column_id = p_column;
  delete from public.columns where id = p_column;
end $$;

create function public.delete_milestone(p_milestone uuid, p_target uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if p_milestone = p_target or not exists (select 1 from public.milestones where id = p_target) then
    raise exception 'Некуда перенести задачи';
  end if;
  update public.tasks set milestone_id = p_target, checkpoint_id = null where milestone_id = p_milestone;
  delete from public.milestones where id = p_milestone;
end $$;

-- p_at приходит с клиента: по одинаковому времени папка узнаёт удалённые вместе с ней заметки
create function public.delete_folder(p_folder uuid, p_target uuid, p_with_notes boolean, p_at timestamptz) returns void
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
  set deleted_at = p_at, deleted_by = (select auth.uid()), moved_note_ids = moved
  where id = p_folder;
end $$;

create function public.restore_folder(p_folder uuid) returns void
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
  update public.notes set folder_id = p_folder where id = any (f.moved_note_ids);
  update public.note_folders set deleted_at = null, deleted_by = null, moved_note_ids = '{}'
  where id = p_folder;
end $$;

create function public.purge_folder(p_folder uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.notes n using public.note_folders f
  where f.id = p_folder and n.folder_id = f.id and n.deleted_at = f.deleted_at;
  delete from public.note_folders where id = p_folder and deleted_at is not null;
end $$;

create function public.purge_trash() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.tasks where deleted_at is not null;
  delete from public.notes where deleted_at is not null;
  delete from public.note_folders where deleted_at is not null;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'delete_column(uuid, uuid)', 'delete_milestone(uuid, uuid)',
    'delete_folder(uuid, uuid, boolean, timestamptz)', 'restore_folder(uuid)',
    'purge_folder(uuid)', 'purge_trash()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;
