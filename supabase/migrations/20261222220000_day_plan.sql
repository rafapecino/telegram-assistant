-- Plan del día: cuánto se tarda en llegar a cada sitio, apuntado por el usuario, y el margen con el que quiere salir.
create table public.travel_places (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  minutes smallint not null check (minutes between 1 and 600),
  updated_at timestamptz not null default now()
);
create unique index travel_places_owner_name on public.travel_places (owner_id, lower(name));

alter table public.assistant_preferences
  add column departure_margin_minutes smallint not null default 10 check (departure_margin_minutes between 0 and 120);

alter table public.travel_places enable row level security;
revoke all on public.travel_places from anon, authenticated;
