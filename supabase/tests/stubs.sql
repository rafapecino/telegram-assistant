-- Lo mínimo de Supabase que usan las migraciones, para aplicarlas en un Postgres local sin Docker. Ni pg_cron ni
-- pg_net hacen nada aquí: ninguna prueba puede llamar a un servicio real.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role authenticator login noinherit;
grant anon, authenticated, service_role to authenticator;

create schema extensions;
create extension pgcrypto schema extensions;

create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
grant usage on schema auth to service_role;
grant all on auth.users to service_role;

create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text, description text);
create function vault.create_secret(secret text, secret_name text, description text) returns void language sql as $$
  insert into vault.decrypted_secrets values (secret_name, secret, description);
$$;

create schema cron;
create table cron.job (jobname text primary key, schedule text, command text);
create function cron.schedule(job_name text, schedule text, command text) returns void language sql as $$
  insert into cron.job values (job_name, schedule, command) on conflict (jobname) do nothing;
$$;
create schema net;
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint
language sql as $$ select 0::bigint $$;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
