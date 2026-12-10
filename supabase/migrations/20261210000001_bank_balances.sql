-- Saldo de cada cuenta tal como lo da el banco, consultado a las 8:00, 14:00 y 20:00. El panel lo lee de aquí.
create table public.bank_balances (
  account_uid text primary key,
  available numeric(12, 2),
  booked numeric(12, 2),
  fetched_at timestamptz not null default now()
);

alter table public.bank_balances enable row level security;
revoke all on public.bank_balances from anon, authenticated;
