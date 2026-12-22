import type { CalendarEvent } from "./calendar.ts";
import { addDaysToDate, weekdayOf } from "./madrid-time.ts";

// Días que caen siempre en la misma fecha, sean festivos o no.
const YEARLY_DAYS: Record<string, string> = {
  "01-01": "Año Nuevo",
  "01-05": "Noche de Reyes",
  "01-06": "Reyes",
  "02-14": "San Valentín",
  "03-19": "San José y Día del Padre",
  "05-01": "Día del Trabajo",
  "05-02": "Día de la Comunidad de Madrid",
  "05-15": "San Isidro",
  "08-15": "La Asunción y la Virgen de la Paloma",
  "10-12": "Fiesta Nacional de España",
  "10-31": "Halloween",
  "11-01": "Todos los Santos",
  "11-09": "La Almudena",
  "12-06": "Día de la Constitución",
  "12-08": "La Inmaculada",
  "12-24": "Nochebuena",
  "12-25": "Navidad",
  "12-28": "Santos Inocentes",
  "12-31": "Nochevieja",
};

// Los que cambian de fecha cada año: Semana Santa y los festivos que se trasladan al lunes.
const MOVABLE_DAYS: Record<string, string> = {
  "2026-04-02": "Jueves Santo",
  "2026-04-03": "Viernes Santo",
  "2026-11-02": "Traslado de Todos los Santos",
  "2026-12-07": "Traslado del Día de la Constitución",
  "2027-03-25": "Jueves Santo",
  "2027-03-26": "Viernes Santo",
  "2027-08-16": "Traslado de la Asunción",
};

/**
 * Días no laborables en Madrid capital: 12 de la Comunidad y 2 locales. No se pueden calcular, los fija el BOCM cada
 * año (el 2 de mayo de 2027, por ejemplo, no es festivo). 2026: Decreto 75/2025. 2027: Decreto 82/2026 (BOCM del 1 de
 * octubre de 2026) y fiestas locales del BOCM del 14 de diciembre de 2026.
 */
export const HOLIDAYS: Record<string, string[]> = {
  // deno-fmt-ignore
  "2026": [
    "01-01", "01-06", "04-02", "04-03", "05-01", "05-02", "05-15",
    "08-15", "10-12", "11-02", "11-09", "12-07", "12-08", "12-25",
  ],
  // deno-fmt-ignore
  "2027": [
    "01-01", "01-06", "03-19", "03-25", "03-26", "05-01", "05-15",
    "08-16", "10-12", "11-01", "11-09", "12-06", "12-08", "12-25",
  ],
};

/** El Día de la Madre es el primer domingo de mayo. */
function isMothersDay(date: string): boolean {
  return date.slice(5, 7) === "05" && Number(date.slice(8)) <= 7 && weekdayOf(date) === 0;
}

/** «Navidad (festivo)», «Nochebuena», o "" si ese día no es señalado. */
export function describeSpecialDay(date: string): string {
  const monthDay = date.slice(5);
  const names = [MOVABLE_DAYS[date], YEARLY_DAYS[monthDay], isMothersDay(date) ? "Día de la Madre" : ""].filter(
    Boolean,
  );
  const isHoliday = HOLIDAYS[date.slice(0, 4)]?.includes(monthDay);
  return names.join(" y ") + (isHoliday ? " (festivo)" : "");
}

/** Los días señalados entre dos fechas (incluidas), como eventos de todo el día. */
export function specialDayEvents(dateFrom: string, dateTo: string): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (let date = dateFrom; date <= dateTo; date = addDaysToDate(date, 1)) {
    const title = describeSpecialDay(date);
    if (title) events.push({ title, start: null, date, isSpecialDay: true });
  }
  return events;
}
