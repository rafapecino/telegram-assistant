/**
 * Error con un mensaje pensado para el usuario (un dato no válido, o algo que puede arreglar él). El panel solo
 * enseña el mensaje de estos errores: el de los demás puede llevar detalles internos de Google, Groq o la base de
 * datos.
 */
export class UserFacingError extends Error {
  override name = "UserFacingError";
}

/**
 * Texto claro para el usuario a partir de cualquier error. Los del entorno llegan en inglés y sin decir qué falló
 * («Signal timed out.»), y los de la base de datos son objetos que no heredan de Error y se leían como «[object Object]».
 * De un fallo de conexión solo se da el servidor: la URL puede llevar claves en la consulta.
 */
export function describeError(error: unknown): string {
  if (error instanceof Error && error.name === "TimeoutError") return "El servicio no respondió a tiempo.";
  if (error instanceof SyntaxError) return "El servicio respondió con datos que no se entienden.";
  if (isDatabaseError(error)) return `La base de datos dio un error: ${error.message}`;
  // fetch rechaza con TypeError cuando no llega al servidor (DNS, conexión cortada).
  if (error instanceof TypeError && /error sending request|fetch failed/i.test(error.message)) {
    const host = error.message.match(/https?:\/\/([^/\s?:)]+)/)?.[1];
    return host ? `No se pudo conectar con ${host}.` : "No se pudo conectar con el servicio.";
  }
  return error instanceof Error ? error.message : String(error);
}

/** Supabase devuelve los errores de la base de datos como objetos con `message`, `details`, `hint` y `code`. */
function isDatabaseError(error: unknown): error is { message: string } {
  return typeof error === "object" && error !== null && "code" in error && "details" in error &&
    typeof (error as { message?: unknown }).message === "string";
}
