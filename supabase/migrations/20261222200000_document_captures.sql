-- Tickets, facturas y carteles: lo leído es una operación propuesta que no se guarda hasta confirmarla. Del archivo solo
-- queda su huella, para reconocerlo si se sube otra vez.
alter table public.operations add column file_hash text check (file_hash ~ '^[0-9a-f]{64}$');
create unique index operations_file_idx on public.operations (owner_id, file_hash) where file_hash is not null;
alter table public.operations drop constraint operations_status_check;
alter table public.operations add constraint operations_status_check check (
  status in ('running', 'done', 'needs_input', 'failed', 'undone', 'unsupported', 'proposed', 'discarded')
);
