// Las categorías que el usuario corrige a mano se recuerdan por comercio: así el modelo no repite el mismo fallo en la
// siguiente importación, y de paso se le pregunta por menos gastos.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { UserFacingError } from "./errors.ts";
import { merchantKey } from "./merchants.ts";

export type KnownCategories = Map<string, string>;

export async function loadMerchantCategories(db: SupabaseClient, ownerId: string): Promise<KnownCategories> {
  const { data, error } = await db.from("merchant_categories").select("merchant_key, category").eq("owner_id", ownerId);
  if (error) throw new Error(`No se pudieron leer las categorías por comercio: ${error.message}`);
  return new Map((data ?? []).map((row) => [row.merchant_key, row.category]));
}

/** La categoría ya conocida de cada gasto, o null si el comercio no se ha corregido nunca. */
export function knownCategoriesFor(descriptions: string[], known: KnownCategories): (string | null)[] {
  return descriptions.map((description) => known.get(merchantKey(description)) ?? null);
}

/**
 * Cambia la categoría de un gasto y la recuerda para su comercio. Los gastos ya guardados de ese comercio no se tocan:
 * solo este y los que lleguen después. `category` ya viene validada contra la lista de categorías.
 */
export async function changeExpenseCategory(
  db: SupabaseClient,
  ownerId: string,
  expenseId: number,
  category: string,
): Promise<{ merchant: string }> {
  const { data: expense, error } = await db.from("expenses").select("description").eq("id", expenseId).maybeSingle();
  if (error) throw new Error(`No se pudo leer el gasto: ${error.message}`);
  if (!expense) throw new UserFacingError("Ese gasto ya no existe. Actualiza la página.");
  const key = merchantKey(expense.description);
  const { error: updateError } = await db.from("expenses").update({ category }).eq("id", expenseId);
  if (updateError) throw new Error(`No se pudo cambiar la categoría: ${updateError.message}`);
  // Un concepto sin letras (solo números) no identifica ningún comercio: se cambia este gasto y no se recuerda.
  if (!key) return { merchant: "" };
  const { error: rememberError } = await db.from("merchant_categories").upsert(
    { owner_id: ownerId, merchant_key: key, category, updated_at: new Date().toISOString() },
    { onConflict: "owner_id,merchant_key" },
  );
  if (rememberError) throw new Error(`No se pudo recordar la categoría: ${rememberError.message}`);
  return { merchant: key };
}
