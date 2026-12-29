# Registro de avance del SDD (Telegram Assistant v1.0)

Rama: `claude/sdd-asistente`, creada desde `main` en `cd98fd4`. Publicado el 22 de diciembre de 2026 (fusión `2120998`): panel,
diez migraciones y las cinco funciones. El lector de fotos y los espacios compartidos siguen apagados.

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
supabase/tests/upgrade-check.sh 20261222170000   # actualiza una base con datos ficticios; nada cambia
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
| A2 Inicio | parcial | verificado localmente | `home.ts`, `AssistantPanels.tsx` (`AttentionCard`) |
| A3 Resumen semanal | parcial (`sendLifeWeeklyReview`, domingo 20:00) | verificado localmente | `weekly-review.ts` |
| B1 Evaluación y entrega | ausente | verificado localmente | `suggestion-engine.ts`, `suggestion-sources.ts`, `deliveries.ts` |
| B2 Sugerencias y modos | ausente | verificado localmente | `suggestions.ts`, `preferences.ts`, `modes.ts` |
| C1 Disponible y simulador | ausente | verificado localmente | `money-plan.ts`, `FinancePanels.tsx` (`MoneyPlanPanel`) |
| C2 Suscripciones y objetivos | parcial (recurrentes en pantalla, límites semanales) | verificado localmente | `subscriptions.ts`, `goals.ts`, `FinancePanels.tsx` |
| D1 Texto y voz | parcial (una operación por mensaje) | verificado localmente | `operations.ts`, `manual-entries.ts` |
| D2 Fotos y documentos | ausente | verificado localmente, lector real desactivado | `documents.ts`, `captures.ts`, `DocumentCapture.tsx` |
| E1 Reglas | ausente | verificado localmente | `rules.ts`, `rule-evaluation.ts`, `rule-drafts.ts`, `RulesPanel.tsx` |
| F1 Plan diario | parcial (resumen de la mañana) | verificado localmente | `day-plan.ts`, `DayPlanPanel.tsx` |
| F2 Compras y compromisos | parcial (avisos de Gmail) | verificado localmente | `orders.ts`, `crossed-notices.ts`, `commitments.ts`, `OrdersPanel.tsx` |
| G1 Gmail opcional | parcial (consulta por asunto) | verificado localmente; bloqueado por acceso externo (probar con el buzón real) | `email-extraction.ts`, `email-import.ts`, `EmailImportPanel.tsx` |
| G2 Memoria y aprendizaje | parcial (memoria escrita a mano) | verificado localmente | `patterns.ts`, `pattern-changes.ts`, `PatternsPanel.tsx` |
| H1 Documentos y vehículo | ausente | verificado localmente | `expiries.ts`, `vehicle.ts`, `DocumentsSection.tsx` |
| H2 Espacios compartidos | ausente | verificado localmente, desactivado (`SHARED_SPACES_ENABLED`) | `spaces.ts`, `space-invitations.ts`, `SpacesSection.tsx` |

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

## A2 · Inicio

- «Requiere tu atención» va encima del chat, con tres asuntos como mucho: tareas de hoy o atrasadas, hábitos cuya hora ya ha
  pasado, presupuestos superados, avisos de AEMET y sugerencias abiertas. Se calcula en el servidor (`home`, dentro de
  `dashboard`) y sin asuntos no ocupa sitio.
- Cada asunto abre su sección y se puede completar, aplazar (3 horas, respetando el silencio) o descartar. Descartar quita el
  aviso, no la tarea. La decisión se guarda por propietario en `suggestions` y vale también en Telegram.
- «Tu día de hoy» enseña las tareas y no repite lo que ya sale arriba. La frase con guasa se puede quitar en Automatizaciones.
- **Volver atrás:** el panel anterior ignora `home`; el nuevo funciona con un servidor sin `home`.

## A3 · Repaso semanal

- Un solo cálculo (`buildWeeklyReview`) para el panel (Automatizaciones), `/repaso` y el envío del domingo, que pasa de las
  20:00 a las 19:00 y se puede quitar.
- La semana va de lunes a domingo y se compara con los mismos días de la anterior. Sin gastos en la anterior no da porcentaje.
  Los hábitos cuentan sobre los días programados desde que existe el hábito.
- `review_deliveries` ya no se escribe: la reserva va en `deliveries` (`weekly:<lunes>`). La tabla no se borra.

## B1 y B2 · Motor, sugerencias y modos

- Cada 10 minutos, dentro de la tarea de minuto, se recalculan los candidatos de los temas activados. Lo que ya no sale de su
  fuente caduca y pierde los botones en Telegram. Si una fuente falla, lo suyo ni se envía ni se retira.
- Por defecto no hay temas activados, el cupo es de dos al día y hay silencio de 22:00 a 8:00. Solo lo urgente (prioridad 100)
  se salta el silencio.
- Los modos cambian temas y cupo y vuelven solos a normal. Citas, recordatorios y reglas no pasan por ellos.
- El aviso de las reuniones de Outlook lleva ahora clave por reunión y hora: si falla su minuto, se reintenta en los cuatro
  siguientes sin repetirse.
- **Desactivar:** Automatizaciones → «Pausar todas», quitar los temas, o `/pausar`. **Volver atrás:** restaurar las funciones.

**Pruebas de A2 a B2:** `supabase/tests/assistant_test.ts` (concurrencia, cupo, cita cancelada, silencio, caducidad, fallo del
proveedor, vacaciones, dos cuentas), `weekly-review_test.ts`, `preferences_test.ts` y `assistant-visual.mjs`.

## C1 y C2 · Dinero disponible, suscripciones y objetivos

- Migración `20261222180000_money_plan.sql`: `planned_movements`, `reserves`, `subscriptions` y `goals`. Solo añade tablas.
- Disponible = saldo del banco + cobros previstos − pagos previstos y suscripciones − día a día estimado − reservas. El día a día
  es la mediana de lo gastado por semana en las últimas doce, sin suscripciones, traspasos propios, devoluciones ni otras
  divisas; con menos de un mes de datos no se resta y se dice.
- Lo previsto que ya aparece en el banco no se cuenta dos veces (mismo comercio con hasta un 25 % de diferencia y siete días, o
  importe exacto y tres días). Un cobro que no ha llegado en su día no se cuenta; un pago retrasado, sí.
- Sin saldo, o con uno de hace más de dos días, se enseña lo que queda del presupuesto en vez de un disponible.
- Las suscripciones se proponen y no cuentan hasta confirmarlas. Rechazar una la descarta para siempre.
- **Supuestos:** el ahorro de un objetivo lo apunta el usuario y no se resta del disponible (para eso están las reservas). Los
  límites de gasto siguen siendo los presupuestos. Las deudas abiertas no entran porque no tienen fecha.
- **Volver atrás:** restaurar funciones y panel; las tablas nuevas pueden quedarse.
- **Pruebas:** `money-plan_test.ts`, `subscriptions_test.ts`, `supabase/tests/money_test.ts` (dos cuentas) y
  `frontend/tests/finance-visual.mjs`.

## D1 · Varias cosas en un mensaje

- Migración `20261222190000_operations.sql`: tabla `operations` y una columna `operation_id` en tareas, deudas, notas y compra.
- Telegram, voz y chat del panel usan lo mismo (`replyToText`). Cada cosa se guarda antes de ejecutarla y deja rastro en la
  fila que crea; por eso reintentar o pulsar dos veces no duplica.
- El resumen trae «Deshacer», «Corregir» y, si algo falló, «Reintentar» solo para eso. Si falta un dato imprescindible (importe
  o día) se pregunta, y el siguiente mensaje lo completa durante dos horas. Si habla de otra cosa, la pregunta se olvida.
- Se hacen en grupo: gastos, ingresos, recordatorios, tareas, deudas, compra, notas, peso y eventos. Consultas, borrados y
  ajustes hay que pedirlos aparte, y se dice.
- **Supuestos:** en grupo se guarda sin pedir confirmación, porque todo se puede deshacer. Un gasto contado que se pagó con
  tarjeta también llegará del banco: el resumen lo avisa, no se empareja solo.
- **De paso:** corregida una carrera de B1 por la que dos pulsaciones a la vez podían completar dos veces un asunto del Inicio.
- **Volver atrás:** restaurar funciones; la tabla y las columnas pueden quedarse.
- **Pruebas:** `operations_test.ts` en `_shared/` y en `supabase/tests/`.

## D2 · Fotos y documentos

- Migración `20261222200000_document_captures.sql`: huella del archivo en `operations` y dos estados más. El archivo no se
  guarda en ningún sitio.
- Se manda por Telegram (foto o archivo, el pie de foto corrige lo leído) o con la cámara del chat del panel. JPG, PNG, WebP o
  PDF de hasta 8 MB; el formato se comprueba en el contenido.
- Lo leído es siempre una propuesta: se enseña con sus dudas y se guarda al confirmar. Un total ilegible, en otra moneda o de
  más de 100.000 € queda vacío; una fecha ilegible en un gasto pone hoy y lo dice, y en un evento se pregunta.
- El mismo archivo no se apunta dos veces. Otra foto del mismo ticket, o un cargo del banco parecido, avisa antes.
- **Bloqueado:** la lectura automática necesita un proveedor con visión. Está escrita para cualquier API compatible con OpenAI y
  apagada: sin `VISION_LLM_URL`, `VISION_LLM_API_KEY` y `VISION_LLM_MODEL` no sale ninguna foto y los datos se escriben a mano.
  Los PDF van siempre a mano.
- **Volver atrás:** quitar esas variables apaga la lectura; restaurar funciones quita lo demás.
- **Pruebas:** `documents_test.ts`, `supabase/tests/captures_test.ts` y `frontend/tests/capture-visual.mjs`.

## E1 · Automatizaciones

- Migración `20261222210000_rules.sql`: `rules` y `rule_runs`. La base solo admite seis disparadores (gasto, lluvia, ingreso,
  hábito, transporte y precio; el séptimo, saldo previsto bajo, llegó después) y tres acciones (aviso, propuesta de tarea y resumen de la mañana).
- Por chat, voz o Telegram se propone con su interpretación, la próxima comprobación y una simulación; no existe hasta pulsar
  «Activar». En el panel, «Ver qué haría» es obligatorio antes de activar y cualquier cambio obliga a verlo otra vez.
- Las comprueba el motor cada 10 minutos. Cada ocasión (el mes, el día, el ingreso, la racha, la bajada) avisa una sola vez y
  queda en el historial con su motivo. Editarla empieza de cero; pausarla o borrarla retira sus avisos.
- Sin datos (proveedor caído, precio de hace más de 48 h, saldo desconocido) no avisa y apunta por qué.
- **Supuestos:** «llueve» es una probabilidad del 50 % o más en la primera ubicación configurada. El gasto suma lo apuntado y lo
  del banco en euros. Los ingresos cuentan desde el día en que se activa. Un día de hábito sin contestar ni suma ni rompe la
  racha. Lluvia y transporte avisan a la hora elegida aunque sea hora de silencio. Máximo, 30 por cuenta.
- **Volver atrás:** restaurar funciones y panel; las tablas pueden quedarse.
- **Pruebas:** `supabase/tests/rules_test.ts` (los seis casos del SDD) y `frontend/tests/rules-visual.mjs`.

### Saldo previsto bajo (séptimo disparador)

- Migración `20261228160000_rules_balance_low.sql`: solo amplía la lista de disparadores que admite `rules.config`.
- «Avísame si mi saldo previsto baja de 300 €»: cada 10 minutos se calcula el plan de dinero a 30 días (`loadMoneyPlan`: saldo
  del banco + cobros y pagos apuntados + suscripciones − gasto habitual estimado) y se avisa si el resultado queda por debajo del
  límite. El aviso dice las cuentas. Es del tipo «explícito»: ni el cupo diario ni los modos lo callan, solo el silencio nocturno.
- **Supuestos:** compara el saldo previsto dentro de 30 días, no el punto más bajo del periodo; no resta las reservas. Si la nómina
  no está apuntada como cobro mensual en el plan de dinero, el aviso puede saltar antes de cobrar. Un aviso al mes como mucho.
  Sin saldo del banco de menos de 48 h no afirma nada y lo apunta.
- **Pruebas:** `supabase/functions/_shared/rule-evaluation_test.ts` y el caso nuevo de `frontend/tests/rules-visual.mjs`.

## F1 · Plan del día

- Migración `20261222220000_day_plan.sql`: `travel_places` y el margen (10 minutos) en `assistant_preferences`.
- Salida = inicio − lo que se tarda − margen. Lo que se tarda lo apunta el usuario una vez por sitio, en la Agenda o diciendo
  «tardo 25 minutos al dentista»; se reconoce por el nombre en el lugar o el título de la cita.
- Una videollamada no lleva trayecto. Con dirección física y enlace a la vez, manda la dirección.
- Si faltan el tiempo o el calendario, se dice y no se inventan ni huecos ni previsión. Cada dato lleva cuándo se consultó.
- Dos avisos opcionales, apagados hasta activarlos en Automatizaciones: la hora de salir (media hora antes) y un hueco al día
  para un hábito. Si la cita se mueve o se cancela, el aviso anterior se retira.
- **Supuestos:** lo que se tarda es fijo por sitio, sin tráfico en directo: calcularlo exigiría mandar direcciones a un
  proveedor de rutas, casi siempre de pago. La lluvia se enseña, no cambia la hora.
- **Volver atrás:** restaurar funciones y panel; la tabla y la columna pueden quedarse.
- **Pruebas:** `supabase/tests/day_plan_test.ts` y `frontend/tests/plan-visual.mjs`.

## Citas que se pisan

- Tema opcional `conflicts` («Citas que se pisan en tu agenda»), apagado hasta activarlo en Automatizaciones; entra en los modos
  Normal, Trabajo y Fin de semana. Cada 10 minutos (`agenda-conflicts.ts`) cruza las citas con hora de hoy y de los dos días
  siguientes, en Google y en Outlook a la vez, y avisa de cada pareja que se cruza hasta que empieza el cruce. Solo lee la agenda.
- **Supuestos:** terminar justo cuando empieza otra no es un choque; la misma cita en los dos calendarios (mismo título, inicio
  y fin) se cuenta una vez; los eventos de todo el día, los festivos y los bloques de 8 horas o más («Teletrabajo») no cuentan;
  como mucho 3 avisos por vuelta. Prioridad 60: respeta el silencio nocturno y el cupo diario.
- **Volver atrás:** quitar el tema en Automatizaciones o restaurar las funciones; no hay tablas ni columnas nuevas.
- **Pruebas:** `supabase/functions/_shared/agenda-conflicts_test.ts`.

## Gastos apuntados dos veces

- Finanzas enseña «Gastos que quizá cuentan dos veces» (`duplicate-expenses.ts`, recurso `expense_duplicates`) solo si hay algo que
  revisar. Un gasto apuntado a mano o por chat (`manual|…` y `op|…`) y un cargo del banco con el mismo importe en céntimos, la
  misma moneda y como mucho 3 días de diferencia se proponen como pareja de los últimos 60 días. «Es el mismo gasto» enlaza el
  apuntado con el del banco (`expenses.duplicate_of`): el apuntado deja de sumar en Inicio, Finanzas, presupuestos, repasos,
  búsqueda y previsión, pero no se borra. «No es el mismo» guarda la pareja en `expense_duplicate_dismissals` y no se repite.
  «Ya enlazados» permite deshacerlo.
- **Supuestos:** nada se enlaza solo, porque dos cafés iguales el mismo día son gastos distintos; decide el usuario. Un gasto del
  banco solo puede ser la otra mitad de uno apuntado (índice único). Los gastos del coche en efectivo (`vehicle|…`) no se
  proponen. Un gasto asociado a una deuda, un pedido o un gasto del coche no se puede enlazar: antes hay que quitar esa asociación.
  `reconcile_personal_debts` ignora los gastos enlazados.
- **Volver atrás:** deshacer los enlaces desde el panel. Para quitarlo todo: restaurar las funciones y, en la base,
  `drop table expense_duplicate_dismissals; alter table expenses drop column duplicate_of;` (y volver a crear
  `reconcile_personal_debts` de `20261029123048_daily_life_features.sql`).
- **Pruebas:** `supabase/functions/_shared/duplicate-expenses_test.ts` y `frontend/tests/duplicates-visual.mjs`. Sin comprobar
  con datos reales del banco.

## Tareas con plazo y duración

- Una tarea sin hora admite, además, un **plazo** (último día para hacerla, `tasks.due_on`) y una **duración** (5 a 480 minutos,
  `tasks.duration_minutes`); ninguno es obligatorio. Se apuntan en el panel («Plazo y duración (opcional)»), por chat y por Telegram
  («renovar el DNI antes del viernes, unos 45 minutos»).
- **Plazo:** en Inicio y en las sugerencias de tareas (`taskCandidate`), el aviso dice si el plazo vence hoy, mañana o ya venció, y la
  prioridad sube (vence hoy 55, mañana 50, vencido 70 más los días pasados, hasta 85). Sin plazo, todo sigue igual. La lista de
  tareas pendientes de la agenda de Telegram también lo enseña.
- **Duración:** el plan del día (panel y Telegram) propone en qué hueco libre cabe cada tarea con duración pendiente
  (`taskSlots`, `day-plan.ts`): las de plazo más cercano primero, cada una en el primer hueco donde entra y la siguiente a
  continuación, como mucho 5. Los huecos son los de siempre (entre 9:00 y 21:00, de una hora o más), así que una tarea más larga
  que todos ellos no sale. Es solo una propuesta: no escribe nada en el calendario.
- **Supuestos:** el plazo no puede ser anterior al día de la tarea; una tarea ya apuntada no se puede editar (como hasta ahora).
  El hueco que se propone para una tarea puede coincidir con el que se ofrece a un hábito: son opciones, no reservas.
- **Volver atrás:** restaurar las funciones y la web; las columnas se pueden dejar (`alter table tasks drop column due_on,
  drop column duration_minutes;` si se quieren quitar).
- **Pruebas:** `supabase/functions/_shared/task-deadlines_test.ts`, `life_test.ts`, `frontend/tests/life-ui.mjs` y
  `frontend/tests/plan-visual.mjs`.

## Favoritos con /rapido

- En Automatizaciones, «Favoritos de /rapido» (`quick-favorites.ts`, tabla `quick_favorites`): hasta 30 botones, cada uno un gasto
  (concepto, importe y categoría), una tarea o una nota que se repite. Se validan al crearlos con la misma lógica que al guardar.
- En Telegram, `/rapido` manda un botón por favorito. Pulsar uno **no guarda nada**: propone la operación como cualquier otra
  (`proposeOperation`, `operations.ts`) con Guardar, Corregir y Descartar, y al guardar sale «Deshacer». Así un toque sin querer no
  duplica un gasto, y dos pulsaciones de «Guardar» no lo repiten (`claim` ya lo impedía). La fecha de un gasto es la del toque.
- **Supuestos:** el favorito guarda la operación completa; cambiarlo es borrarlo y crearlo otra vez. En el chat del panel `/rapido`
  solo explica que son botones de Telegram. No entra en Groq: el favorito ya viene resuelto.
- **Volver atrás:** restaurar las funciones y la web; la tabla se puede dejar (`drop table quick_favorites;`).
- **Pruebas:** `supabase/functions/_shared/quick-favorites_test.ts` y `frontend/tests/favorites-visual.mjs`. Sin comprobar con el
  bot real de Telegram.

## F2 · Compras, cruces de datos y compromisos

- Migración `20261222230000_orders.sql`: `orders`, `shopping_history` e `interests` en `assistant_preferences`.
- Un pedido nunca crea un gasto: se une al cargo del banco si coinciden comercio e importe y no hay dudas entre varios. La
  devolución se cierra sola cuando llega el ingreso igual, o a mano.
- Avisos opcionales nuevos, todos apagados: fin del plazo de devolución (solo si se conoce) y reembolso que tarda 14 días,
  reposición (tres compras o más, intervalo mediano), cumpleaños con lo gastado el año anterior, un titular al día con un
  interés declarado, y peso con hábitos una vez al mes, sin decir que uno cause el otro.
- Un compromiso contado de pasada se propone como tarea. Rechazado, el mismo no se vuelve a proponer en 90 días.
- **Supuestos:** «comprado» es tachar de la lista (en el panel, el botón de marcar; el de la papelera no cuenta). El gasto en
  regalos se reconoce por el concepto («regalo» o el nombre). Los intereses se comparan en el servidor, sin mandarlos fuera.
- **Volver atrás:** restaurar funciones y panel; tablas y columna pueden quedarse. Los gastos no se tocan.
- **Pruebas:** `supabase/tests/orders_test.ts` y `frontend/tests/orders-visual.mjs`.

## G1 · Correo, solo si se elige

- Migración `20261222240000_email_and_patterns.sql`: `email_candidates`, `learned_patterns` y `email_types` (vacío: no se
  mira el correo).
- Se busca al pulsar el botón, solo los tipos marcados y los últimos 30 días. Se leen remitente, asunto y fecha, con el
  permiso de lectura que ya existía. Reglas fijas, sin modelo: el asunto es un dato y no puede dar órdenes.
- Todo se propone con su fuente y se puede corregir. Aceptar crea un pedido, un pago previsto, un evento o una tarea; una
  factura no crea un gasto, porque el cargo lo trae el banco.
- Se deduplica por mensaje y por referencia: varios correos del mismo pedido, o un reenvío, son una propuesta. Al descartar
  se borra el contenido y queda solo la clave.
- **Permiso:** se retira en Ajustes (desconectar Google). Con el permiso retirado se explica y se conserva lo ya propuesto.
- **Pendiente externo:** probarlo con el buzón real. En local se usa una bandeja inventada (`MailSource`).

## G2 · Memoria y costumbres

- La memoria sigue siendo lo que cuenta el usuario. Las costumbres van aparte y dicen si las dedujo o se las dijeron.
- Dos por ahora: el día de la compra y el de pesarse. Hacen falta cuatro veces en diez semanas y un 70 % en el mismo día.
- Apagado hasta activarlo. Lo deducido se pregunta y solo se guarda con un «sí». Se consulta, corrige y olvida en Memoria o
  por mensaje. Olvidar retira al momento lo sugerido y no vuelve a deducirlo en 90 días ni con datos anteriores.
- **Volver atrás de G1 y G2:** restaurar funciones y panel; las tablas pueden quedarse.
- **Pruebas:** `email-extraction_test.ts`, `supabase/tests/email_and_patterns_test.ts` y `frontend/tests/learning-visual.mjs`.

## H1 · Documentos y coche

- Migración `20261222250000_documents_and_vehicle.sql`: `documents` (nombre, tipo, fecha y antelación) y `vehicle_entries`.
- El aviso es el que elige el usuario (30 días si no dice nada, o ninguno). Al renovar, el anterior se retira.
- Cada anotación del coche se une a un gasto y solo a uno: el cargo del banco del mismo importe en los cinco días
  siguientes, si no hay dudas entre varios, o el que se crea al marcar «Lo pagué en efectivo». El coste mensual suma las
  anotaciones, no los gastos, así que nada se cuenta dos veces.
- El consumo va del primer repostaje con kilómetros al último: hay que apuntar los litros de los intermedios.
- **Supuestos:** un solo coche. No se guardan números de documento ni archivos.
- **Volver atrás:** restaurar funciones y panel; las tablas pueden quedarse.
- **Pruebas:** `supabase/tests/documents_test.ts` y `frontend/tests/documents-visual.mjs`.

## H2 · Espacios compartidos, desactivados

- Migración `20261222260000_shared_spaces.sql`: `shared_spaces`, `space_members`, `space_invitations`, `space_items`.
- Sin `SHARED_SPACES_ENABLED=true` en los secretos, el recurso no existe y la sección no sale en el menú.
- Una cuenta sin panel solo llega a `resource=spaces`. El permiso (crear, cambiar o solo mirar) se consulta en la base en
  cada petición, así que expulsar corta en el acto las sesiones abiertas y anula los enlaces sin usar.
- La invitación es un enlace de un solo uso, de 1 a 30 días y anulable. No se envía a nadie; en la base queda su huella.
  Va detrás de «#», que el navegador no manda al servidor.
- Quien entra no ve lo anterior salvo que se elija al invitar, y no paga gastos anteriores. Nada del espacio pasa por el
  chat, Telegram, Groq ni Finanzas.
- **Supuestos:** los gastos se reparten a partes iguales entre quienes pueden cambiar cosas.
- **Para activarlo:** la persona invitada necesita una cuenta de Supabase, y el registro abierto es justo lo que está
  pendiente de cerrar. Lo más seguro es crear su cuenta a mano desde Supabase.
- **Límite:** lo compartido no entra en la descarga ni en el borrado de datos personales, porque también es de otros. Se borra
  desde el propio espacio.
- **Volver atrás:** quitar el secreto.
- **Pruebas:** `supabase/tests/spaces_test.ts` levanta `panel-api` y prueba propietario, miembro, tercero y expulsado con la
  sesión abierta; `_shared/spaces_test.ts` y `frontend/tests/spaces-visual.mjs`.

## Cierre

**Resultados de la última ejecución completa:** 435 pruebas de lógica, 79 contra la base local, 26 de Node, 43 visuales,
`test:life`, tipos y compilación, todo bien. `npm run test:ui` sigue fallando en el mismo punto que antes de empezar
(espera `notes: ''`). Instalación desde cero y actualización con datos ficticios, comprobadas.

**Sin comprobar fuera de local:** cómo clasifica el modelo real las frases nuevas, el correo real, el banco, los envíos reales de
Telegram y un lector de fotos. Las instrucciones que van a Groq en cada mensaje han pasado de unos 8.900 a 14.300
caracteres: con la cuota gratuita se llegará antes al límite por minuto y se usará más el respaldo, que es de pago.
Para suavizarlo, `buildIntentPrompt` pone la hora de Madrid en la última línea (antes iba en la segunda): Groq reutiliza
el principio idéntico de las peticiones recientes (prompt caching, `openai/gpt-oss-120b`, caché de unas 2 horas) y esos tokens no
cuentan para el límite por minuto. Las categorías de gasto se dicen una vez en lugar de cuatro. No hay forma de comprobar
los aciertos de la caché desde el código; se ve en el campo `usage.prompt_tokens_details.cached_tokens` de las respuestas de Groq.

**Publicación:** la integración de Supabase con GitHub no aplicó nada en las dos horas siguientes a la fusión, así que las
migraciones `20261222170000` a `20261222260000` y las funciones se pusieron a mano, desde el commit fusionado. Falta encender
en Automatizaciones los temas que se quieran.

**Decisiones del usuario**

| Decisión | Recomendación | Alternativa |
|---|---|---|
| Lector de fotos | Dejarlo apagado hasta elegir proveedor y aceptar que vea los tickets | Escribir los datos a mano, como ahora |
| Buscar solo en el correo | Seguir con el botón | Una tarea diaria, que hoy no existe |
| Espacios compartidos | Apagados hasta cerrar el registro abierto y tener con quién usarlos | Activarlos creando la cuenta a mano |
| Gasto dicho por chat que luego trae el banco | Revisar las parejas en Finanzas («Gastos apuntados dos veces»); decide el usuario | Contar por chat solo lo pagado en efectivo |

**Siguiente tarea:** probar cada función nueva con mensajes reales. Prueba de partida: `deno task test`.
