// Lecturas y escrituras de las tablas con dueño. Todas filtran por `owner_id`: pedir el registro de otra cuenta responde
// igual que pedir uno que no existe.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { UserFacingError } from "./errors.ts";

export interface OwnedTable<Row> {
  table: string;
  columns: string;
  /** Para los mensajes: «No se pudo leer <what>». */
  what: string;
  order?: string;
  /** Solo para fijar el tipo de fila. */
  row?: Row;
}

const NOT_FOUND = "Ya no existe. Actualiza la página.";

export async function listOwned<Row>(
  db: SupabaseClient,
  ownerId: string,
  source: OwnedTable<Row>,
  filters: Record<string, unknown> = {},
): Promise<Row[]> {
  const { data, error } = await db.from(source.table).select(source.columns).eq("owner_id", ownerId).match(filters)
    .order(source.order ?? "id").limit(1000);
  if (error) throw new Error(`No se pudo leer ${source.what}: ${error.message}`);
  return (data ?? []) as Row[];
}

export async function findOwned<Row>(
  db: SupabaseClient,
  ownerId: string,
  source: OwnedTable<Row>,
  id: number,
): Promise<Row> {
  const [row] = await listOwned(db, ownerId, source, { id });
  if (!row) throw new UserFacingError(NOT_FOUND);
  return row;
}

export async function insertOwned<Row>(
  db: SupabaseClient,
  ownerId: string,
  source: OwnedTable<Row>,
  values: Record<string, unknown>,
): Promise<Row> {
  const { data, error } = await db.from(source.table).insert({ ...values, owner_id: ownerId }).select(source.columns)
    .single();
  if (error) throw new Error(`No se pudo guardar ${source.what}: ${error.message}`);
  return data as Row;
}

export async function updateOwned<Row>(
  db: SupabaseClient,
  ownerId: string,
  source: OwnedTable<Row>,
  id: number,
  changes: Record<string, unknown>,
): Promise<Row> {
  const { data, error } = await db.from(source.table).update(changes).eq("owner_id", ownerId).eq("id", id)
    .select(source.columns).maybeSingle();
  if (error) throw new Error(`No se pudo cambiar ${source.what}: ${error.message}`);
  if (!data) throw new UserFacingError(NOT_FOUND);
  return data as Row;
}

export async function deleteOwned<Row>(
  db: SupabaseClient,
  ownerId: string,
  source: OwnedTable<Row>,
  id: number,
): Promise<void> {
  const { data, error } = await db.from(source.table).delete().eq("owner_id", ownerId).eq("id", id).select("id");
  if (error) throw new Error(`No se pudo borrar ${source.what}: ${error.message}`);
  if (!data?.length) throw new UserFacingError(NOT_FOUND);
}
