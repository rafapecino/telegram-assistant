-- Un gasto apuntado a mano que luego llega también del banco queda contado dos veces. El usuario revisa cada pareja: si es
-- el mismo gasto, el apuntado a mano se enlaza con el del banco y deja de contar, sin perderse (se puede deshacer).
alter table public.expenses add column duplicate_of bigint references public.expenses(id) on delete set null;
alter table public.expenses add constraint expenses_not_own_duplicate check (duplicate_of is null or duplicate_of <> id);
-- Un gasto del banco solo puede ser la otra mitad de uno apuntado a mano.
create unique index expenses_one_manual_per_bank on public.expenses (duplicate_of) where duplicate_of is not null;

-- Las parejas que el usuario ha dicho que no son el mismo gasto: no se vuelven a proponer.
create table public.expense_duplicate_dismissals (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  manual_id bigint not null references public.expenses(id) on delete cascade,
  bank_id bigint not null references public.expenses(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (owner_id, manual_id, bank_id)
);
alter table public.expense_duplicate_dismissals enable row level security;
revoke all on public.expense_duplicate_dismissals from anon, authenticated;

-- Igual que antes, pero un gasto apuntado a mano y enlazado con el del banco no concilia otra deuda.
create or replace function public.reconcile_personal_debts() returns integer
language plpgsql security invoker set search_path='' as $$
declare candidate record; matched integer:=0;
begin
 perform pg_advisory_xact_lock(72619452);
 for candidate in
  with movements as (
   select 'receivable'::text direction,id,booking_date,amount,description,currency from public.incomes
   union all select 'payable',id,booking_date,amount,description,currency from public.expenses where duplicate_of is null
  ), pairs as (
   select d.id debt_id,m.id movement_id,m.direction,
    count(*) over(partition by d.id) movement_count,
    count(*) over(partition by m.direction,m.id) debt_count
   from public.debts d join movements m on m.direction=d.direction and m.amount=d.amount
    and m.currency='EUR' and m.booking_date>=d.incurred_on
    and m.booking_date<=(now() at time zone 'Europe/Madrid')::date
    and m.description ~* '^BIZUM\s+'
    and public.debt_bank_person(m.description)=public.debt_bank_person(coalesce(d.bank_name,d.person))
   where d.status='open'
    and not exists(select 1 from public.debts used where (m.direction='receivable' and used.income_id=m.id) or (m.direction='payable' and used.expense_id=m.id))
  ) select * from pairs where movement_count=1 and debt_count=1
 loop
  update public.debts set status='settled',settled_at=now(),
   income_id=case when candidate.direction='receivable' then candidate.movement_id else null end,
   expense_id=case when candidate.direction='payable' then candidate.movement_id else null end
  where id=candidate.debt_id and status='open';
  if found then matched:=matched+1;end if;
 end loop;
 return matched;
end
$$;
