-- Favoritos de /rapido: gastos, tareas y notas que se repiten y se apuntan con un botón de Telegram. Cada uno guarda la
-- operación ya validada (payload); al pulsarlo se propone y solo se guarda al confirmar, para no duplicar por un toque sin querer.
create table public.quick_favorites (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 40),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (owner_id, label)
);
alter table public.quick_favorites enable row level security;
revoke all on public.quick_favorites from anon, authenticated;
