import { assertEquals } from "jsr:@std/assert@1.0.19";
import { describeError } from "./errors.ts";

Deno.test("traduce los errores técnicos a frases claras", () => {
  assertEquals(
    describeError(new DOMException("Signal timed out.", "TimeoutError")),
    "El servicio no respondió a tiempo.",
  );
  assertEquals(
    describeError(new SyntaxError("Unexpected token '<', \"<html>\" is not valid JSON")),
    "El servicio respondió con datos que no se entienden.",
  );
  assertEquals(describeError(new TypeError("fetch failed")), "No se pudo conectar con el servicio.");
});

Deno.test("de un fallo de conexión da solo el servidor, nunca la URL con sus claves", () => {
  const error = new TypeError(
    "error sending request for url (https://api.example.com/datos?api_key=CLAVE): client error (Connect): dns error",
  );
  assertEquals(describeError(error), "No se pudo conectar con api.example.com.");
});

Deno.test("un error de la base de datos se lee por su mensaje, no como «[object Object]»", () => {
  const error = { message: "duplicate key value violates unique constraint", details: "", hint: "", code: "23505" };
  assertEquals(describeError(error), "La base de datos dio un error: duplicate key value violates unique constraint");
});

Deno.test("los errores que ya están en español se dejan como están", () => {
  assertEquals(
    describeError(new Error("Outlook respondió 404 al leer el calendario del trabajo.")),
    "Outlook respondió 404 al leer el calendario del trabajo.",
  );
  assertEquals(describeError("texto suelto"), "texto suelto");
});
