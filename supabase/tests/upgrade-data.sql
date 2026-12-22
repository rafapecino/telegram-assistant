-- Datos inventados con el esquema anterior a las migraciones nuevas. Los usa upgrade-check.sh.
insert into auth.users default values;
insert into public.panel_users (user_id) select id from auth.users;
insert into public.expenses (transaction_key, account_uid, booking_date, amount, currency, description, category) values
  ('ficticio-1', 'cuenta-ficticia', current_date - 40, 9.99, 'EUR', 'MUSICA INVENTADA', 'Suscripciones'),
  ('ficticio-2', 'cuenta-ficticia', current_date - 10, 9.99, 'EUR', 'MUSICA INVENTADA', 'Suscripciones');
insert into public.incomes (transaction_key, account_uid, booking_date, amount, currency, description) values
  ('ficticio-3', 'cuenta-ficticia', current_date - 20, 1500, 'EUR', 'NOMINA INVENTADA');
insert into public.habits (name, ask_time, advance_reminder) values ('Leer', '21:00', true), ('Caminar', null, false);
insert into public.habit_checks (habit_id, date, done) select id, current_date - 1, true from public.habits;
insert into public.reminders (text, remind_at, sent_at) values
  ('Recordatorio pendiente inventado', now() + interval '1 day', null),
  ('Recordatorio enviado inventado', now() - interval '1 day', now() - interval '1 day');
insert into public.tasks (text, scheduled_on) values ('Tarea inventada', current_date), ('Tarea atrasada', current_date - 5);
insert into public.debts (person, description, direction, amount, incurred_on)
  values ('Persona Ficticia', 'Cena', 'receivable', 20, current_date - 3);
insert into public.notes (text) values ('Nota inventada');
insert into public.shopping_items (text) values ('Pan');
insert into public.birthdays (name, month, day) values ('Persona Ficticia', 5, 4);
insert into public.budgets (category, monthly_limit) values ('Total', 900);
insert into public.weight_entries (date, kg) values (current_date - 7, 70);
insert into public.chat_messages (role, text) values ('user', 'Mensaje inventado');
insert into public.consumption_goals (item, weekly_limit) values ('tobacco', 1);
insert into public.bank_balances (account_uid, available) values ('cuenta-ficticia', 100);
