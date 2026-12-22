import { assertEquals, assertThrows } from "jsr:@std/assert@1.0.19";
import {
  activeMode,
  dailyLimit,
  DEFAULTS,
  isQuietTime,
  isTopicAllowed,
  nextAudibleTime,
  parsePreferences,
  type Preferences,
} from "./preferences.ts";

const prefs = (changes: Partial<Preferences>): Preferences => ({ ...DEFAULTS, ...changes });

Deno.test("el silencio por defecto va de 22:00 a 8:00 de Madrid, también con el cambio de hora", () => {
  // Diciembre: Madrid va una hora por delante de UTC.
  assertEquals(isQuietTime(DEFAULTS, new Date("2026-12-22T20:59:00Z")), false);
  assertEquals(isQuietTime(DEFAULTS, new Date("2026-12-22T21:00:00Z")), true);
  assertEquals(isQuietTime(DEFAULTS, new Date("2026-12-23T06:59:00Z")), true);
  assertEquals(isQuietTime(DEFAULTS, new Date("2026-12-23T07:00:00Z")), false);
  // Julio: dos horas.
  assertEquals(isQuietTime(DEFAULTS, new Date("2026-07-01T20:00:00Z")), true);
  assertEquals(isQuietTime(DEFAULTS, new Date("2026-07-01T06:00:00Z")), false);
  assertEquals(isQuietTime(prefs({ quiet_from: "09:00", quiet_to: "09:00" }), new Date()), false);
});

Deno.test("lo aplazado a la noche espera a que acabe el silencio", () => {
  assertEquals(nextAudibleTime(DEFAULTS, new Date("2026-12-22T22:30:00Z")).toISOString(), "2026-12-23T07:00:00.000Z");
  assertEquals(nextAudibleTime(DEFAULTS, new Date("2026-12-23T02:00:00Z")).toISOString(), "2026-12-23T07:00:00.000Z");
  const midday = new Date("2026-12-23T12:00:00Z");
  assertEquals(nextAudibleTime(DEFAULTS, midday), midday);
});

Deno.test("sin elegir temas no se sugiere nada; pausar los calla todos", () => {
  assertEquals(isTopicAllowed(DEFAULTS, "tasks", "2026-12-22"), false);
  assertEquals(isTopicAllowed(prefs({ topics: ["tasks"] }), "tasks", "2026-12-22"), true);
  assertEquals(isTopicAllowed(prefs({ topics: ["tasks"], is_paused: true }), "tasks", "2026-12-22"), false);
});

Deno.test("los modos ajustan temas y cupo, y vuelven solos a normal al pasar su último día", () => {
  const vacation = prefs({ topics: ["tasks", "orders"], mode: "vacation", mode_until: "2026-12-31" });
  assertEquals(isTopicAllowed(vacation, "tasks", "2026-12-31"), false);
  assertEquals(isTopicAllowed(vacation, "orders", "2026-12-31"), true);
  assertEquals(dailyLimit(vacation, "2026-12-31"), 1);
  assertEquals(activeMode(vacation, "2027-01-01"), "normal");
  assertEquals(isTopicAllowed(vacation, "tasks", "2027-01-01"), true);
  assertEquals(dailyLimit(vacation, "2027-01-01"), 2);
});

Deno.test("solo se guardan ajustes conocidos y válidos", () => {
  assertEquals(parsePreferences({ topics: ["tasks", "tasks"] }, "2026-12-22"), { topics: ["tasks"] });
  assertEquals(parsePreferences({ mode: "work" }, "2026-12-22"), { mode: "work", mode_until: null });
  for (
    const input of [
      {},
      { owner_id: "otra-cuenta" },
      { muted_series: [], otro: 1 },
      { topics: ["inventado"] },
      { max_daily_suggestions: 11 },
      { quiet_from: "25:00" },
      { mode: "constructor" },
      { mode: "vacation", mode_until: "2026-12-01" },
      { mode_until: "2026-02-30" },
    ]
  ) assertThrows(() => parsePreferences(input, "2026-12-22"));
});
