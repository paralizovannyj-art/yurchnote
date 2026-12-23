-- Корзина хранит удалённое 30 дней, потом стирает навсегда.

-- deleted_at присылает браузер, и его часы могут врать, поэтому срок считаем по времени сервера
alter table public.tasks add column trashed_at timestamptz;
alter table public.notes add column trashed_at timestamptz;
alter table public.note_folders add column trashed_at timestamptz;

create function public.set_trashed_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is null then
    new.trashed_at := null;
  elsif tg_op = 'INSERT' then
    new.trashed_at := now();
  elsif old.deleted_at is null then
    new.trashed_at := now();
  else
    new.trashed_at := old.trashed_at;
  end if;
  return new;
end $$;
revoke all on function public.set_trashed_at() from public, anon, authenticated;

-- У того, что уже лежит в корзине, 30 дней начинаются сейчас.
-- Время правки при этом не должно измениться: по нему сайт сверяет тексты.
alter table public.tasks disable trigger user;
alter table public.notes disable trigger user;
update public.tasks set trashed_at = now() where deleted_at is not null;
update public.notes set trashed_at = now() where deleted_at is not null;
update public.note_folders set trashed_at = now() where deleted_at is not null;
alter table public.tasks enable trigger user;
alter table public.notes enable trigger user;

create trigger tasks_set_trashed_at before insert or update on public.tasks
  for each row execute function public.set_trashed_at();
create trigger notes_set_trashed_at before insert or update on public.notes
  for each row execute function public.set_trashed_at();
create trigger note_folders_set_trashed_at before insert or update on public.note_folders
  for each row execute function public.set_trashed_at();

create function public.purge_old_trash() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.tasks where trashed_at < now() - interval '30 days';
  delete from public.notes where trashed_at < now() - interval '30 days';
  delete from public.note_folders where trashed_at < now() - interval '30 days';
end $$;
-- Запускает только расписание
revoke all on function public.purge_old_trash() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('purge-old-trash', '30 3 * * *', 'select public.purge_old_trash()');
  end if;
end $$;
