-- Base de los avisos sin repeticiones: preferencias, entregas y sugerencias. Todo es aditivo: la versión anterior de las
-- funciones sigue funcionando con estas tablas creadas.

-- Un aviso lógico por clave. La restricción única es la que impide que dos ejecuciones manden lo mismo.
create table public.deliveries (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (char_length(key) between 1 and 200),
  kind text not null check (char_length(kind) between 1 and 40),
  channel text not null default 'telegram' check (channel in ('telegram', 'panel')),
  -- uncertain: se envió pero no llegó respuesta. No se repite solo, porque puede haber llegado.
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'uncertain')),
  attempts smallint not null default 1,
  next_attempt_at timestamptz,
  provider_message_id bigint,
  -- Solo el tipo de fallo, nunca el texto del aviso.
  error_kind text check (char_length(error_kind) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, key)
);
create index deliveries_created_idx on public.deliveries (owner_id, created_at);

create table public.assistant_preferences (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  channel text not null default 'telegram' check (channel in ('telegram', 'panel')),
  quiet_from time not null default '22:00',
  quiet_to time not null default '08:00',
  max_daily_suggestions smallint not null default 2 check (max_daily_suggestions between 0 and 10),
  -- Temas de sugerencias activados. Vacío: ninguna función proactiva nueva manda nada.
  topics text[] not null default '{}',
  muted_series text[] not null default '{}',
  is_paused boolean not null default false,
  mode text not null default 'normal' check (mode in ('normal', 'work', 'weekend', 'vacation')),
  mode_until date,
  -- El repaso semanal ya se mandaba antes de esta tabla: sigue activo hasta que se quite.
  weekly_review boolean not null default true,
  has_humor boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.suggestions (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (char_length(key) between 1 and 200),
  -- Familia de sugerencias iguales: es lo que silencia «No volver a sugerir».
  series text not null check (char_length(series) between 1 and 80),
  topic text not null check (char_length(topic) between 1 and 40),
  title text not null check (char_length(title) between 1 and 300),
  reason text not null default '' check (char_length(reason) <= 500),
  sources jsonb not null default '[]',
  priority smallint not null default 0,
  section text,
  action jsonb,
  -- Lo ha pedido el usuario (una regla suya, una cita): no gasta el cupo diario ni lo tapan los modos.
  is_explicit boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'snoozed', 'done', 'dismissed', 'expired')),
  valid_until timestamptz,
  snoozed_until timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  resolved_at timestamptz,
  unique (owner_id, key),
  check (status <> 'snoozed' or snoozed_until is not null)
);
create index suggestions_open_idx on public.suggestions (owner_id, status) where status in ('pending', 'sent', 'snoozed');

-- Telegram repite un mensaje si no recibe respuesta a tiempo: cada update_id se atiende una sola vez.
create table public.telegram_updates (
  update_id bigint primary key,
  received_at timestamptz not null default now()
);

-- Posponer dos veces el mismo aviso (doble pulsación) no crea dos recordatorios.
alter table public.reminders add column origin_key text unique;

alter table public.deliveries enable row level security;
alter table public.assistant_preferences enable row level security;
alter table public.suggestions enable row level security;
alter table public.telegram_updates enable row level security;
revoke all on public.deliveries, public.assistant_preferences, public.suggestions, public.telegram_updates
  from anon, authenticated;
