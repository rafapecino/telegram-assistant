-- Lo encontrado en el correo, a la espera de que el usuario lo revise. Solo remitente, asunto y fecha: nunca el cuerpo.
create table public.email_candidates (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  message_id text not null check (char_length(message_id) between 1 and 100),
  -- La referencia comercial o, sin ella, el asunto y el mes: un reenvío o un segundo aviso no crean otro candidato.
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 400),
  kind text not null check (kind in ('order', 'booking', 'invoice', 'flight', 'commitment')),
  sender text not null check (char_length(sender) <= 200),
  subject text not null check (char_length(subject) <= 300),
  received_on date not null,
  merchant text check (char_length(merchant) between 1 and 100),
  reference text check (char_length(reference) between 1 and 80),
  amount numeric(12, 2) check (amount > 0),
  happens_on date,
  status text not null default 'proposed' check (status in ('proposed', 'accepted', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (owner_id, message_id),
  unique (owner_id, dedupe_key)
);

-- Costumbres. Las deducidas («inferred») solo se guardan cuando el usuario las confirma; las demás las ha dicho él.
create table public.learned_patterns (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('shopping', 'weight')),
  weekday smallint not null check (weekday between 1 and 7),
  origin text not null check (origin in ('inferred', 'declared')),
  evidence text not null default '' check (char_length(evidence) <= 300),
  -- Olvidada: no se vuelve a proponer en un tiempo ni con datos de antes de esta fecha.
  forgotten_on date,
  updated_at timestamptz not null default now(),
  unique (owner_id, kind)
);

-- Vacío: no se mira el correo.
alter table public.assistant_preferences add column email_types text[] not null default '{}';

alter table public.email_candidates enable row level security;
alter table public.learned_patterns enable row level security;
revoke all on public.email_candidates, public.learned_patterns from anon, authenticated;
