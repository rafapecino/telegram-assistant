-- Nuevo disparador de automatizaciones: avisar si el saldo previsto baja de una cantidad. Solo cambia la lista de
-- disparadores que admite `rules.config`; no hay tablas ni columnas nuevas.
alter table public.rules drop constraint rules_config_check;
alter table public.rules add constraint rules_config_check check (
  coalesce(config->>'trigger', '') in ('spending', 'rain', 'income', 'habit_missed', 'transit', 'price', 'balance_low')
);
