-- Кто сейчас в заметке: закрытый канал присутствия, доступный только участникам.
-- В таблицах ничего не хранится. Без этих правил сайт работает, но аватарки не показывает.

create policy "team_notes_presence_read" on realtime.messages
  for select to authenticated
  using (extension = 'presence' and (select realtime.topic()) = 'notes-presence');

create policy "team_notes_presence_track" on realtime.messages
  for insert to authenticated
  with check (extension = 'presence' and (select realtime.topic()) = 'notes-presence');
