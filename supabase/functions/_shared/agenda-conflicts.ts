// Citas que se pisan en la agenda. El calendario de trabajo (Outlook) y el personal (Google) no se ven entre sí, y es
// ahí donde aparecen las dobles reservas. Solo lee: no mueve ni borra nada.
import { type CalendarEvent, CalendarNotConnectedError } from "./calendar.ts";
import { type Candidate, type Context } from "./candidates.ts";
import { addDaysToDate, describeDate, madridClock } from "./madrid-time.ts";
import { listAllEvents } from "./outlook.ts";
import { comparable } from "./text.ts";

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
/** Se mira hoy y los dos días siguientes: lo bastante cerca para poder moverla, sin llenar de avisos lo lejano. */
const LOOKAHEAD_DAYS = 2;
/** Un bloque de 8 horas o más («Teletrabajo», «Guardia») está debajo de todo lo del día: no cuenta como cita. */
const BLOCK_HOURS = 8;
/** Un día muy cargado no debe llenar el cupo de sugerencias con una pareja detrás de otra. */
const MAX_NOTICES = 3;
const CONFLICT_PRIORITY = 60;

export interface TimedEvent extends CalendarEvent {
  start: Date;
  end: Date;
}
export interface Conflict {
  first: TimedEvent;
  second: TimedEvent;
}

const time = (instant: Date) => madridClock(instant).localDateTime.slice(11);

function isAppointment(event: CalendarEvent): event is TimedEvent {
  return !event.isSpecialDay && event.start !== null && event.end !== undefined &&
    event.end.getTime() > event.start.getTime() &&
    event.end.getTime() - event.start.getTime() < BLOCK_HOURS * MS_PER_HOUR;
}

/** La misma cita en los dos calendarios (una invitación de Outlook copiada a Google) no es un choque. */
function isSameAppointment(a: TimedEvent, b: TimedEvent): boolean {
  return a.start.getTime() === b.start.getTime() && a.end.getTime() === b.end.getTime() &&
    comparable(a.title) === comparable(b.title);
}

/** Parejas de citas con hora cuyos intervalos se cruzan. Terminar justo cuando empieza otra no es cruzarse. */
export function findConflicts(events: CalendarEvent[]): Conflict[] {
  const appointments = events.filter(isAppointment).sort((a, b) => a.start.getTime() - b.start.getTime());
  const conflicts: Conflict[] = [];
  appointments.forEach((first, index) => {
    for (const second of appointments.slice(index + 1)) {
      if (second.start.getTime() >= first.end.getTime()) break;
      if (!isSameAppointment(first, second)) conflicts.push({ first, second });
    }
  });
  return conflicts;
}

function dayLabel(start: Date, today: string): string {
  const date = madridClock(start).localDate;
  if (date === today) return "hoy";
  return date === addDaysToDate(today, 1) ? "mañana" : `el ${describeDate(date)}`;
}

const describeAppointment = ({ title, start, end }: TimedEvent) => `«${title}» (${time(start)}–${time(end)})`;

/** Hasta que empieza el cruce: después ya no se puede evitar, y avisar sería ruido. */
export function conflictCandidates(events: CalendarEvent[], now: Date, today: string): Candidate[] {
  return findConflicts(events)
    .filter(({ second }) => second.start.getTime() > now.getTime())
    .slice(0, MAX_NOTICES)
    .map(({ first, second }) => ({
      key: `conflict:${first.start.toISOString()}:${first.title.slice(0, 80)}:${second.start.toISOString()}:${
        second.title.slice(0, 80)
      }`,
      series: "conflicts",
      topic: "conflicts" as const,
      title: `${describeAppointment(first)} y ${describeAppointment(second)} se pisan ${
        dayLabel(second.start, today)
      }.`,
      reason: "Las dos están en tus calendarios y se cruzan en el horario. No he cambiado nada en tu agenda.",
      sources: ["tu calendario"],
      priority: CONFLICT_PRIORITY,
      section: "calendar",
      validUntil: second.start,
    }));
}

export async function conflictNotices({ db, now, today }: Context): Promise<Candidate[]> {
  try {
    const events = await listAllEvents(db, today, addDaysToDate(today, LOOKAHEAD_DAYS));
    return conflictCandidates(events, now, today);
  } catch (error) {
    // Sin ningún calendario conectado no hay nada que cruzar: no es un fallo que registrar cada diez minutos.
    if (error instanceof CalendarNotConnectedError) return [];
    throw error;
  }
}
