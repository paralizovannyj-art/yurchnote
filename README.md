# YurchNote — командный трекер задач для разработки игры

Минималистичный русскоязычный сайт: канбан-доска, список с фильтрами, дорожная карта, заметки, подзадачи и комментарии. Тёмная и светлая темы.

## Быстрый просмотр (демо-режим)

```
npm.cmd install
npm.cmd run dev
```

Без настройки Supabase сайт работает в демо-режиме: данные хранятся только в вашем браузере.

## Настройка для команды (Supabase, бесплатно)

1. Создайте бесплатный проект на [supabase.com](https://supabase.com).
2. **SQL Editor** → вставьте содержимое `supabase/schema.sql` → Run.
3. **Authentication → Providers → Email**: выключите «Allow new users to sign up», чтобы посторонние не могли зарегистрироваться.
4. **Authentication → Users → Add user** — создайте 3 аккаунта (почта и пароль, включите «Auto Confirm User»).
5. **Project Settings → API**: скопируйте Project URL и anon public key в файл `.env` (образец — `.env.example`).
6. `npm.cmd install`, затем `npm.cmd run dev` (на macOS/Linux — `npm`).

Изменения синхронизируются между участниками в реальном времени.

## Публикация (бесплатно)

Vercel или Netlify: импортируйте репозиторий, добавьте переменные окружения `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY`, команда сборки `npm run build`, папка вывода `dist`. Файлы `vercel.json` и `public/_redirects` для маршрутизации уже есть.

## Горячие клавиши

`N` — новая задача, `/` — поиск, `Esc` — закрыть окно.
