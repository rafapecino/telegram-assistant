-- Pedidos con su cargo y su devolución, compras hechas (para saber cada cuánto se repiten) e intereses para las noticias.
create table public.orders (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  merchant text not null check (char_length(merchant) between 1 and 100),
  item text check (char_length(item) between 1 and 200),
  amount numeric(12, 2) check (amount > 0),
  ordered_on date not null,
  -- El plazo lo da la tienda: sin él no se avisa de ninguno.
  return_by date,
  status text not null default 'open' check (status in ('open', 'received', 'returning', 'returned')),
  returning_since date,
  -- Un cargo es de un solo pedido, y un reembolso también.
  expense_id bigint unique references public.expenses(id) on delete set null,
  refund_income_id bigint unique references public.incomes(id) on delete set null,
  -- Referencia comercial, para no repetir el mismo pedido.
  reference text check (char_length(reference) between 1 and 80),
  created_at timestamptz not null default now()
);
create index orders_owner on public.orders (owner_id, ordered_on);
create unique index orders_owner_reference on public.orders (owner_id, lower(merchant), lower(reference));

create table public.shopping_history (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  item text not null check (char_length(item) between 1 and 100),
  item_key text not null check (char_length(item_key) between 1 and 100),
  bought_on date not null,
  unique (owner_id, item_key, bought_on)
);

alter table public.assistant_preferences add column interests text[] not null default '{}';

alter table public.orders enable row level security;
alter table public.shopping_history enable row level security;
revoke all on public.orders, public.shopping_history from anon, authenticated;
