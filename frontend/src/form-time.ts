/** Hora de Madrid, independiente de la zona horaria del dispositivo. */
export function madridNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(part => [part.type, part.value]));
  return {date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`};
}

export function nextHourInMadrid(now = new Date()) {
  return madridNow(new Date(Math.ceil((now.getTime() + 60_000) / 3_600_000) * 3_600_000));
}

/** Primer día de un periodo de `days` días que acaba hoy, en Madrid. Lo usan la carga, la gráfica y el filtro. */
export function periodStart(days: number, now = new Date()) {
  const today = madridNow(now).date;
  return new Date(Date.parse(`${today}T12:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
}
