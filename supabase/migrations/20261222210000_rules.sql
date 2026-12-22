-- Automatizaciones dictadas en lenguaje natural. `config` solo admite los disparadores que el código sabe evaluar: no hay
-- código libre ni una regla puede activar otra.
create table public.rules (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  config jsonb not null check (
    coalesce(config->>'trigger', '') in ('spending', 'rain', 'income', 'habit_missed', 'transit', 'price')
  ),
  action text not null check (action in ('notify', 'task', 'summary')),
  message text check (char_length(message) between 1 and 200),
  status text not null default 'active' check (status in ('active', 'paused')),
  -- Al cambiar las condiciones empieza de nuevo: lo que avisó la versión anterior no cuenta.
  revision integer not null default 1,
  activated_at timestamptz not null default now(),
  -- La última comprobación que no avisó, y por qué.
  last_checked_at timestamptz,
  last_outcome text check (last_outcome in ('fired', 'waiting', 'no_data')),
  last_reason text check (char_length(last_reason) <= 500),
  operation_id uuid unique,
  created_at timestamptz not null default now()
);
create index rules_owner_idx on public.rules (owner_id, status);

-- Cada vez que una regla se cumple. La clave única impide avisar dos veces de lo mismo.
create table public.rule_runs (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  rule_id bigint not null references public.rules(id) on delete cascade,
  revision integer not null,
  occurrence text not null check (char_length(occurrence) between 1 and 100),
  title text not null check (char_length(title) between 1 and 1000),
  reason text not null check (char_length(reason) between 1 and 500),
  fired_at timestamptz not null default now(),
  valid_until timestamptz not null,
  unique (rule_id, revision, occurrence)
);
create index rule_runs_owner_idx on public.rule_runs (owner_id, valid_until);

alter table public.rules enable row level security;
alter table public.rule_runs enable row level security;
revoke all on public.rules, public.rule_runs from anon, authenticated;
