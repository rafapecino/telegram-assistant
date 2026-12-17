-- Días de la semana (ISO: 1 lunes … 7 domingo) de un recordatorio «cada semana». Sin ellos, cada 7 días.
alter table public.reminders add column if not exists repeat_weekdays smallint[]
  check (repeat_weekdays is null or (repeat = 'weekly' and cardinality(repeat_weekdays) between 1 and 7
    and repeat_weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]));
