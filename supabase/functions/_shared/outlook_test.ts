import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import { CalendarNotConnectedError } from "./calendar.ts";
import { listAllEvents, meetingsToAlert, parseOutlookEvents, sendMeetingAlerts } from "./outlook.ts";
import { fakeDb, TELEGRAM_ENV, withFakeFetch } from "./testing.ts";

// La cuenta del panel, y una reserva de aviso que siempre se consigue.
const { db } = fakeDb((query) =>
  query[0] === 'from("panel_users")'
    ? { data: [{ user_id: "cuenta-de-prueba" }], error: null }
    : { data: null, error: null }
);

const ICS_ENV = { OUTLOOK_CALENDAR_ICS_URL: "https://outlook.example.com/calendario.ics" };

// Como lo publica Exchange: zona de Windows definida en el propio fichero, una serie con un día quitado, otro movido
// y otro cancelado, una reunión suelta y un evento de todo el día. Datos inventados.
const ICS = `BEGIN:VCALENDAR
METHOD:PUBLISH
PRODID:Microsoft Exchange Server 2010
VERSION:2.0
BEGIN:VTIMEZONE
TZID:Romance Standard Time
BEGIN:STANDARD
DTSTART:16010101T030000
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:serie-1
SUMMARY:Daily del equipo
DTSTART;TZID=Romance Standard Time:20261102T093000
DTEND;TZID=Romance Standard Time:20261102T094500
RRULE:FREQ=WEEKLY;UNTIL=20270301T083000Z;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR;WKST=MO
EXDATE;TZID=Romance Standard Time:20261208T093000
END:VEVENT
BEGIN:VEVENT
UID:serie-1
RECURRENCE-ID;TZID=Romance Standard Time:20261210T093000
SUMMARY:Daily del equipo
DTSTART;TZID=Romance Standard Time:20261210T110000
DTEND;TZID=Romance Standard Time:20261210T111500
END:VEVENT
BEGIN:VEVENT
UID:serie-1
RECURRENCE-ID;TZID=Romance Standard Time:20261211T093000
SUMMARY:Cancelado: Daily del equipo
STATUS:CANCELLED
DTSTART;TZID=Romance Standard Time:20261211T093000
DTEND;TZID=Romance Standard Time:20261211T094500
END:VEVENT
BEGIN:VEVENT
UID:suelta-1
SUMMARY:Reunión con Esteban
DTSTART;TZID=Romance Standard Time:20261209T123000
DTEND;TZID=Romance Standard Time:20261209T133000
END:VEVENT
BEGIN:VEVENT
UID:dia-1
SUMMARY:Formación
DTSTART;VALUE=DATE:20261209
DTEND;VALUE=DATE:20261210
END:VEVENT
END:VCALENDAR`;

function times(dateFrom: string, dateTo: string) {
  return parseOutlookEvents(ICS, dateFrom, dateTo).map((
    event,
  ) => [event.start?.toISOString() ?? event.date, event.title]);
}

Deno.test("despliega la serie en hora de Madrid, sin el día quitado ni el cancelado y con el movido en su hora", () => {
  assertEquals(times("2026-12-08", "2026-12-11"), [
    ["2026-12-09", "Formación"],
    ["2026-12-09T08:30:00.000Z", "Daily del equipo"],
    ["2026-12-09T11:30:00.000Z", "Reunión con Esteban"],
    ["2026-12-10T10:00:00.000Z", "Daily del equipo"],
  ]);
});

Deno.test("en verano la misma reunión va una hora antes en UTC y fuera de la serie no hay nada", () => {
  assertEquals(times("2026-12-12", "2026-12-13"), []);
  const summer = ICS.replaceAll("20261102T", "20260601T").replace("UNTIL=20270301T083000Z", "UNTIL=20260605T083000Z");
  assertEquals(
    parseOutlookEvents(summer, "2026-06-01", "2026-06-01").map((event) => event.start?.toISOString()),
    ["2026-06-01T07:30:00.000Z"],
  );
});

Deno.test("una hora sin zona conocida se entiende en hora de Madrid", () => {
  const ics = "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:x\nSUMMARY:Comité\n" +
    "DTSTART:20261209T100000\nDTEND:20261209T110000\nEND:VEVENT\nEND:VCALENDAR";
  assertEquals(parseOutlookEvents(ics, "2026-12-09", "2026-12-09")[0].start?.toISOString(), "2026-12-09T09:00:00.000Z");
});

Deno.test("junta Google y Outlook en orden; sin ninguno, explica cómo conectar", async () => {
  const { db } = fakeDb(() => ({ data: { refresh_token: "permanente" } }));
  const respond = (request: Request) => {
    const url = new URL(request.url);
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "acceso" });
    if (url.hostname === "outlook.example.com") return new Response(ICS);
    return Response.json({ items: [{ summary: "Dentista", start: { dateTime: "2026-12-09T10:00:00+01:00" } }] });
  };
  await withFakeFetch({ ...ICS_ENV, GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s" }, respond, async () => {
    assertEquals((await listAllEvents(db, "2026-12-09", "2026-12-09")).map((event) => event.title), [
      "Formación",
      "Daily del equipo",
      "Dentista",
      "Reunión con Esteban",
    ]);
  });
  const { db: empty } = fakeDb(() => ({ data: null }));
  // El día señalado va el primero de su día, delante de los eventos con hora.
  const noEvents = () => new Response(ICS);
  await withFakeFetch(ICS_ENV, noEvents, async () => {
    const titles = (await listAllEvents(empty, "2026-12-08", "2026-12-08")).map((event) => event.title);
    assertEquals(titles[0], "La Inmaculada (festivo)");
  });
  await assertRejects(() => listAllEvents(empty, "2026-12-09", "2026-12-09"), CalendarNotConnectedError);
});

Deno.test("avisa solo de las reuniones con hora que empiezan justo dentro de 15 minutos", () => {
  const events = parseOutlookEvents(ICS, "2026-12-09", "2026-12-09");
  // 12:15:40 en Madrid: la reunión de las 12:30 toca; la daily de las 9:30 y la formación de todo el día, no.
  assertEquals(meetingsToAlert(events, new Date("2026-12-09T11:15:40Z")).map((event) => event.title), [
    "Reunión con Esteban",
  ]);
  assertEquals(meetingsToAlert(events, new Date("2026-12-09T11:14:59Z")), []);
  // Cuatro minutos más de margen, por si el minuto exacto falló; después ya no.
  assertEquals(meetingsToAlert(events, new Date("2026-12-09T11:19:59Z")).length, 1);
  assertEquals(meetingsToAlert(events, new Date("2026-12-09T11:20:00Z")), []);
});

Deno.test("manda el aviso por Telegram y, si Outlook falla, solo da el error una vez por hora", async () => {
  const sent: string[] = [];
  const respond = async (request: Request) => {
    if (new URL(request.url).hostname === "outlook.example.com") return new Response(ICS);
    sent.push(JSON.parse(await request.text()).text);
    return Response.json({ ok: true, result: { message_id: 1 } });
  };
  await withFakeFetch({ ...ICS_ENV, ...TELEGRAM_ENV }, respond, async () => {
    assertEquals(await sendMeetingAlerts(db, new Date("2026-12-09T11:15:00Z")), 1);
  });
  assertEquals(sent, ["💼 Dentro de 15 minutos: Reunión con Esteban (12:30)."]);

  await withFakeFetch(ICS_ENV, () => new Response("", { status: 404 }), async () => {
    assertEquals(await sendMeetingAlerts(db, new Date("2026-12-09T11:15:00Z")), 0);
    await assertRejects(() => sendMeetingAlerts(db, new Date("2026-12-09T11:00:00Z")), Error, "Outlook respondió 404");
  });
  assertEquals(await sendMeetingAlerts(db, new Date("2026-12-09T11:15:00Z")), 0);
});

Deno.test("un tiempo agotado suelto de Outlook se reintenta; si se repite, el error se explica en español", async () => {
  const timeout = () => Promise.reject(new DOMException("Signal timed out.", "TimeoutError"));
  let outlookCalls = 0;
  const failsOnce = (request: Request) => {
    if (new URL(request.url).hostname !== "outlook.example.com") {
      return Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }));
    }
    outlookCalls++;
    return outlookCalls === 1 ? timeout() : Promise.resolve(new Response(ICS));
  };
  await withFakeFetch({ ...ICS_ENV, ...TELEGRAM_ENV }, failsOnce, async () => {
    assertEquals(await sendMeetingAlerts(db, new Date("2026-12-09T11:15:00Z")), 1);
  });
  assertEquals(outlookCalls, 2);

  outlookCalls = 0;
  await withFakeFetch(ICS_ENV, failsOnce, async () => {
    assertEquals(await sendMeetingAlerts(db, new Date("2026-12-09T11:00:00Z")), 0);
  });

  await withFakeFetch(ICS_ENV, timeout, async () => {
    await assertRejects(
      () => sendMeetingAlerts(db, new Date("2026-12-09T11:00:00Z")),
      Error,
      "Outlook no respondió en 10 segundos",
    );
  });
});

Deno.test("una reunión movida cuya serie no viene en el fichero sale igual, como suelta", () => {
  const ics = "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:sin-serie\nSUMMARY:Revisión trimestral\n" +
    "RECURRENCE-ID:20261208T090000Z\nDTSTART:20261209T090000Z\nDTEND:20261209T100000Z\nEND:VEVENT\nEND:VCALENDAR";
  assertEquals(parseOutlookEvents(ics, "2026-12-09", "2026-12-09").map((event) => event.title), [
    "Revisión trimestral",
  ]);
});

Deno.test("una reunión de la serie adelantada una semana sale el día al que se movió, no el original", () => {
  const ics = ICS.replace(
    "END:VCALENDAR",
    `BEGIN:VEVENT
UID:quincenal-1
SUMMARY:Seguimiento quincenal
DTSTART;TZID=Romance Standard Time:20260521T110000
DTEND;TZID=Romance Standard Time:20260521T120000
RRULE:FREQ=WEEKLY;UNTIL=20271216T100000Z;INTERVAL=2;BYDAY=TH;WKST=MO
EXDATE;TZID=Romance Standard Time:20261217T110000
END:VEVENT
BEGIN:VEVENT
UID:quincenal-1
RECURRENCE-ID;TZID=Romance Standard Time:20261224T110000
SUMMARY:Seguimiento quincenal
DTSTART;TZID=Romance Standard Time:20261217T110000
DTEND;TZID=Romance Standard Time:20261217T123000
END:VEVENT
END:VCALENDAR`,
  );
  const titlesOn = (date: string) => parseOutlookEvents(ics, date, date).map((event) => event.title);
  assertEquals(titlesOn("2026-12-17"), ["Daily del equipo", "Seguimiento quincenal"]);
  assertEquals(titlesOn("2026-12-24"), ["Daily del equipo"]);
});
