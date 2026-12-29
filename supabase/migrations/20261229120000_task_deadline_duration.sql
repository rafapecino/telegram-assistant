-- Una tarea puede tener un plazo (último día para hacerla) y una duración estimada. Ninguno es obligatorio.
-- Con la duración, el plan del día propone en qué hueco libre cabe; con el plazo, Inicio avisa antes de que venza.
alter table public.tasks add column due_on date;
alter table public.tasks add column duration_minutes integer;
alter table public.tasks add constraint tasks_duration_minutes_check check (duration_minutes is null or duration_minutes between 5 and 480);
alter table public.tasks add constraint tasks_due_on_check check (due_on is null or due_on >= scheduled_on);
