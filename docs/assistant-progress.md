# Registro de avance del SDD (Telegram Assistant v1.0)

Rama local: `claude/sdd-asistente`, creada desde `main` en `cd98fd4`. Nada de lo que se describe aquí está publicado: no se
ha hecho push, fusión, despliegue ni cambio alguno en Supabase.

Estados: pendiente · en curso · verificado localmente · pendiente de validación externa · bloqueado.

## Entorno comprobado

- Backend: Edge Functions de Supabase (Deno), Postgres con `pg_cron` (`reminders` cada minuto, `hourly` cada hora).
- Frontend: React 19 + Vite + TypeScript, en Vercel.
- Acceso: Supabase Auth + `panel_users`, que solo admite una fila. Telegram: `TELEGRAM_USER_ID` y el secreto del webhook.
- CI: no hay flujos de GitHub Actions; las pruebas se ejecutan a mano.
- Línea base antes de tocar nada: 398 pruebas de Deno, 25 de Node, compilación y `test:life` en verde. Ya fallaban:
  `npm run test:ui` (espera `notes: ''`) y 14 avisos de `deno lint`.

## Comandos

```bash
deno task test                         # lógica, sin red
supabase/tests/local-db.sh start       # Postgres 16 + PostgREST desechables con todas las migraciones
deno task test:db                      # concurrencia, propietarios y permisos contra esa base
supabase/tests/local-db.sh stop
cd frontend && npm test && npm run build && npm run test:life && npm run test:visual
VISUAL_SHARD=1/3 node tests/panel-visual.mjs   # reparte las pruebas visuales entre procesos
```

`local-db.sh` necesita Postgres 16 y el binario de PostgREST 13 (`POSTGREST_BIN`, o `postgrest` en el PATH).

## Decisiones comunes

- Las tablas nuevas llevan `owner_id` y se filtran siempre por él. Las anteriores siguen siendo de una sola persona, como
  la aplicación: el panel responde 409 si hubiera más de una cuenta.
- La zona horaria es Europe/Madrid en toda la aplicación; no hay ajuste por usuario.
- Telegram no permite preguntar si un mensaje llegó. Un envío sin respuesta queda como `uncertain` y no se repite.

## Estado por ID

| ID | Al empezar | Estado | Dónde |
|---|---|---|---|
| A1 Hábitos y recordatorios | parcial | verificado localmente | `habits.ts`, `deliveries.ts`, `question-messages.ts` |
| A2 Inicio | parcial | pendiente | |
| A3 Resumen semanal | parcial (`sendLifeWeeklyReview`, domingo 20:00) | pendiente | |
| B1 Evaluación y entrega | ausente | pendiente | |
| B2 Sugerencias y modos | ausente | pendiente | |
| C1 Disponible y simulador | ausente | pendiente | |
| C2 Suscripciones y objetivos | parcial (recurrentes en pantalla, límites semanales) | pendiente | |
| D1 Texto y voz | parcial (una operación por mensaje) | pendiente | |
| D2 Fotos y documentos | ausente | pendiente | |
| E1 Reglas | ausente | pendiente | |
| F1 Plan diario | parcial (resumen de la mañana) | pendiente | |
| F2 Compras y compromisos | ausente | pendiente | |
| G1 Gmail | parcial (avisos de envío, solo metadatos) | pendiente | |
| G2 Memoria | parcial (memoria declarada) | pendiente | |
| H1 Documentación y vehículo | ausente | pendiente | |
| H2 Espacios compartidos | ausente | pendiente | |

## A1 · Hábitos y recordatorios

**Causa de las preguntas repetidas.** Eran dos cosas a la vez. (1) Nada reservaba la pregunta: dos ejecuciones del
programador preguntaban dos veces. (2) La pregunta no decía de qué día era y sus botones no caducaban, así que las de
días distintos parecían la misma en el historial.

**Qué cambia**

- Cada pregunta es una ocurrencia `habit:<hábito>:<día>:<franja>` con restricción única en `deliveries`. Si la tarea de su
  minuto no se ejecuta, se pregunta en los 30 minutos siguientes; un fallo se reintenta a 1, 4 y 16 minutos.
- El texto lleva la fecha. El botón vale ese día y el siguiente, y siempre para su día. Después caduca: el mensaje se queda
  en el historial, sin botones.
- La primera respuesta gana, venga de Telegram o del panel, y cierra la pregunta en los dos. Corregir se hace en Hábitos.
- El chat del panel pliega los días anteriores, con su fecha, y deja a la vista lo que aún se puede contestar.
- Posponer dos veces el mismo aviso crea un recordatorio. Telegram repite mensajes si tardamos: cada `update_id` se atiende
  una vez. Si fallaba el envío de un recordatorio, los demás de ese minuto se perdían: ahora se envían todos.

**Pruebas:** `supabase/tests/habits_test.ts` (ocho ejecuciones simultáneas, entrega repetida, doble pulsación, otro canal,
día siguiente, caducidad, fallo, envío incierto, dos cuentas), `habits_test.ts`, `experience.test.mjs` y
`assistant-visual.mjs`.

**Volver atrás:** restaurar las funciones anteriores. La migración `20261222170000_proactive_core` solo añade tablas y una
columna que la versión anterior no lee.
