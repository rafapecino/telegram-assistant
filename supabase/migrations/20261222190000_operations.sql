-- Captura rápida: cada cosa pedida en un mensaje es una operación con su identificador, para deshacerla, corregirla o
-- reintentarla sin tocar las demás.
create table public.operations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  -- Las operaciones del mismo mensaje comparten batch_id y se enseñan juntas.
  batch_id uuid not null,
  position smallint not null check (position between 0 and 19),
  -- Lo que se entendió, sin ejecutar. Se vuelve a validar cada vez que se usa.
  payload jsonb not null,
  summary text not null check (char_length(summary) between 1 and 1500),
  status text not null check (status in ('running', 'done', 'needs_input', 'failed', 'undone', 'unsupported')),
  -- Desde cuándo se espera que el siguiente mensaje complete o corrija la operación.
  asked_at timestamptz,
  -- Lo que había antes, para poder deshacer lo que sustituye un dato (el peso de un día).
  previous jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (batch_id, position)
);
create index operations_owner_asked_idx on public.operations (owner_id, asked_at) where asked_at is not null;
alter table public.operations enable row level security;
revoke all on public.operations from anon, authenticated;

-- Rastro de qué operación creó cada fila. Gastos, ingresos y recordatorios ya tienen una clave única que sirve.
alter table public.tasks add column operation_id uuid;
alter table public.debts add column operation_id uuid;
alter table public.notes add column operation_id uuid;
alter table public.shopping_items add column operation_id uuid;
create unique index tasks_operation_idx on public.tasks (operation_id);
create unique index debts_operation_idx on public.debts (operation_id);
create unique index notes_operation_idx on public.notes (operation_id);
-- Una operación puede apuntar varias cosas a la compra.
create index shopping_items_operation_idx on public.shopping_items (operation_id);
