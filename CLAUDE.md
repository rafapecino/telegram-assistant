# CLAUDE.md

Guía para trabajar en este repositorio. Qué hace cada función y cómo se instala está en `README.md`. Este fichero
recoge cómo está montado, cómo se prueba y despliega, las reglas que no se rompen y las trampas ya conocidas.

## Qué es

Asistente personal de **un solo usuario**: un bot de Telegram y un panel web (`frontend/`) que comparten datos y
lógica. El backend son Edge Functions de Supabase (Deno) con Postgres y `pg_cron`. Groq interpreta los mensajes en
lenguaje natural y transcribe las notas de voz. Todo el producto, el código, los comentarios y los textos de
interfaz están en español de España.

- Producción web: https://telegram-assistant-preview.vercel.app (Vercel compila `frontend/` al fusionar en `main`).
- Proyecto Supabase: `znzyzstvfqsrilhzyqub`.
- Repositorio **público**: nunca subas datos personales, correos, claves ni capturas con datos reales.

## Cómo trabajar aquí

- Responde y escribe en español, directo y sin relleno. Lo importante primero.
- Para tareas de más de un paso, presenta antes el plan con cómo se verificará cada paso.
- Si algo es ambiguo, haz una sola pregunta concreta. Si hay una opción mejor o más simple, dilo antes de hacerlo.
- Cambia solo lo necesario: sin funciones «por si acaso» ni refactorizar lo que no está roto. Respeta el estilo de
  cada fichero. Limpia lo que tus cambios dejen huérfano, pero no borres código muerto que ya existía: menciónalo.
- **Publica sin preguntar** (lo pidió el usuario el 22 de diciembre de 2026): cuando las pruebas pasen, fusiona en
  `main` (publica la web) y despliega las funciones, y cuenta después qué has publicado. Desde el 23 de diciembre de 2026
  tampoco hace falta confirmación para Supabase (migraciones, funciones, consultas y ajustes). **Pregunta antes**
  solo lo crítico: lo que borre datos sin vuelta atrás, debilite la seguridad o cueste dinero.
- Prueba siempre con datos ficticios. No leas datos personales de la base de datos: para comprobaciones, usa
  recuentos o la configuración.
- Varias sesiones trabajan a la vez sobre `main`. Antes de empezar, `git fetch origin main` y crea la rama desde ahí.
  Antes de desplegar, comprueba qué versión está en producción.

## Mapa del repositorio

```
supabase/
  migrations/          esquema, RLS, secretos internos y pg_cron (prefijo de fecha AAAAMMDDhhmmss)
  config.toml          verify_jwt = false en todas las funciones (cada una se autentica sola)
  functions/
    telegram-webhook/  mensajes y botones de Telegram (comprueba el secret_token del webhook)
    panel-api/         única puerta del panel web a los datos (sesión, lista de acceso, límites)
    scheduled-jobs/    tareas de pg_cron; exige la cabecera x-internal-secret
    bank-callback/     vuelta de Enable Banking tras autorizar el banco
    google-callback/   vuelta de Google OAuth (Calendar y Gmail de solo lectura)
    _shared/           un módulo por funcionalidad + su *_test.ts, y utilidades comunes
frontend/              React 19 + Vite + TypeScript; casi toda la interfaz está en src/App.tsx
  src/navigation.ts    rutas ?section=… y vuelta a Inicio tras 30 min fuera
  src/LifePanels.tsx   tareas sin hora, deudas, objetivos, repaso semanal, pedidos
  src/ExperiencePanels.tsx  notas, deshacer borrados, frescura de datos, propuestas editables del chat
  src/CloudSky.tsx     cielo animado de fondo (WebGL), componente de OriginKit con cambios propios
  src/festive.ts       qué lleva cada día señalado; festive-scene.ts dibuja la escena y FestiveDecor.tsx la monta
  src/sky.ts           franja del cielo (día, tarde o noche) según la hora de Madrid y sus colores
  vercel.json          CSP y cabeceras de seguridad
  tests/               pruebas Node (node --test) y de interfaz con jsdom
```

### Flujo de un mensaje (Telegram y chat del panel)

0. En Telegram, un mensaje de texto reenviado (`forwarded.ts`) se guarda como nota sin llegar a los pasos siguientes ni a Groq.
1. `commands.ts` resuelve los comandos (`/conectar_banco`…).
2. `message-intent.ts` pide a Groq que clasifique el mensaje. `buildIntentPrompt` junta el `*_INTENT_FORMAT` de cada
   módulo y `parseMessageIntent` delega la validación en el `parse…Request` de ese módulo. Lo que cambia con cada
   petición (la hora) va al final del prompt, para que Groq pueda reutilizar el principio (prompt caching); un tope en
   `message-intent_test.ts` avisa si el prompt crece.
3. `assistant.ts` (`replyToText`) responde a finanzas y recordatorios; `personal-replies.ts` (`replyToPersonalIntent`),
   al resto. Lo que no es ninguna funcionalidad lo contesta `answerGeneralQuestion`, una conversación normal que nunca
   ve datos del usuario.
4. El chat del panel (`panel-chat.ts`) guarda la conversación en `chat_messages`; Telegram no la guarda.
   Cada mensaje que escribe el panel lleva un `request_id` (UUID) que se guarda con el turno del usuario: si la respuesta se
   pierde y el panel reintenta con el mismo identificador, `replyToChat` devuelve la respuesta ya guardada en vez de repetir la
   acción. El panel (`chat-outgoing.ts`) conserva en `sessionStorage` lo no confirmado y lo enseña con «Reintentar». Queda un hueco: si
   la acción se hizo y falló el guardado de la conversación, el reintento la repite.
5. Un «sí» o un «no» sueltos contestan la última pregunta de sí o no pendiente (`chat-questions.ts`), sin llamar a Groq.
6. Las respuestas cortas de una línea a las acciones pasan por `withPersonalTone` (`personal-tone.ts`), que les da el
   tono del asistente. Si la reescritura pierde algún dato (texto entre comillas, números, días, meses o enlaces), se
   manda la original. La conversación general, los informes de varias líneas y las respuestas con botones no pasan.
7. En el panel, si `isDraftCandidate` (`experience.ts`) ve que el mensaje crea algo, primero se pide `chat_draft`. La
   propuesta se muestra en la conversación como pregunta de sí o no (`ProposalConfirm`) y solo se guarda al confirmar,
   con el mismo endpoint que los formularios. «Corregir» abre `ProposalEditor`.
8. Los botones de resumen del chat del Inicio (mañana, esta semana, próxima semana, huecos libres y pendientes) mandan
   `{shortcut}` en vez de texto: `planning.ts` monta la respuesta con los datos guardados, sin pasar por Groq.

**Para añadir una funcionalidad:** crea `_shared/<nombre>.ts` con su `…_INTENT_FORMAT`, su tipo de petición, su
`parse…` y su `replyTo…`. Regístrala en `message-intent.ts` (tipo, prompt y parse) y en `personal-replies.ts`, añade
la capacidad a `CAPABILITIES` en `assistant.ts` y escribe su `*_test.ts`. Si debe ejecutarse sola, añádela a
`scheduled-jobs/index.ts`.

### Piezas comunes de las funciones proactivas

El detalle, los supuestos y cómo volver atrás de cada función están en `docs/assistant-progress.md`.

- **Tablas nuevas:** llevan `owner_id`. Se leen y escriben con `owned.ts` y se validan con `fields.ts`. En el panel el dueño es
  `user.id`; en Telegram y en las tareas, `loadOwnerId`. `buildContext` (`home.ts`) junta `{db, ownerId, now, today}`.
- **Recursos del panel:** se registran en `panel-modules.ts` (`MODULE_READS` y `MODULE_WRITES`), no en `panel-api/index.ts`.
  Una tabla nueva se añade también a `DATA_CATEGORIES` (`personal-data.ts`).
- **Gastos apuntados dos veces:** `expenses.duplicate_of` enlaza un gasto apuntado a mano (`manual|…`, `op|…`) con el cargo del banco;
  el enlazado no cuenta en ningún total. Toda lectura nueva de `expenses` que sume o liste debe llevar `.is("duplicate_of", null)`
  (o pasar por `loadMovementsSince`, que ya lo hace). Lo decide el usuario en Finanzas (`duplicate-expenses.ts`); nada se enlaza solo.
- **Categorías de gasto:** lo que el usuario corrige en Movimientos se recuerda por comercio (`merchant-categories.ts`, clave `merchantKey`) y
  manda sobre Groq en la importación del banco.
- **Mensajes automáticos:** pasan por `deliveries.ts`, que evita repetirlos aunque dos tareas coincidan.
- **Sugerencias:** cada 10 minutos `suggestion-engine.ts` recorre `SUGGESTION_SOURCES`. Lo que un generador deja de devolver se
  retira de Telegram. Todos los temas nacen apagados; máximo 2 al día y silencio de 22:00 a 8:00 (`preferences.ts`).
- **Varias cosas en un mensaje:** `operations.ts` las guarda juntas y se deshacen juntas.
- **Dinero, fechas y condiciones** se calculan en código, nunca con el modelo.
- **Espacios compartidos** (`spaces.ts`): apagados sin `SHARED_SPACES_ENABLED`. Es lo único de `panel-api` que atiende a una cuenta
  fuera de `panel_users`: no añadas nada personal a ese camino.

### panel-api

- Lectura: `GET ?resource=…` pasa por `readResource`; un recurso desconocido devuelve 404. `resource=dashboard` agrupa
  en una sola petición todo lo del arranque (`DASHBOARD_RESOURCES`), porque una petición por recurso provocaba
  errores 429 de Supabase.
- Escritura: `POST` y `DELETE` con el cuerpo validado en el servidor. Borrar datos personales exige `confirm=BORRAR`.
- Para cada petición: CORS limitado a producción, previsualizaciones de Vercel y `localhost` → sesión de Supabase Auth
  → si tiene un factor TOTP verificado, el token debe ser `aal2` (`second-step.ts`; si no, 401 y la interfaz cierra la sesión)
  → el usuario debe estar en `panel_users` y ser la única fila (si hubiera más, responde 409) → límite de peticiones.
- Límites: 300 peticiones por minuto en general y 10 por minuto en las que gastan cuota externa (chat, transcripción,
  saludo, precios). Se cuentan con la RPC `count_panel_request`.

### Tareas programadas

`pg_cron` llama cada minuto a `reminders` (recordatorios, aviso de las reuniones de Outlook 15 minutos antes, hábitos a su
hora o a las 21:00 y, cada 10 minutos, sugerencias) y cada hora a `hourly`. Las horas se comprueban en hora de Madrid dentro de
la función (`madridClock`), así el cambio de horario no las desplaza:

| Hora (Madrid) | Tarea |
|---|---|
| 8:00 | Consulta de AEMET (se guarda en `weather_alerts`) y resumen de la mañana, que incluye los avisos; importación del banco, presupuestos y conciliación de deudas; saldo de la cuenta (`bank_balances`) |
| 10:00 | Vigilancia de precios (SerpApi) |
| 14:00 | Nueva consulta de AEMET y mensaje con los avisos, si los hay; saldo de la cuenta |
| 20:00 | Saldo de la cuenta (el banco limita a unas 4 las consultas diarias sin el usuario delante) |
| Domingo 19:00 | Importación del banco y repaso semanal (`weekly-review.ts`), que se puede quitar en Automatizaciones |

A mano: `select private.call_scheduled_job('<tarea>');` (ver `README.md`).

## Comandos

```bash
# Backend (Deno): pruebas de _shared/
deno task test
supabase/tests/local-db.sh start && deno task test:db   # contra Postgres y PostgREST locales (concurrencia, dueños, permisos)
deno fmt supabase/functions        # ancho de línea 120 (deno.json)
deno lint

# Frontend
cd frontend && npm ci
npm test            # node --test tests/*.test.mjs (Node ≥ 22.18)
npm run test:ui     # interfaz con jsdom y datos ficticios
npm run test:life   # tareas, deudas y objetivos
npm run test:visual # panel en Chromium con el backend simulado (Playwright del entorno)
npm run build       # tsc --noEmit + vite build
```

Si `deno` no está instalado, descarga el binario oficial de GitHub (`denoland/deno`, `deno-x86_64-unknown-linux-gnu.zip`).
Algunos ficheros ya no cumplen `deno fmt` (`calendar.ts`); no los reformatees enteros si no los estás cambiando.

**Integración continua:** `.github/workflows/tests.yml` lanza en cada PR y en cada fusión en `main` `deno task test` y, en
`frontend/`, `build`, `test`, `test:ui`, `test:life` y `test:visual` (Actions es gratis en repositorios públicos). No ejecuta
`test:db` (falta PostgREST en el runner), `deno lint` (319 avisos previos) ni `deno fmt`. Es un repositorio público: el
workflow usa `pull_request` (nunca `pull_request_target`), `contents: read`, ningún secreto y acciones fijadas por commit;
si lo tocas, no rompas nada de eso. Playwright se instala allí aparte (`npm install --no-save`) porque no es dependencia del
panel; si cambias su versión en local, cambia también la del workflow.

## Despliegue

- **Web:** fusionar en `main` despliega Vercel solo. Para comprobarlo, compila `main` en local y compara el nombre de
  `assets/index-*.js` y `assets/index-*.css` con el HTML publicado.
  Si a los 5 minutos el commit fusionado no tiene ningún estado de Vercel (`commits/<SHA>/status`), Vercel no recibió el aviso
  (pasó el 23 de diciembre de 2026): la siguiente fusión en `main` publica también lo pendiente.
- **Integración de Supabase con GitHub:** debería aplicar las migraciones pendientes y desplegar las funciones de
  `config.toml` con cada fusión en `main`, pero el 22 de diciembre de 2026 no hizo nada con la primera.
  Comprueba después las migraciones y las versiones de las
  funciones, y pon a mano lo que falte: primero las migraciones, enseguida, porque el panel se publica en un minuto.
- **Edge Functions a mano:** `supabase functions deploy <función>` o, desde Claude, la herramienta MCP de despliegue con
  `verify_jwt: false`, desplegando desde el commit ya fusionado. Por MCP se sube un `index.ts` que solo importa el
  código de ese commit (`import "https://raw.githubusercontent.com/rafapecino/telegram-assistant/<SHA>/supabase/functions/<función>/index.ts";`),
  junto con un `deno.json` (`{"compilerOptions":{"strict":true},"imports":{}}`) e `import_map_path: "deno.json"`. Sin
  ellos, Supabase falla con «import map path does not exist». Despliega `panel-api` antes que la interfaz que lo
  usa. Tras desplegar, una petición sin credenciales a cada función debe responder 401; los callbacks sin parámetros,
  400.
- **Migraciones:** fichero nuevo en `supabase/migrations/`. No uses `apply_migration` por MCP: la registra con otro
  número y la integración falla al no encontrar ese fichero en el repositorio. A mano, con `execute_sql`: en una sola
  transacción, el SQL del fichero y su fila (`version`, `name`, `statements`) en `supabase_migrations.schema_migrations`. Toda tabla
  nueva lleva `enable row level security`, ninguna política y `revoke all … from anon, authenticated`. Después,
  revisa los avisos de seguridad de Supabase.
- **Secretos:** Supabase → Edge Functions → Secrets. La lista está en `README.md`, más `SERPAPI_API_KEY` y, opcional,
  `COINGECKO_API_KEY` (no está puesta: el usuario no quiere un plan de pago). No pongas `SUPABASE_SECRET_KEYS` ni otro
  secreto en variables `VITE_`.

## Reglas de seguridad que no se rompen

- El navegador nunca accede a las tablas: RLS activo sin políticas y sin permisos para `anon` ni `authenticated`.
  Todo pasa por `panel-api`, que usa la clave secreta solo en el servidor.
- Al usuario solo le llegan los mensajes de `UserFacingError`; cualquier otro error se registra y se responde genérico.
- Lo que llega del navegador o de Groq se valida en el servidor; los formatos que devuelve Groq son una propuesta.
- Si el panel empieza a usar otro dominio (API, fuente, imagen), añádelo a la CSP de `frontend/vercel.json`.
- Groq recibe mensajes, notas de voz, descripciones de gastos y la memoria; si cae, lo mismo (menos la voz) va a OpenRouter. A Google solo se le piden metadatos de
  correo (remitente, asunto y fecha), nunca el cuerpo. Antes de enviar datos nuevos a un tercero, pregunta y
  documéntalo en «Datos que salen de Supabase» del README y en la tarjeta «Qué datos salen a servicios externos» de Ajustes (`SettingsSection`).
- Nunca envíes el correo del usuario a servicios ajenos.

## Convenciones de código

- Comentarios en español que explican el porqué, no el qué. Nombres descriptivos y booleanos con prefijo
  (`isLoading`, `hasError`).
- No silencies errores: falla con un mensaje que explique el problema real.
- Lo que llega por Telegram como error pasa por `describeError` (`errors.ts`): traduce los errores técnicos (tiempo
  agotado, conexión, JSON, base de datos) y de una URL solo da el servidor. Los fallos de las tareas automáticas
  llevan el nombre de la parte que falló (`TASK_LABELS` en `scheduled-jobs`).
- Fechas y horas siempre en Europe/Madrid con los helpers de `madrid-time.ts` (`madridClock`, `madridLocalToUtc`,
  `addDaysToDate`). No uses `new Date().toISOString().slice(0, 10)` para «hoy».
- Pruebas del backend: `fakeDb` (también admite `rpc`) y `withFakeFetch` de `_shared/testing.ts`; nunca servicios reales.
- Pruebas visuales del panel: Playwright con el backend simulado (`page.route`) y datos inventados. Chromium ya está
  instalado: no ejecutes `playwright install`.

## Servicios externos

| Servicio | Uso | A tener en cuenta |
|---|---|---|
| Groq | `openai/gpt-oss-120b` (intenciones y chat), `whisper-large-v3-turbo` (voz) | `askGroqForJson` devuelve JSON sin validar. Con 429, 413, 5xx, límite de gasto (400 `blocked_api_access`) o sin respuesta en 15 s salta al respaldo. Una respuesta vacía, un JSON roto o `json_validate_failed` se repite una vez a Groq y, si vuelve a fallar, va al respaldo (sin repetirlo allí): como mucho 3 llamadas por petición |
| OpenRouter | Respaldo de Groq para el chat (`FALLBACK_LLM_API_KEY`), mismo modelo | Pide `data_collection: "deny"`. Sin la clave no hay respaldo. La voz no tiene respaldo |
| Enable Banking | Movimientos del banco | El permiso caduca; se renueva con `/conectar_banco`. `bankConsentNotices` avisa 7 días antes (tema `explicit`: no lo calla ningún modo) |
| Outlook (ICS) | Calendario del trabajo, solo lectura (`outlook.ts`) | Enlace publicado en `OUTLOOK_CALENDAR_ICS_URL`; sin él, todo sigue solo con Google. Se lee cada minuto para los avisos: antes de convertir zonas horarias se descarta por fecha local, porque el ICS trae todo el histórico. Si falla, se reintenta en el acto; si vuelve a fallar, el error llega por Telegram como mucho una vez por hora |
| Google OAuth | Calendar (lectura y escritura) y Gmail (solo lectura) | La app de OAuth debe estar «En producción» o el acceso caduca a los 7 días |
| Open-Meteo | Previsión del tiempo | Da 503 a las horas en punto; hay reintentos |
| AEMET | Avisos meteorológicos de Madrid | Clave gratuita con límite por minuto y por día: se consulta solo a las 8:00 y a las 14:00. Solo cuentan las zonas de `MY_ZONES` (`aemet.ts`): 722802 Metropolitana y Henares (Madrid capital) y 722803 Sur, Vegas y Oeste (Villanueva de la Cañada) |
| EMT Madrid | Autobuses | Usuario y contraseña de MobilityLabs |
| CRTM | Interurbanos 627 y N907 (`crtm.ts`) | Tiempo real con el servicio de los widgets de crtm.es: no es API pública, puede cambiar. Si falla, horario de `crtm-schedules.json`, que se regenera con `scripts/crtm-schedules.ts` cuando el CRTM publique otro GTFS |
| SerpApi | Comparador y vigilancia de precios | 250 búsquedas al mes; se reservan 15 para la vigilancia. Cada aviso pide además el enlace directo de cada opción (`google_immersive_product`, una búsqueda por opción) |
| Yahoo Finance | Índices y acciones | Sin API oficial; usar `range=1d` para el cambio diario |
| CoinGecko | Criptomonedas | Da 429 a menudo; se usa la última cotización buena (menos de 60 min) |
| Frankfurter | Divisas | La URL buena es `api.frankfurter.dev/v1` (la antigua redirige) |
| Wikimedia | Curiosidad del día | Endpoint `onthisday/events` (`selected` da 429) |
| RSS de medios | Noticias | Lista en `news.ts`; el de RTVE se quitó por estar desactualizado. La noticia del Inicio (`pickTopStory`) es la que cuentan más medios de los temas `ia` y `tecnologia` en 24 horas, comparando titulares, sin Groq |

## Trampas conocidas

- `Intl.NumberFormat` en euros pone un espacio duro (` `) antes de «€»: tenlo en cuenta en las expectativas de
  las pruebas.
- Las cachés a nivel de módulo (cotizaciones, noticias, curiosidad) se comparten entre pruebas: usa símbolos o fechas
  distintos en cada una.
- Las respuestas falsas de Telegram en las pruebas deben incluir `result` (`sendTelegramMessage` devuelve
  `message_id`).
- `showModal()` mueve el foco al primer botón del diálogo: para enfocar un campo, hazlo con una referencia después
  de abrirlo.
- Un evento creado por chat a las 00:00 se guarda como «todo el día» (el modelo pone medianoche cuando no se dijo hora).
- El tiempo del Inicio busca los nombres «Stratesys» y «Villanueva de la Cañada» escritos en `home-weather.ts`: si
  cambia `WEATHER_CITY`, mostrará «Previsión no disponible».
- Errores de renderizado: `SectionErrorBoundary` (`SectionErrorBoundary.tsx`) envuelve el contenido de la sección en `App.tsx`. Si un
  dato con forma inesperada lanza al pintar, sale un aviso con «Reintentar» (que vuelve a pedir los datos) y el menú y el resto siguen
  vivos; el error queda en la consola. Recibe una función como hijo (`{()=><>…</>}`) y no JSX suelto: el JSX se calcula en el render de
  `App`, antes de que exista la barrera, y un dato roto la saltaría. Quedan fuera la cabecera, el menú y los diálogos (`SearchDialog`,
  `AddDialog`): un fallo ahí sigue dejando la página en blanco.
- En un recurso nuevo del panel, piensa si debe ir en `dashboard` o pedirse al abrir su sección (Ajustes consulta a
  Google, por eso va aparte).
- Precios: Google Shopping mezcla alquileres (Rentik, Grover) cuyo precio es la cuota de un mes. Se descartan con
  `RENTAL` en `prices.ts`. La ficha de Google Shopping (`product_link`) se abre vacía en el móvil: se enlaza a la
  búsqueda del producto. El aviso diario da la mejor opción nueva y la mejor de segunda mano.
- GTFS del CRTM: `calendar.txt` marca casi todos los viajes como diarios. El tipo de día real va al principio de
  `trip_short_name` («lv» laborables, «sdf» sábados, domingos y festivos); `scripts/crtm-schedules.ts` lo guarda como
  `dayType`. En Moncloa el 627 sale del intercambiador (06002) y el N907 de la calle Princesa (2419).
  El GTFS junta las dos noches del N907: `NIGHT_DEPARTURES` en `crtm.ts` las separa según el horario oficial. El GTFS
  no trae el horario de verano (16 de julio a 31 de agosto). En el panel se enseñan las imágenes oficiales
  (`frontend/public/horarios/`); si el CRTM cambia el horario, hay que sustituirlas.
- AEMET: consultarla cada hora y en cada visita al panel agotaba la clave (respondía «estado 429» con HTTP 200, y
  cada fallo mandaba un «Ha fallado la tarea» por Telegram). Ahora `refreshWeatherAlerts` guarda la foto en
  `weather_alerts` a las 8:00 y a las 14:00, y el panel y el resumen la leen con `loadStoredAlerts`. Con un 429 se
  espera un minuto y se reintenta una vez. AEMET publica un aviso CAP por zona y otro con cada actualización:
  `mergeAlerts` los junta por fenómeno, nivel y zona. La tabla `weather_alerts_sent` ya no se usa.
- Aviso previo de los recordatorios: `advance_minutes` es 0 (sin aviso previo), 30 o 1440; sin elegir, lo decide
  `suggestAdvanceMinutes`. Con 0 no se crea `advance_at`. En el panel, ojo con `value||…`: un 0 se perdería.
- Cielo de fondo: `SkyBackground` (`App.tsx`) pinta `CloudSky` fijo detrás de la zona de contenido, con los colores de
  `SKY_PRESETS` (día de 7:00 a 17:00, tarde de 17:00 a 20:00, noche el resto). `CloudSky.tsx` viene de OriginKit
  (`bunx --bun originkit@latest add cloud-sky`, pide cuenta) con dos cambios: sin `"use client"` y con las props
  `maxPixelRatio` y `maxFps`. Volver a descargarlo con el CLI los borra. En el móvil (hasta 850 px o táctil) se
  dibuja a resolución 1 y a 30 fps, unas 8 veces menos trabajo de GPU; en escritorio, a 2x y 60 fps. Siempre se
  mueve, también con «reducir movimiento»: lo pidió así el usuario. El componente trae `minWidth: 1200` y
  `minHeight: 800`, que se anulan con `style`. `.sky-background` empieza en `left: 244px` (el ancho del menú
  lateral) y en el móvil en 0. Los textos que quedan sobre el cielo (título, subtítulo, «Panel actualizado» y pie)
  van en blanco con sombra; las tarjetas siguen blancas.
- Emojis (`Emoji.tsx`): en iPhone, iPad y Mac se pintan los del sistema (los de Apple); en los demás, los 3D de Microsoft
  (Fluent Emoji, licencia MIT) de `frontend/public/emoji/`. Un emoji nuevo en el panel necesita su imagen ahí (paquete
  `@lobehub/fluent-emoji-3d`, a 96 px): `emoji.test.mjs` avisa si falta. No subas los de Apple: tienen derechos de autor.
  El menú lateral y los botones de acción llevan iconos de línea; en el menú, el usuario no quiere emojis.
- Días señalados en el panel: `festive.ts` dice qué lleva cada fecha y `festive-scene.ts` dibuja la escena en un lienzo entre
  el cielo y las tarjetas (nieve y trineo, Reyes, bruja, perfil de Madrid…), con dibujos propios y sin librerías. Las fechas
  van aparte de `special-days.ts`, porque aquí hay temporadas (Navidad, del 20 al 30 de diciembre) y Semana Santa se calcula. El usuario no
  quiere emoticonos aquí. Las figuras andan por el borde de la primera tarjeta (`stage.ground`). Como el cielo, la escena
  se mueve también con «reducir movimiento»; las luces y la nieve de las tarjetas no. Para añadir una: `SCENES` y `FIXED`.
  Las estaciones y la fase de la luna se calculan en `astronomy.ts` (contrastado hasta 2040); la luna sale de noche y se suma a
  la escena del día. En un día normal el cielo sigue el tiempo de Madrid (`current_weather`, que `App.tsx` pide cada cuarto de
  hora; si falla, queda el cielo de siempre). Una fiesta manda sobre el tiempo; con el cielo cubierto no se ven la luna llena ni
  las estrellas fugaces. Los relámpagos son un solo destello suave: no los hagas parpadear, por la epilepsia fotosensible.
- Menú lateral en el móvil: se abre como un diálogo. `trapFocus` (`focus-trap.ts`) mete el foco, lo retiene y lo devuelve al botón; el resto de la página queda `inert`. Un elemento nuevo dentro del menú entra solo en el ciclo del tabulador. La lupa del móvil está ahí, junto a la X: el usuario no la quiere en la cabecera.
- Avatar del asistente (`ChatAvatar`, `FestiveDecor.tsx`): sin recorte circular, porque el pico del bocadillo (abajo a la izquierda) quedaba cortado. En Navidad
  (gorro `santa`) usa `chatbot-logo-navidad.png`, la mascota con el gorro ya dibujado; el resto de gorros siguen siendo SVG encima de la imagen normal.
- Finanzas en el móvil: `MobileFold` (`App.tsx`) pliega «Tabaco y energéticas» y «Buscar movimientos» hasta 850 px; en escritorio no añade envoltorio. «Saldo en cuenta» es lo que dice el banco ahora; «Balance de caja» es ingresos − gastos del periodo elegido.
- Menú lateral: tres secciones fijas (`MAIN_SECTIONS`: Inicio, Agenda y Finanzas; el usuario lo quiere así de corto) y el
  resto en `NAV_GROUPS`, plegados y de uno en uno: Personal (recordatorios, hábitos, cumpleaños, peso, notas, objetivos,
  documentos y coche), Compras (lista de la compra, que apenas usa, pedidos, precios), Información (tiempo, transporte,
  noticias, mercados, palabra del día) y Asistente (memoria, automatizaciones, compartido, ajustes). Cerrado, el menú cabe sin desplazarse en
  un móvil de 667 px de alto y en un portátil de 720. Una sección nueva va en un grupo.
  En escritorio se oculta con el botón de la cabecera o con Ctrl+B (`sidebar.ts`; la elección se guarda en `localStorage`,
  `sidebar-hidden`): el menú se desliza con `margin-left` y `.sky-background` pasa a `left: 0` sin animarse. Al desplegar un grupo,
  `scrollToReveal` mueve el menú lo mínimo (antes saltaba al grupo y cortaba lo de arriba). Por debajo de 860 px de alto el menú se
  compacta y sus bordes se difuminan con `animation-timeline: scroll()`. Si cambias el ancho del menú, cámbialo en `margin-left` y en `left`.
- Animaciones: solo CSS, al final de `styles.css`, con `transform` y `opacity`. El desplazamiento sale de `--rise` y el
  hundido al pulsar de `--press`: «reducir movimiento» los anula y quedan los fundidos. No animes `.chat-row`: el chat
  mide la fila para colocarse. En el móvil la barra superior es transparente y `is-scrolled` la oscurece y enseña el
  título; solo la confirmación general flota (`.notice.is-toast`), porque los demás `.notice` no se borran solos.
- Días señalados y festivos de Madrid capital: `special-days.ts`, que `listAllEvents` junta con los eventos (panel,
  Telegram y resumen de la mañana); no se escriben en Google Calendar. Los festivos llegan hasta 2027: cada diciembre,
  cuando el BOCM publique los del año siguiente, hay que añadirlos a `HOLIDAYS`, y Semana Santa y los traslados a
  `MOVABLE_DAYS`.
- Frase con gracia (`inventFunnyLine`, en `memory.ts`): título del Inicio y comienzo del resumen de la mañana. A Groq le
  llegan la memoria, la fecha y los días señalados, nunca la agenda. Si falla, salen `contextualGreeting` y «Resumen de
  hoy». La tesis (ya terminada) y el café (no le gusta) están vetados: `BANNED_TOPICS`.
- Título del Inicio: no se pinta hasta saber la frase (`isGreetingSettled`) y tener la primera carga del panel (por los cumpleaños), y
  mientras tanto sale `GreetingPlaceholder` (un cursor parpadeando). La frase se pide una vez por sesión (no por token, que se renueva cada hora) y, si Groq
  tarda más de `GREETING_PATIENCE_MS` (4 s) o falla, se queda el saludo fijo y una respuesta tardía se ignora: el título nunca cambia
  después de salir. Al salir se escribe letra a letra (`TypedTitle`, ~1 s) solo la primera vez de la sesión: la frase entera está ya en la
  página y lo no escrito va con `opacity:0` (nada se mueve y los lectores de pantalla la leen completa); con «reducir movimiento» sale de
  golpe. No lo cambies a `visibility:hidden` ni a recortar el texto: el título cambiaría de alto al escribir. La pantalla de arranque (`BootSplash`) tiene su HTML también en `index.html`, con las mismas clases.
- Un recordatorio que se repite y cuya primera vez ya ha pasado hoy empieza la siguiente vez que toca. Uno sin
  repetición con fecha pasada se rechaza.
- Borrados con «Deshacer» (`useUndoQueue`, `ExperiencePanels.tsx`): esperan 8 s en el navegador. Al recargar, ocultar la página o salir de la
  sección se envían en el acto (`flush`), y `api` usa `keepalive` en los `DELETE` para que el navegador no los cancele al descargar la página.
- Buscador global (`search.ts`): `ilike` distingue tildes y eñes, así que se busca con `imatch` y `accentInsensitivePattern`. Los recordatorios
  ya enviados (`sent_at`) no salen, porque su sección no los muestra.
- Las fechas de cumpleaños se validan con `birthdayDateProblem` (`birthdays.ts`), en el chat y en el panel: ni año futuro ni 29 de febrero de
  un año no bisiesto.
- En las sesiones remotas de Claude, `git fetch origin main` puede no actualizar `origin/main`: usa
  `git fetch origin +main:refs/remotes/origin/main`. La API de GitHub da a veces 502 o «Merge already in progress»:
  comprueba el estado del PR y reintenta, no abras otro.

## Pendiente

Ajustes de Supabase que debe hacer el usuario a mano:
- Desactivar «Allow new users to sign up»: sigue activo; hay una sola cuenta y la lista de acceso la protege.
- Activar la protección contra contraseñas filtradas (requiere el plan Pro).

Hallazgos de la auditoría de UX, accesibilidad y seguridad del 29 de octubre de 2026 que siguen abiertos, por
prioridad:
1. Las sesiones abiertas no se pueden listar (Supabase no lo permite desde el cliente): solo se cierran las demás. La verificación en dos pasos está hecha (Ajustes → Seguridad), pero el usuario no quiere activarla (25 de diciembre de 2026): no se la propongas.
