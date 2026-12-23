-- Комментарии к тексту заметок и уведомления о них.
-- Только добавляет новое: старая версия сайта продолжает работать.

create table public.note_comments (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.notes(id) on delete cascade,
  -- Пусто у первого комментария; у ответов — его id
  parent_id uuid references public.note_comments(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null,
  -- Место в тексте: сама цитата и немного текста вокруг неё. У ответов пусто
  quote text not null default '',
  prefix text not null default '',
  suffix text not null default '',
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index note_comments_note_id_idx on public.note_comments (note_id);
create index note_comments_parent_id_idx on public.note_comments (parent_id) where parent_id is not null;
create index note_comments_author_id_idx on public.note_comments (author_id);
create index note_comments_resolved_by_idx on public.note_comments (resolved_by) where resolved_by is not null;

alter table public.note_comments enable row level security;
revoke all on public.note_comments from public, anon, authenticated;
grant select, insert, update, delete on public.note_comments to authenticated, service_role;

create policy "team_note_comments_select" on public.note_comments
  for select to authenticated using (true);
-- Писать можно только от своего имени
create policy "own_note_comments_insert" on public.note_comments
  for insert to authenticated with check (author_id = (select auth.uid()));
-- Отметить решённым и поправить место в тексте может любой участник
create policy "team_note_comments_update" on public.note_comments
  for update to authenticated using (true) with check (true);
create policy "own_note_comments_delete" on public.note_comments
  for delete to authenticated using (author_id = (select auth.uid()));

alter publication supabase_realtime add table public.note_comments;

-- Уведомление ведёт либо к задаче, либо к обсуждению в заметке
alter table public.notifications
  alter column task_id drop not null,
  add column note_comment_id uuid references public.note_comments(id) on delete cascade,
  add constraint notifications_target_check check (num_nonnulls(task_id, note_comment_id) = 1);

create index notifications_note_comment_id_idx on public.notifications (note_comment_id) where note_comment_id is not null;
