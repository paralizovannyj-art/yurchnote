-- ВНИМАНИЕ: удаляет столбцы. Выполнять только после выхода новой версии сайта,
-- когда у всех обновились вкладки: старая версия без этих столбцов не сможет создавать записи.

alter table public.tasks drop column due_date;
alter table public.milestones drop column start_date, drop column end_date;
alter table public.checkpoints drop column target_date;
-- Папку заметки задаёт folder_id
alter table public.notes drop column folder;
