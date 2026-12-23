import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, expect, test } from 'vitest'

// То, что в настоящей базе создаёт сам Supabase
const PLATFORM = `
  create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text);
  create publication supabase_realtime;
  create schema realtime; grant usage on schema realtime to anon, authenticated;
  create table realtime.messages (id uuid default gen_random_uuid(), topic text, extension text);
  alter table realtime.messages enable row level security;
  grant select, insert on realtime.messages to anon, authenticated;
  create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
`
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [ANN, BOB, COL1, COL2, MS1, MS2, FOLDER, FOLDER2] = [1, 2, 3, 4, 5, 6, 7, 8].map(id)
const AT = '2026-12-23T10:00:00.123Z'

let db: PGlite
const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows

beforeAll(async () => {
  db = new PGlite()
  await db.exec(PLATFORM)
  // gen_random_uuid встроена в Postgres, расширение в тестовой базе не нужно
  await db.exec(readFileSync('supabase/schema.sql', 'utf8').replace(/create extension[^;]+;/, ''))
  for (const f of readdirSync('supabase/migrations').sort()) {
    await db.exec(readFileSync('supabase/migrations/' + f, 'utf8'))
  }
  await db.exec(`
    insert into auth.users values ('${ANN}', 'ann@x', '{}'), ('${BOB}', 'bob@x', '{}');
    insert into columns (id, title) values ('${COL1}', 'a'), ('${COL2}', 'b');
    insert into milestones (id, title) values ('${MS1}', 'a'), ('${MS2}', 'b');
    insert into note_folders (id, name) values ('${FOLDER}', 'f'), ('${FOLDER2}', 'g');
    set test.uid = '${ANN}'; set role authenticated;
  `)
}, 60_000)

test('колонка удаляется вместе с переносом задач, в том числе из корзины', async () => {
  await db.exec(`insert into tasks (id, title, column_id, deleted_at) values
    ('${id(20)}', 't', '${COL1}', null), ('${id(21)}', 'x', '${COL1}', now())`)
  await db.exec(`select delete_column('${COL1}', '${COL2}')`)
  expect(await rows(`select distinct column_id from tasks`)).toEqual([{ column_id: COL2 }])
  await expect(db.exec(`select delete_column('${COL2}', '${id(99)}')`)).rejects.toThrow('Некуда')
  expect(await rows(`select 1 from columns where id = '${COL2}'`)).toHaveLength(1)
})

test('этап удаляется с переносом задач', async () => {
  await db.exec(`update tasks set milestone_id = '${MS1}'; select delete_milestone('${MS1}', '${MS2}')`)
  expect(await rows(`select distinct milestone_id from tasks`)).toEqual([{ milestone_id: MS2 }])
})

test('папка возвращается со своими заметками', async () => {
  await db.exec(`insert into notes (id, title, folder_id) values ('${id(30)}', 'n', '${FOLDER}'), ('${id(31)}', 'old', '${FOLDER}');
    update notes set deleted_at = '2026-01-01' where id = '${id(31)}'`)
  await db.exec(`select delete_folder('${FOLDER}', null, true, '${AT}')`)
  expect(await rows(`select 1 from notes where deleted_at is null`)).toHaveLength(0)
  expect(await rows(`select deleted_by from note_folders where id = '${FOLDER}'`)).toEqual([{ deleted_by: ANN }])
  await db.exec(`select restore_folder('${FOLDER}')`)
  expect(await rows(`select id from notes where deleted_at is null`)).toEqual([{ id: id(30) }])

  await db.exec(`select delete_folder('${FOLDER}', '${FOLDER2}', false, '${AT}')`)
  expect(await rows(`select folder_id from notes where id = '${id(30)}'`)).toEqual([{ folder_id: FOLDER2 }])
  await db.exec(`select restore_folder('${FOLDER}')`)
  expect(await rows(`select folder_id from notes where id = '${id(30)}'`)).toEqual([{ folder_id: FOLDER }])
})

test('папка не забирает заметки, которые уже переложили', async () => {
  const where = async () => (await rows(`select folder_id from notes where id in ('${id(40)}', '${id(41)}') order by id`)).map((r) => r.folder_id)
  await db.exec(`insert into note_folders (id, name) values ('${id(50)}', 'a'), ('${id(51)}', 'b'), ('${id(52)}', 'c');
    insert into notes (id, title, folder_id) values ('${id(40)}', 'stay', '${id(50)}'), ('${id(41)}', 'moved', '${id(50)}')`)
  for (const target of [`'${id(51)}'`, 'null']) {
    await db.exec(`update notes set folder_id = '${id(50)}' where id in ('${id(40)}', '${id(41)}');
      select delete_folder('${id(50)}', ${target}, false, '${AT}');
      update notes set folder_id = '${id(52)}' where id = '${id(41)}';
      select restore_folder('${id(50)}')`)
    expect(await where()).toEqual([id(50), id(52)])
  }
  // Папку, куда вынесли заметки, стёрли навсегда: они остались без папки и возвращаются
  await db.exec(`select delete_folder('${id(50)}', '${id(51)}', false, '${AT}');
    delete from note_folders where id = '${id(51)}'; select restore_folder('${id(50)}')`)
  expect(await where()).toEqual([id(50), id(52)])
  await db.exec(`delete from notes where id in ('${id(40)}', '${id(41)}'); delete from note_folders where id in ('${id(50)}', '${id(52)}')`)
})

test('очистка корзины не трогает живые записи', async () => {
  await db.exec(`select delete_folder('${FOLDER2}', null, false, '${AT}'); select purge_trash()`)
  expect(await rows(`select id from notes`)).toEqual([{ id: id(30) }])
  expect(await rows(`select id from tasks`)).toEqual([{ id: id(20) }])
  expect(await rows(`select 1 from note_folders where id = '${FOLDER2}'`)).toHaveLength(0)
})

test('история хранит прежний текст и не засоряется частыми правками', async () => {
  const edit = (text: string, by = ANN) => db.exec(`update notes set content = '${text}', updated_by = '${by}' where id = '${id(30)}'`)
  const saved = async () => (await rows(`select content from note_versions order by saved_at, content`)).map((r) => r.content)
  await edit('первый вариант')
  expect(await saved()).toEqual([])
  await edit('первый вариант плюс')
  await edit('первый вариант плюс ещё')
  expect(await saved()).toEqual(['первый вариант'])
  await edit('первый вариант плюс ещё от Боба', BOB)
  expect(await saved()).toHaveLength(2)
  await edit('', BOB)
  expect(await saved()).toContain('первый вариант плюс ещё от Боба')
  await db.exec(`reset role; insert into note_versions (note_id, title, content, created_at, saved_at)
    select '${id(30)}', '', 'v', now(), now() - interval '1 day' from generate_series(1, 80);
    update notes set content = 'a long text', updated_by = '${ANN}' where id = '${id(30)}';
    update notes set content = 'b', updated_by = '${BOB}' where id = '${id(30)}'; set role authenticated`)
  expect(await saved()).toHaveLength(50)
  expect(await saved()).toContain('a long text')
})

test('без входа нет доступа, чужую историю нельзя стереть', async () => {
  await expect(db.exec(`delete from note_versions`)).rejects.toThrow('permission denied')
  await db.exec('set role anon')
  await expect(db.exec(`select * from note_versions`)).rejects.toThrow('permission denied')
  await expect(db.exec(`select purge_trash()`)).rejects.toThrow('permission denied')
  await db.exec('set role authenticated')
})

test('старое в корзине стирается через 30 дней по часам сервера', async () => {
  // Часы браузера отстают на год: запись всё равно хранится 30 дней
  await db.exec(`insert into tasks (id, title, column_id) values ('${id(80)}', 'old', '${COL2}'), ('${id(81)}', 'fresh', '${COL2}'), ('${id(82)}', 'live', '${COL2}')`)
  await db.exec(`update tasks set deleted_at = now() - interval '1 year' where id in ('${id(80)}', '${id(81)}')`)
  await expect(db.exec('select purge_old_trash()')).rejects.toThrow('permission denied')
  await db.exec(`reset role; alter table tasks disable trigger user;
    update tasks set trashed_at = now() - interval '31 days' where id = '${id(80)}';
    alter table tasks enable trigger user; select purge_old_trash();`)
  expect(await rows(`select title from tasks where id in ('${id(80)}', '${id(81)}', '${id(82)}') order by title`)).toEqual([{ title: 'fresh' }, { title: 'live' }])
  await db.exec(`set role authenticated; update tasks set deleted_at = null where id = '${id(81)}'`)
  expect(await rows(`select trashed_at from tasks where id = '${id(81)}'`)).toEqual([{ trashed_at: null }])
})

test('комментарий к заметке: пишут и удаляют только свои, решить может любой', async () => {
  const [NOTE, ROOT, REPLY] = [id(90), id(91), id(92)]
  const as = (who: string) => db.exec(`set test.uid = '${who}'`)
  await db.exec(`insert into notes (id, title) values ('${NOTE}', 'n');
    insert into note_comments (id, note_id, author_id, body, quote) values ('${ROOT}', '${NOTE}', '${ANN}', 'вопрос', 'цитата')`)
  await expect(db.exec(`insert into note_comments (note_id, author_id, body) values ('${NOTE}', '${BOB}', 'от чужого имени')`)).rejects.toThrow('row-level security')
  await as(BOB)
  await db.exec(`insert into note_comments (id, note_id, parent_id, author_id, body) values ('${REPLY}', '${NOTE}', '${ROOT}', '${BOB}', 'ответ');
    update note_comments set resolved_at = now(), resolved_by = '${BOB}' where id = '${ROOT}';
    delete from note_comments where id = '${ROOT}'`)
  expect(await rows(`select resolved_by from note_comments where id = '${ROOT}'`)).toEqual([{ resolved_by: BOB }])

  await db.exec(`insert into notifications (user_id, actor_id, note_comment_id, type) values ('${ANN}', '${BOB}', '${ROOT}', 'comment')`)
  await expect(db.exec(`insert into notifications (user_id, actor_id, type) values ('${ANN}', '${BOB}', 'comment')`)).rejects.toThrow('notifications_target_check')
  await as(ANN)
  // Вместе с заметкой уходят обсуждение, чужой ответ и уведомление
  await db.exec(`delete from notes where id = '${NOTE}'`)
  expect(await rows('select 1 from note_comments')).toHaveLength(0)
  expect(await rows('select 1 from notifications where note_comment_id is not null')).toHaveLength(0)
  await db.exec('set role anon')
  await expect(db.exec('select * from note_comments')).rejects.toThrow('permission denied')
  await db.exec('set role authenticated')
})

test('присутствие видят и передают только участники и только в своём канале', async () => {
  const join = async (topic: string, extension = 'presence') => {
    await db.exec(`set realtime.topic = '${topic}'`)
    await db.exec(`insert into realtime.messages (topic, extension) values ('${topic}', '${extension}')`)
  }
  await join('notes-presence')
  expect(await rows('select 1 from realtime.messages')).toHaveLength(1)
  await expect(join('other')).rejects.toThrow('row-level security')
  expect(await rows('select 1 from realtime.messages')).toHaveLength(0)
  await expect(join('notes-presence', 'broadcast')).rejects.toThrow('row-level security')
  await db.exec('set role anon')
  await expect(join('notes-presence')).rejects.toThrow('row-level security')
  expect(await rows('select 1 from realtime.messages')).toHaveLength(0)
  await db.exec('set role authenticated')
})
