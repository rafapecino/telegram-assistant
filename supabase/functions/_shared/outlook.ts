// Calendario del trabajo (Outlook) leído del enlace ICS que publica Outlook web: solo lectura y sin OAuth, porque la
// empresa no deja autorizar apps externas sin pasar por el administrador.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import ICAL from "npm:ical.js@2.2.1";
import { type CalendarEvent, CalendarNotConnectedError, isCalendarConnected, listEvents } from "./calendar.ts";
import { addDaysToDate, madridClock, madridLocalToUtc } from "./madrid-time.ts";
import { sendTelegramMessage } from "./telegram.ts";

const ICS_URL_SECRET = "OUTLOOK_CALENDAR_ICS_URL";
export const MEETING_ALERT_MINUTES = 15;
const MS_PER_MINUTE = 60_000;
// Margen al descartar por fecha local antes de convertir zonas: cubre reuniones movidas de una serie.
const MOVED_OCCURRENCE_MARGIN_DAYS = 7;

export function isOutlookConfigured(): boolean {
  return Boolean(Deno.env.get(ICS_URL_SECRET));
}

type IcalTime = InstanceType<typeof ICAL.Time>;

/** Exchange define sus zonas en el propio fichero; si una hora no trae zona conocida, se entiende en hora de Madrid. */
function toInstant(time: IcalTime): Date {
  const tzid = time.zone?.tzid;
  if (time.isDate) return madridLocalToUtc(`${time.toString()}T00:00`);
  if (!tzid || tzid === "floating") return madridLocalToUtc(time.toString().slice(0, 16));
  return time.toJSDate();
}

/** Fecha local tal cual viene en el fichero, como número AAAAMMDD y sin convertir zonas: sirve para descartar rápido. */
function wallDay(time: IcalTime): number {
  return time.year * 10_000 + time.month * 100 + time.day;
}

function dayNumber(date: string): number {
  return Number(date.replaceAll("-", ""));
}

function toCalendarEvent(item: InstanceType<typeof ICAL.Event>, start: IcalTime): CalendarEvent {
  const title = item.summary?.trim() || "(sin título)";
  return start.isDate ? { title, start: null, date: start.toString() } : { title, start: toInstant(start), date: null };
}

function isCancelled(item: InstanceType<typeof ICAL.Event>): boolean {
  return item.component.getFirstPropertyValue("status") === "CANCELLED";
}

interface DayRange {
  from: Date;
  to: Date;
  /** Límites en fecha local con un día de margen, para descartar sin convertir zonas. */
  earliest: number;
  latest: number;
  /** Desde dónde merece mirar una serie: una reunión movida pudo empezar días antes. */
  firstUsefulInSeries: number;
}

function toDayRange(dateFrom: string, dateTo: string): DayRange {
  return {
    from: madridLocalToUtc(`${dateFrom}T00:00`),
    to: madridLocalToUtc(`${addDaysToDate(dateTo, 1)}T00:00`),
    earliest: dayNumber(addDaysToDate(dateFrom, -1)),
    latest: dayNumber(addDaysToDate(dateTo, 1)),
    firstUsefulInSeries: dayNumber(addDaysToDate(dateFrom, -MOVED_OCCURRENCE_MARGIN_DAYS)),
  };
}

function eventInRange(
  range: DayRange,
  item: InstanceType<typeof ICAL.Event>,
  start: IcalTime,
  end: IcalTime,
): CalendarEvent | null {
  const startInstant = toInstant(start);
  const overlaps = startInstant < range.to && (toInstant(end) > range.from || startInstant >= range.from);
  return overlaps && !isCancelled(item) ? toCalendarEvent(item, start) : null;
}

/** Construir el ICAL.Event es lo caro: antes se descarta por la fecha local del propio fichero. */
function singleEvent(component: InstanceType<typeof ICAL.Component>, range: DayRange): CalendarEvent | null {
  const start = component.getFirstPropertyValue("dtstart") as IcalTime | null;
  if (!start) return null;
  const end = (component.getFirstPropertyValue("dtend") as IcalTime | null) ?? start;
  if (wallDay(start) > range.latest || wallDay(end) < range.earliest) return null;
  const event = new ICAL.Event(component);
  return eventInRange(range, event, event.startDate, event.endDate);
}

function seriesEvents(series: InstanceType<typeof ICAL.Event>, range: DayRange): CalendarEvent[] {
  const found: CalendarEvent[] = [];
  const iterator = series.iterator();
  for (let next = iterator.next(); next && wallDay(next) <= range.latest; next = iterator.next()) {
    if (wallDay(next) < range.firstUsefulInSeries) continue;
    const occurrence = series.getOccurrenceDetails(next);
    const event = eventInRange(range, occurrence.item, occurrence.startDate, occurrence.endDate);
    if (event) found.push(event);
  }
  return found;
}

function isSeriesPart(component: InstanceType<typeof ICAL.Component>): boolean {
  return ["rrule", "rdate", "recurrence-id"].some((name) => component.hasProperty(name));
}

/**
 * Eventos del ICS que tocan los días indicados (hora de Madrid), con las repeticiones ya desplegadas, en orden. El ICS
 * de Outlook puede traer miles de eventos antiguos y se lee cada minuto, así que se evita trabajar con los lejanos.
 */
export function parseOutlookEvents(ics: string, dateFrom: string, dateTo: string): CalendarEvent[] {
  const calendar = new ICAL.Component(ICAL.parse(ics));
  for (const zone of calendar.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(zone);
  const range = toDayRange(dateFrom, dateTo);
  const components = calendar.getAllSubcomponents("vevent");
  const seriesParts = components.filter(isSeriesPart).map((component) => new ICAL.Event(component));
  const masters = new Map(seriesParts.filter((part) => !part.isRecurrenceException()).map((part) => [part.uid, part]));
  const singles = components.filter((component) => !isSeriesPart(component));
  // Las reuniones movidas o canceladas de una serie vienen aparte, con RECURRENCE-ID; sin su serie, van sueltas.
  for (const exception of seriesParts.filter((part) => part.isRecurrenceException())) {
    const master = masters.get(exception.uid);
    if (master) master.relateException(exception);
    else singles.push(exception.component);
  }
  return [
    ...singles.map((component) => singleEvent(component, range)).filter((event) => event !== null),
    ...[...masters.values()].flatMap((master) => seriesEvents(master, range)),
  ].sort((a, b) => sortKey(a) - sortKey(b));
}

function sortKey(event: CalendarEvent): number {
  return event.start ? event.start.getTime() : madridLocalToUtc(`${event.date}T00:00`).getTime();
}

export async function listOutlookEvents(dateFrom: string, dateTo: string): Promise<CalendarEvent[]> {
  const url = Deno.env.get(ICS_URL_SECRET);
  if (!url) return [];
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Outlook respondió ${response.status} al leer el calendario del trabajo.`);
  }
  const ics = await response.text();
  const events = parseOutlookEvents(ics, dateFrom, dateTo);
  console.log(describeIcsRead(ics, response.headers, dateFrom, dateTo, events.length));
  if (dateFrom === dateTo) console.log(describeDayStructure(ics, dateFrom));
  return events;
}

// Solo propiedades de fecha y repetición: ni títulos, ni UID, ni asistentes, ni lugar.
const STRUCTURE_PROPERTIES = /^(DTSTART|DTEND|DURATION|RRULE|RDATE|EXDATE|RECURRENCE-ID|STATUS)[;:]/;

/**
 * Diagnóstico temporal: compara pedir solo el día con pedir el mes entero (como la Agenda) y enseña la forma de los
 * eventos que nombran ese día, para encontrar cuál no lee el resumen.
 */
export function describeDayStructure(ics: string, date: string): string {
  const compact = date.replaceAll("-", "");
  const monthEnd = addDaysToDate(`${date.slice(0, 8)}01`, 40).slice(0, 8) + "01";
  const inMonth = parseOutlookEvents(ics, `${date.slice(0, 8)}01`, addDaysToDate(monthEnd, -1))
    .filter((event) => (event.start ? madridClock(event.start).localDate : event.date) === date).length;
  const unfolded = ics.replace(/\r?\n[ \t]/g, "");
  const blocks = unfolded.split(/^BEGIN:VEVENT/m).slice(1).map((block) => block.split(/^END:VEVENT/m)[0]);
  const uids = blocks.map((block) => block.match(/^UID:(.*)$/m)?.[1]?.trim() ?? "");
  const shapes = blocks.flatMap((block, index) => {
    const lines = block.split(/\r?\n/).filter((line) => STRUCTURE_PROPERTIES.test(line));
    if (!lines.some((line) => line.includes(compact))) return [];
    const sameUid = uids.filter((uid) => uid === uids[index]).length;
    return [`[${sameUid} con el mismo UID] ${lines.join(" | ")}`];
  });
  return `Outlook ${date}: ${inMonth} pidiendo el mes; eventos que nombran el día: ${shapes.join(" ;; ") || "ninguno"}`;
}

/**
 * Diagnóstico temporal: desde el 16 de diciembre las tareas automáticas no ven reuniones que el panel sí ve. Solo
 * números y cabeceras de caché, nunca títulos, para comparar lo que recibe cada función sin leer datos personales.
 */
export function describeIcsRead(
  ics: string,
  headers: Headers,
  dateFrom: string,
  dateTo: string,
  found: number,
): string {
  const vevents = ics.match(/^BEGIN:VEVENT/gm)?.length ?? 0;
  const mentions = ics.split(dateFrom.replaceAll("-", "")).length - 1;
  const cache = ["last-modified", "age", "etag", "x-cache"].map((name) => `${name}=${headers.get(name) ?? "-"}`);
  return `Outlook leído: ${ics.length} bytes, ${vevents} eventos, ${found} entre ${dateFrom} y ${dateTo}, ` +
    `${mentions} menciones de ${dateFrom}, ${cache.join(" ")}`;
}

/** Google (si está conectado) y Outlook (si está el enlace), juntos y en orden. Sin ninguno, explica cómo conectar. */
export async function listAllEvents(db: SupabaseClient, dateFrom: string, dateTo: string): Promise<CalendarEvent[]> {
  const isGoogleConnected = await isCalendarConnected(db);
  if (!isGoogleConnected && !isOutlookConfigured()) throw new CalendarNotConnectedError();
  const [google, outlook] = await Promise.all([
    isGoogleConnected ? listEvents(db, dateFrom, dateTo) : [],
    listOutlookEvents(dateFrom, dateTo),
  ]);
  return [...google, ...outlook].sort((a, b) => sortKey(a) - sortKey(b));
}

/** Reuniones con hora que empiezan dentro de 15 minutos, contados por minuto entero porque la tarea va cada minuto. */
export function meetingsToAlert(events: CalendarEvent[], now: Date): CalendarEvent[] {
  const minuteStart = Math.floor(now.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE;
  const windowStart = minuteStart + MEETING_ALERT_MINUTES * MS_PER_MINUTE;
  return events.filter((event) => {
    const start = event.start?.getTime();
    return start !== undefined && start >= windowStart && start < windowStart + MS_PER_MINUTE;
  });
}

export function describeMeetingAlert(event: CalendarEvent): string {
  return `💼 Dentro de ${MEETING_ALERT_MINUTES} minutos: ${event.title} (${
    madridClock(event.start!).localDateTime.slice(11)
  }).`;
}

/**
 * Avisa de las reuniones del trabajo que empiezan dentro de 15 minutos. Solo las de Outlook: en Google ya se crean
 * recordatorios a mano. Si el enlace falla, se registra cada minuto pero solo se lanza el error (que llega por
 * Telegram) en el minuto 0 de cada hora, para no mandar un mensaje por minuto.
 */
export async function sendMeetingAlerts(now: Date): Promise<number> {
  if (!isOutlookConfigured()) return 0;
  const day = madridClock(new Date(now.getTime() + MEETING_ALERT_MINUTES * MS_PER_MINUTE)).localDate;
  let events: CalendarEvent[];
  try {
    events = await listOutlookEvents(day, day);
  } catch (error) {
    // Madrid va a horas enteras de UTC: el minuto es el mismo.
    if (now.getUTCMinutes() === 0) throw error;
    console.error("Avisos de reuniones: no se pudo leer Outlook", error);
    return 0;
  }
  const due = meetingsToAlert(events, now);
  for (const meeting of due) await sendTelegramMessage(describeMeetingAlert(meeting));
  return due.length;
}
