// Calendario del trabajo (Outlook) leído del enlace ICS que publica Outlook web: solo lectura y sin OAuth, porque la
// empresa no deja autorizar apps externas sin pasar por el administrador.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import ICAL from "npm:ical.js@2.2.1";
import {
  type CalendarEvent,
  CalendarNotConnectedError,
  eventPlace,
  isCalendarConnected,
  listEvents,
} from "./calendar.ts";
import { deliverOnce } from "./deliveries.ts";
import { addDaysToDate, madridClock, madridLocalToUtc } from "./madrid-time.ts";
import { loadOwnerId } from "./owner.ts";
import { specialDayEvents } from "./special-days.ts";
import { sendTelegramMessage } from "./telegram.ts";

const ICS_URL_SECRET = "OUTLOOK_CALENDAR_ICS_URL";
export const MEETING_ALERT_MINUTES = 15;
const MEETING_RETRY_MINUTES = 5;
const MS_PER_MINUTE = 60_000;
const DOWNLOAD_TIMEOUT_SECONDS = 10;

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

function toCalendarEvent(item: InstanceType<typeof ICAL.Event>, start: IcalTime, end: IcalTime): CalendarEvent {
  const title = item.summary?.trim() || "(sin título)";
  if (start.isDate) return { title, start: null, date: start.toString() };
  return {
    title,
    start: toInstant(start),
    date: null,
    end: toInstant(end),
    ...eventPlace(item.location, hasTeamsLink(item)),
  };
}

function hasTeamsLink(item: InstanceType<typeof ICAL.Event>): boolean {
  return item.component.hasProperty("x-microsoft-skypeteamsmeetingurl");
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
}

function toDayRange(dateFrom: string, dateTo: string): DayRange {
  return {
    from: madridLocalToUtc(`${dateFrom}T00:00`),
    to: madridLocalToUtc(`${addDaysToDate(dateTo, 1)}T00:00`),
    earliest: dayNumber(addDaysToDate(dateFrom, -1)),
    latest: dayNumber(addDaysToDate(dateTo, 1)),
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
  return overlaps && !isCancelled(item) ? toCalendarEvent(item, start, end) : null;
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
    if (wallDay(next) < range.earliest) continue;
    const occurrence = series.getOccurrenceDetails(next);
    // Las movidas o canceladas se leen como sueltas, por su fecha real.
    if (occurrence.item !== series) continue;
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
  // Las reuniones movidas o canceladas de una serie vienen aparte, con RECURRENCE-ID, y se leen como sueltas por su
  // fecha real: una adelantada semanas no saldría recorriendo la serie solo hasta el día pedido. Se relacionan con su
  // serie para que esta no las repita en su fecha original.
  for (const exception of seriesParts.filter((part) => part.isRecurrenceException())) {
    const master = masters.get(exception.uid);
    master?.relateException(exception);
    singles.push(exception.component);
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
  return parseOutlookEvents(await downloadIcs(url), dateFrom, dateTo);
}

/** El tiempo agotado se traduce: «Signal timed out», tal cual llega a Telegram, no dice qué ha fallado. */
async function downloadIcs(url: string): Promise<string> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_SECONDS * 1000) });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Outlook respondió ${response.status} al leer el calendario del trabajo.`);
    }
    return await response.text();
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new Error(
        `Outlook no respondió en ${DOWNLOAD_TIMEOUT_SECONDS} segundos al leer el calendario del trabajo.`,
      );
    }
    throw error;
  }
}

/**
 * Google (si está conectado), Outlook (si está el enlace) y los días señalados, juntos y en orden. Sin ningún calendario,
 * explica cómo conectar.
 */
export async function listAllEvents(db: SupabaseClient, dateFrom: string, dateTo: string): Promise<CalendarEvent[]> {
  const isGoogleConnected = await isCalendarConnected(db);
  if (!isGoogleConnected && !isOutlookConfigured()) throw new CalendarNotConnectedError();
  const [google, outlook] = await Promise.all([
    isGoogleConnected ? listEvents(db, dateFrom, dateTo) : [],
    listOutlookEvents(dateFrom, dateTo),
  ]);
  return [...specialDayEvents(dateFrom, dateTo), ...google, ...outlook].sort((a, b) => sortKey(a) - sortKey(b));
}

/**
 * Reuniones con hora que empiezan dentro de 15 minutos, contados por minuto entero porque la tarea va cada minuto. Si ese
 * minuto no se ejecutó o falló el envío, quedan otros cuatro para avisar: la clave de cada reunión evita repetirlo.
 */
export function meetingsToAlert(events: CalendarEvent[], now: Date): CalendarEvent[] {
  const minuteStart = Math.floor(now.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE;
  const windowEnd = minuteStart + (MEETING_ALERT_MINUTES + 1) * MS_PER_MINUTE;
  const windowStart = windowEnd - MEETING_RETRY_MINUTES * MS_PER_MINUTE;
  return events.filter((event) => {
    const start = event.start?.getTime();
    return start !== undefined && start >= windowStart && start < windowEnd;
  });
}

export function describeMeetingAlert(event: CalendarEvent, now: Date): string {
  const minutesLeft = Math.floor(event.start!.getTime() / MS_PER_MINUTE) - Math.floor(now.getTime() / MS_PER_MINUTE);
  return `💼 Dentro de ${minutesLeft} minutos: ${event.title} (${madridClock(event.start!).localDateTime.slice(11)}).`;
}

/**
 * Avisa de las reuniones del trabajo que empiezan dentro de 15 minutos. Solo las de Outlook: en Google ya se crean
 * recordatorios a mano. Si el enlace falla, se registra cada minuto pero solo se lanza el error (que llega por
 * Telegram) en el minuto 0 de cada hora, para no mandar un mensaje por minuto.
 */
export async function sendMeetingAlerts(db: SupabaseClient, now: Date): Promise<number> {
  if (!isOutlookConfigured()) return 0;
  const day = madridClock(new Date(now.getTime() + MEETING_ALERT_MINUTES * MS_PER_MINUTE)).localDate;
  let events: CalendarEvent[];
  try {
    events = await listOutlookEventsWithRetry(day);
  } catch (error) {
    // Madrid va a horas enteras de UTC: el minuto es el mismo.
    if (now.getUTCMinutes() === 0) throw error;
    console.error("Avisos de reuniones: no se pudo leer Outlook", error);
    return 0;
  }
  const due = meetingsToAlert(events, now);
  if (!due.length) return 0;
  const ownerId = await loadOwnerId(db);
  let sentCount = 0;
  for (const meeting of due) {
    // La hora va en la clave: si la reunión se mueve, se avisa también de la nueva.
    const key = `meeting:${meeting.start!.toISOString()}:${meeting.title.slice(0, 120)}`;
    const result = await deliverOnce(
      db,
      { ownerId, key, kind: "meeting" },
      now,
      () => sendTelegramMessage(describeMeetingAlert(meeting, now)),
    );
    if (result === "sent") sentCount++;
  }
  return sentCount;
}

/**
 * Outlook tarda a veces más de la cuenta (un par de veces al día, de unas 1.400 lecturas). Se reintenta en el acto: así
 * no se pierde el aviso de ese minuto ni llega un error por Telegram por un fallo que no se repite.
 */
async function listOutlookEventsWithRetry(day: string): Promise<CalendarEvent[]> {
  try {
    return await listOutlookEvents(day, day);
  } catch (error) {
    console.error("Avisos de reuniones: Outlook falló, se reintenta", error);
    return await listOutlookEvents(day, day);
  }
}
