-- Espacios compartidos, aparte de todo lo personal. Sin SHARED_SPACES_ENABLED=true nadie llega a estas tablas.
create table public.shared_spaces (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

-- Al salir no se borra la fila: las cuentas de los gastos siguen necesitando saber quién era.
create table public.space_members (
  id bigint generated always as identity primary key,
  space_id uuid not null references public.shared_spaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  display_name text not null check (char_length(display_name) between 1 and 40),
  -- Lo anterior a esta fecha no se le enseña. Sin valor, lo ve todo.
  sees_from timestamptz,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (space_id, user_id)
);
create unique index space_members_one_owner on public.space_members (space_id) where role = 'owner';
create index space_members_user on public.space_members (user_id) where removed_at is null;

-- Se guarda la huella del enlace, no el enlace: leer la tabla no permite entrar.
create table public.space_invitations (
  id bigint generated always as identity primary key,
  space_id uuid not null references public.shared_spaces(id) on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  token_hash text not null unique,
  shares_history boolean not null default false,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index space_invitations_space on public.space_invitations (space_id);

create table public.space_items (
  id bigint generated always as identity primary key,
  space_id uuid not null references public.shared_spaces(id) on delete cascade,
  kind text not null check (kind in ('shopping', 'task', 'expense')),
  text text not null check (char_length(text) between 1 and 200),
  is_done boolean not null default false,
  amount numeric(12, 2) check (amount > 0),
  created_by bigint not null references public.space_members(id),
  -- Entre quiénes se reparte el gasto, fijado al apuntarlo: quien entra después no paga lo anterior.
  participants bigint[] not null default '{}',
  created_at timestamptz not null default now(),
  check ((kind = 'expense') = (amount is not null and cardinality(participants) > 0))
);
create index space_items_space on public.space_items (space_id, created_at);

alter table public.shared_spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.space_invitations enable row level security;
alter table public.space_items enable row level security;
revoke all on public.shared_spaces, public.space_members, public.space_invitations, public.space_items
  from anon, authenticated;
