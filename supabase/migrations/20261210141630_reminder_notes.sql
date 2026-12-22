-- Indicaciones de un recordatorio (por ejemplo, «ir en ayunas» para una cita médica). Van en el aviso.
alter table public.reminders add column notes text;

-- Recordatorio dicho sin día, a la espera de que el usuario conteste cuándo es. Solo se guarda el último.
create table public.pending_reminders (
  id bigint generated always as identity primary key,
  text text not null,
  notes text,
  repeat text,
  advance_minutes integer,
  created_at timestamptz not null default now()
);

alter table public.pending_reminders enable row level security;
revoke all on public.pending_reminders from anon, authenticated;
