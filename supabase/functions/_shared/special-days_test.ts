import { assertEquals } from "jsr:@std/assert@1.0.19";
import { describeSpecialDay, HOLIDAYS, specialDayEvents } from "./special-days.ts";

Deno.test("cada año tiene 14 festivos distintos y todos con nombre", () => {
  for (const [year, days] of Object.entries(HOLIDAYS)) {
    assertEquals(new Set(days).size, 14, year);
    for (const day of days) assertEquals(/^\S.* \(festivo\)$/.test(describeSpecialDay(`${year}-${day}`)), true, day);
  }
});

Deno.test("en 2027 cuenta el traslado, no el domingo, y San José es festivo", () => {
  assertEquals(describeSpecialDay("2027-03-19"), "San José y Día del Padre (festivo)");
  assertEquals(describeSpecialDay("2027-08-15"), "La Asunción y la Virgen de la Paloma");
  assertEquals(describeSpecialDay("2027-08-16"), "Traslado de la Asunción (festivo)");
});

Deno.test("dos cosas el mismo día salen juntas: el 2 de mayo de 2027 es también el Día de la Madre", () => {
  assertEquals(describeSpecialDay("2027-05-02"), "Día de la Comunidad de Madrid y Día de la Madre");
  assertEquals(describeSpecialDay("2026-05-03"), "Día de la Madre");
});

Deno.test("la semana de Navidad, como eventos de todo el día", () => {
  assertEquals(specialDayEvents("2026-12-22", "2026-12-27"), [
    { title: "Nochebuena", start: null, date: "2026-12-24", isSpecialDay: true },
    { title: "Navidad (festivo)", start: null, date: "2026-12-25", isSpecialDay: true },
  ]);
});
