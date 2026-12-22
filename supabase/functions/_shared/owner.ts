// De quién son los datos en Telegram y en las tareas programadas, donde no hay sesión del panel. Telegram ya ha
// comprobado que escribe TELEGRAM_USER_ID, y el panel solo admite una cuenta: esa es la dueña.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";

export async function loadOwnerId(db: SupabaseClient): Promise<string> {
  const { data, error } = await db.from("panel_users").select("user_id").limit(2);
  if (error) throw new Error(`No se pudo leer la cuenta del panel: ${error.message}`);
  // Con ninguna o con varias no se adivina de quién es el aviso.
  if (data?.length !== 1) throw new Error("El panel debe tener exactamente una cuenta para mandar avisos.");
  return data[0].user_id;
}
