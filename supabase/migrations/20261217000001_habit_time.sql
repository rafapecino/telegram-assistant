-- Hora opcional de cada hábito: con hora, la pregunta llega a esa hora en vez de a las 21:00, y si se pide, un aviso
-- 30 minutos antes. Sin hora no tiene sentido el aviso previo.
alter table public.habits add column if not exists ask_time time;
alter table public.habits add column if not exists advance_reminder boolean not null default false;
alter table public.habits add constraint habits_advance_needs_time check (not advance_reminder or ask_time is not null);
