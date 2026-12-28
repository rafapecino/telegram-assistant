-- Identificador que el panel pone a cada mensaje que escribe el usuario. Si la respuesta se pierde por el camino y el
-- panel reintenta, el servidor reconoce el mensaje ya guardado y devuelve su respuesta en vez de repetir la acción
-- (un recordatorio, un gasto…). Solo lo llevan los mensajes del usuario enviados desde el panel.
alter table public.chat_messages add column request_id uuid;
create unique index chat_messages_request_id_key on public.chat_messages (request_id) where request_id is not null;
