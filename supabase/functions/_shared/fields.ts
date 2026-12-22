// Validación de lo que llega del navegador o del modelo. Cada función devuelve el valor limpio o explica qué falla.
import { UserFacingError } from "./errors.ts";
import { isCalendarDate } from "./expense-queries.ts";

export type Input = Record<string, unknown>;
const MAX_AMOUNT = 1_000_000;

export function readText(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || !value.trim()) throw new UserFacingError(`Falta ${label}.`);
  if (value.trim().length > max) throw new UserFacingError(`Se pasa de largo ${label}: máximo ${max} caracteres.`);
  return value.trim();
}
export const readOptionalText = (value: unknown, label: string, max: number): string | null =>
  value == null || value === "" ? null : readText(value, label, max);

export function readAmount(value: unknown, label = "el importe"): number {
  const amount = typeof value === "string" ? Number(value.replace(",", ".")) : value;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    throw new UserFacingError(`No es válido ${label}: escribe una cantidad mayor que cero.`);
  }
  return Math.round(amount * 100) / 100;
}
export const readOptionalAmount = (value: unknown, label?: string): number | null =>
  value == null || value === "" ? null : readAmount(value, label);

export function readDate(value: unknown, label: string): string {
  if (!isCalendarDate(value)) throw new UserFacingError(`No es válida ${label}.`);
  return value as string;
}
export const readOptionalDate = (value: unknown, label: string): string | null =>
  value == null || value === "" ? null : readDate(value, label);

export function readInteger(value: unknown, label: string, min: number, max: number): number {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number) || number < min || number > max) {
    throw new UserFacingError(`No es válido ${label}: tiene que ser un número entre ${min} y ${max}.`);
  }
  return number;
}
export const readId = (value: unknown): number => readInteger(value, "el identificador", 1, Number.MAX_SAFE_INTEGER);

export function readChoice<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  if (!choices.includes(value as T)) throw new UserFacingError(`Elige ${label}.`);
  return value as T;
}
