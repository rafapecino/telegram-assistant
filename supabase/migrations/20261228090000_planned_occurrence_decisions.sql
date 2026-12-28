-- Una decisión pertenece a una ocurrencia concreta de una previsión. Sin fila, la ocurrencia sigue pendiente.
-- La clave compuesta impide enlazar la previsión de otra cuenta, aunque se conozca su id.
alter table public.planned_movements
  add constraint planned_movements_owner_id_id_key unique (owner_id, id);

create table public.planned_occurrence_decisions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  planned_movement_id bigint not null,
  occurrence_on date not null,
  status text not null check (status in ('paid', 'dismissed')),
  updated_at timestamptz not null default now(),
  primary key (owner_id, planned_movement_id, occurrence_on),
  constraint planned_occurrence_decisions_planned_owner_fk
    foreign key (owner_id, planned_movement_id)
    references public.planned_movements(owner_id, id) on delete cascade
);

create index planned_occurrence_decisions_owner_date_idx
  on public.planned_occurrence_decisions (owner_id, occurrence_on);

alter table public.planned_occurrence_decisions enable row level security;
revoke all on public.planned_occurrence_decisions from anon, authenticated;
grant select, insert, update, delete on public.planned_occurrence_decisions to service_role;
