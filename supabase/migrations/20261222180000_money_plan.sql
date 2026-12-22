-- Dinero disponible, suscripciones confirmadas y objetivos. Todo con dueño y solo accesible desde las Edge Functions.

-- Cobros y pagos que se sabe que van a llegar. Cuando aparecen en el banco se emparejan al calcular, sin guardar nada.
create table public.planned_movements (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  description text not null check (char_length(description) between 1 and 200),
  amount numeric(12, 2) not null check (amount > 0 and amount <= 1000000),
  planned_on date not null,
  is_monthly boolean not null default false,
  created_at timestamptz not null default now()
);
create index planned_movements_owner_idx on public.planned_movements (owner_id, planned_on);

-- Dinero que sigue en la cuenta pero no se quiere gastar.
create table public.reserves (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  amount numeric(12, 2) not null check (amount > 0 and amount <= 1000000),
  created_at timestamptz not null default now()
);
create index reserves_owner_idx on public.reserves (owner_id);

-- «rejected» recuerda lo que no era una suscripción, para no volver a proponerlo.
create table public.subscriptions (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  merchant_key text not null check (char_length(merchant_key) between 1 and 200),
  name text not null check (char_length(name) between 1 and 200),
  amount numeric(12, 2) not null check (amount > 0),
  period text not null check (period in ('weekly', 'monthly', 'quarterly', 'yearly')),
  next_renewal_on date not null,
  -- Días de antelación del aviso; sin valor, no avisa.
  notice_days smallint check (notice_days between 0 and 60),
  status text not null default 'active' check (status in ('active', 'cancelled', 'rejected')),
  created_at timestamptz not null default now(),
  unique (owner_id, merchant_key)
);

-- Ahorro, peso y veces por semana de un hábito. Los límites de gasto siguen en budgets.
create table public.goals (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('savings', 'weight', 'habit')),
  name text not null check (char_length(name) between 1 and 100),
  target numeric(12, 2) not null check (target > 0),
  -- Ahorro: lo reunido hasta ahora. Peso: el del día que se creó.
  start_value numeric(12, 2) check (start_value >= 0),
  habit_id bigint references public.habits(id) on delete cascade,
  started_on date not null,
  due_on date,
  status text not null default 'active' check (status in ('active', 'done')),
  created_at timestamptz not null default now(),
  check ((kind = 'habit') = (habit_id is not null)),
  check (kind = 'habit' or start_value is not null),
  check (due_on is null or due_on >= started_on)
);
create index goals_owner_idx on public.goals (owner_id, status);

alter table public.planned_movements enable row level security;
alter table public.reserves enable row level security;
alter table public.subscriptions enable row level security;
alter table public.goals enable row level security;
revoke all on public.planned_movements, public.reserves, public.subscriptions, public.goals from anon, authenticated;
