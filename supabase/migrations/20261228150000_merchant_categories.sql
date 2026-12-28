-- Categoría que el usuario ha corregido para un comercio: la importación del banco la usa antes de preguntar al modelo.
create table public.merchant_categories (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  -- Comercio normalizado (`merchantKey`): «NETFLIX.COM 8842» y «Netflix.com 9911» comparten clave.
  merchant_key text not null check (char_length(merchant_key) between 1 and 200),
  category text not null check (char_length(category) between 1 and 60),
  updated_at timestamptz not null default now(),
  unique (owner_id, merchant_key)
);

alter table public.merchant_categories enable row level security;
revoke all on public.merchant_categories from anon, authenticated;
