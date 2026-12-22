-- Vencimientos (solo nombre y fecha: ni números de documento ni archivos) y registro del coche.
create table public.documents (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('dni', 'itv', 'policy', 'contract', 'service', 'other')),
  name text not null check (char_length(name) between 1 and 100),
  expires_on date not null,
  -- Días de antelación del aviso. Sin valor, no se avisa.
  notice_days smallint check (notice_days between 0 and 365),
  created_at timestamptz not null default now()
);
create index documents_owner on public.documents (owner_id, expires_on);

create table public.vehicle_entries (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('fuel', 'maintenance', 'odometer')),
  happened_on date not null,
  odometer integer check (odometer between 0 and 5000000),
  liters numeric(7, 2) check (liters > 0),
  amount numeric(12, 2) check (amount > 0),
  description text check (char_length(description) between 1 and 200),
  -- Un gasto es de una sola anotación: así el coste del coche no lo cuenta dos veces.
  expense_id bigint unique references public.expenses(id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind <> 'odometer' or (odometer is not null and amount is null)),
  check (liters is null or kind = 'fuel')
);
create index vehicle_entries_owner on public.vehicle_entries (owner_id, happened_on);

alter table public.documents enable row level security;
alter table public.vehicle_entries enable row level security;
revoke all on public.documents, public.vehicle_entries from anon, authenticated;
