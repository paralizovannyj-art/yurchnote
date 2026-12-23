-- Исходная схема. В новой базе выполните этот файл целиком в Supabase → SQL Editor,
-- затем по порядку все файлы из папки migrations. Дальнейшие изменения схемы — только новыми миграциями.

create extension if not exists "pgcrypto";

-- Профили пользователей
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#8b5cf6',
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Колонки доски
create table public.columns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  position double precision not null default 0,
  is_done boolean not null default false
);

create table public.labels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null default '#8b5cf6'
);

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  start_date date,
  end_date date,
  color text not null default '#8b5cf6',
  position double precision not null default 0,
  status text not null default 'upcoming' check (status in ('upcoming', 'active', 'done')),
  created_at timestamptz not null default now()
);

create table public.checkpoints (
  id uuid primary key default gen_random_uuid(),
  milestone_id uuid not null references public.milestones(id) on delete cascade,
  title text not null,
  target_date date,
  done boolean not null default false,
  position double precision not null default 0,
  created_at timestamptz not null default now()
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  column_id uuid not null references public.columns(id),
  milestone_id uuid references public.milestones(id) on delete set null,
  checkpoint_id uuid references public.checkpoints(id) on delete set null,
  assignee_id uuid references public.profiles(id) on delete set null,
  priority text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  label_ids uuid[] not null default '{}',
  related_ids uuid[] not null default '{}',
  due_date date,
  position double precision not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;

create trigger tasks_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();

create table public.subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  title text not null,
  done boolean not null default false,
  position double precision not null default 0
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);

create table public.note_folders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  icon text not null default '📁',
  color text not null default '#8b5cf6',
  position double precision not null default 0,
  created_at timestamptz not null default now()
);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Без названия',
  content text not null default '',
  icon text not null default '📄',
  folder text not null default 'Общее',
  folder_id uuid references public.note_folders(id) on delete set null,
  pinned boolean not null default false,
  position double precision not null default 0,
  cover_url text,
  cover_y smallint not null default 50,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Доступ только для авторизованных (команда)
grant usage on schema public to anon, authenticated, service_role, supabase_auth_admin;
revoke all on all tables in schema public from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles','columns','labels','milestones','checkpoints','tasks','subtasks','comments','note_folders','notes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "team_all" on public.%I for all to authenticated using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to supabase_auth_admin, postgres, service_role;
revoke all on function public.set_updated_at() from public, anon;
grant execute on function public.set_updated_at() to authenticated, service_role, postgres;

-- Индексы внешних ключей
create index if not exists checkpoints_milestone_id_idx on public.checkpoints (milestone_id);
create index if not exists tasks_column_id_idx on public.tasks (column_id);
create index if not exists tasks_milestone_id_idx on public.tasks (milestone_id);
create index if not exists tasks_checkpoint_id_idx on public.tasks (checkpoint_id);
create index if not exists tasks_assignee_id_idx on public.tasks (assignee_id);
create index if not exists tasks_created_by_idx on public.tasks (created_by);
create index if not exists subtasks_task_id_idx on public.subtasks (task_id);
create index if not exists comments_task_id_idx on public.comments (task_id);
create index if not exists comments_author_id_idx on public.comments (author_id);
create index if not exists notes_updated_by_idx on public.notes (updated_by);
create index if not exists notes_folder_id_idx on public.notes (folder_id);

-- Начальные колонки и метки
insert into public.columns (title, position, is_done) values
  ('Идеи', 1, false),
  ('К работе', 2, false),
  ('В процессе', 3, false),
  ('Проверка', 4, false),
  ('Готово', 5, true);

insert into public.labels (name, color) values
  ('Геймплей', '#8b5cf6'),
  ('Арт', '#ec4899'),
  ('Код', '#0a84ff'),
  ('Звук', '#ff9f0a'),
  ('Баг', '#ff453a');

insert into public.note_folders (name, icon, color, position) values
  ('Геймдизайн', '🎮', '#8b5cf6', 1),
  ('Арт и мир', '🎨', '#ec4899', 2),
  ('Техчасть', '⚙️', '#0a84ff', 3);

-- Хранилище изображений, видео и звука (Supabase Storage)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  true,
  52428800,
  array[
    'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif',
    'video/mp4', 'video/webm',
    'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave', 'audio/ogg', 'application/ogg'
  ]
)
on conflict (id) do nothing;

create policy "team_media_select" on storage.objects
  for select to authenticated using (bucket_id = 'media');
create policy "team_media_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'media');
create policy "team_media_update" on storage.objects
  for update to authenticated using (bucket_id = 'media') with check (bucket_id = 'media');
create policy "team_media_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'media');

-- Уведомления (колокольчик событий)
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  task_id uuid not null references public.tasks(id) on delete cascade,
  type text not null check (type in ('assigned', 'comment')),
  body text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.notifications enable row level security;

revoke all on public.notifications from public, anon;
grant select, insert, update, delete on public.notifications to authenticated, service_role;

create policy "notif_select_own" on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "notif_insert_team" on public.notifications
  for insert to authenticated
  with check (actor_id is null or actor_id = (select auth.uid()));

create policy "notif_update_own" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "notif_delete_own" on public.notifications
  for delete to authenticated
  using (user_id = (select auth.uid()));

create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx on public.notifications (user_id) where read = false;
create index if not exists notifications_task_id_idx on public.notifications (task_id);
create index if not exists notifications_actor_id_idx on public.notifications (actor_id);

alter table public.notifications replica identity full;
alter publication supabase_realtime add table public.notifications;
