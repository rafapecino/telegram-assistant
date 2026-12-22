// Espacios compartidos: compras, tareas y gastos entre varias personas, sin nada del espacio personal. Cada petición
// vuelve a mirar en la base si la cuenta sigue dentro y con qué permiso: a quien se expulsa le deja de valer la sesión que
// ya tenía abierta. Desactivado salvo SHARED_SPACES_ENABLED=true.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import type { Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { type Input, readAmount, readChoice, readId, readText } from "./fields.ts";

export type Role = "owner" | "editor" | "viewer";
export interface Member {
  id: number;
  space_id: string;
  user_id: string | null;
  role: Role;
  display_name: string;
  sees_from: string | null;
  removed_at: string | null;
}
interface Item {
  id: number;
  kind: "shopping" | "task" | "expense";
  text: string;
  is_done: boolean;
  amount: number | null;
  created_by: number;
  participants: number[];
  created_at: string;
}

const MEMBER_COLUMNS = "id,space_id,user_id,role,display_name,sees_from,removed_at";
const ITEM_COLUMNS = "id,kind,text,is_done,amount,created_by,participants,created_at";
const MAX_SPACES = 10;
/** Tope de filas de una lectura: por encima, las cuentas saldrían mal sin avisar. */
const MAX_ITEMS = 1000;
const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };
/** Lo mismo para un espacio que no existe que para uno ajeno: no se confirma cuál es. */
const NO_ACCESS = "Este espacio no existe o ya no tienes acceso.";

export const areSpacesEnabled = () => Deno.env.get("SHARED_SPACES_ENABLED") === "true";

export function rows<T>({ data, error }: { data: unknown; error: { message: string } | null }): T[] {
  if (error) throw new Error(`Fallo en un espacio compartido: ${error.message}`);
  return (data ?? []) as T[];
}

const activeMemberships = async (db: SupabaseClient, userId: string): Promise<Member[]> =>
  rows(await db.from("space_members").select(MEMBER_COLUMNS).eq("user_id", userId).is("removed_at", null).order("id"));

export const isSpaceMember = async (db: SupabaseClient, userId: string) =>
  (await activeMemberships(db, userId)).length > 0;

const loadMembers = async (db: SupabaseClient, spaceId: string): Promise<Member[]> =>
  rows(await db.from("space_members").select(MEMBER_COLUMNS).eq("space_id", spaceId).order("id"));

const isActive = (member: Member) => member.removed_at === null && member.user_id !== null;

/** Quién es esta cuenta en el espacio, si está dentro y su permiso llega. */
export async function requireRole({ db, ownerId }: Context, spaceId: unknown, minimum: Role): Promise<Member> {
  const member = (await activeMemberships(db, ownerId)).find((row) => row.space_id === spaceId);
  if (!member) throw new UserFacingError(NO_ACCESS);
  if (RANK[member.role] < RANK[minimum]) throw new UserFacingError("No tienes permiso para hacer eso en este espacio.");
  return member;
}

const canSee = (member: Member, item: Item) =>
  member.sees_from === null || Date.parse(item.created_at) >= Date.parse(member.sees_from);

/** Lo que cada uno ha puesto menos su parte, en céntimos: positivo si le deben. Los céntimos sueltos, a los primeros. */
export function balancesOf(items: Pick<Item, "amount" | "created_by" | "participants">[]): Map<number, number> {
  const balances = new Map<number, number>();
  const add = (id: number, cents: number) => balances.set(id, (balances.get(id) ?? 0) + cents);
  for (const { amount, created_by, participants } of items) {
    if (amount === null) continue;
    const total = Math.round(Number(amount) * 100), share = Math.floor(total / participants.length);
    add(created_by, total);
    participants.toSorted((a, b) => a - b).forEach((id, index) =>
      add(id, -share - (index < total - share * participants.length ? 1 : 0))
    );
  }
  return balances;
}

/** A quien no ve lo anterior solo se le da su saldo: con el de los demás se deduciría lo que no se le enseña. */
function visibleBalances(me: Member, members: Member[], items: Item[]) {
  const balances = balancesOf(items);
  return members.filter((row) => (row.id === me.id || me.sees_from === null) && balances.get(row.id))
    .map((row) => ({ member_id: row.id, name: row.display_name, amount: balances.get(row.id)! / 100 }));
}

async function describeSpace({ db, now }: Context, me: Member) {
  const [members, items, spaces, invitations] = await Promise.all([
    loadMembers(db, me.space_id),
    db.from("space_items").select(ITEM_COLUMNS).eq("space_id", me.space_id).order("id").limit(MAX_ITEMS)
      .then((result) => rows<Item>(result)),
    db.from("shared_spaces").select("name").eq("id", me.space_id).then((result) => rows<{ name: string }>(result)),
    me.role !== "owner" ? [] : db.from("space_invitations").select("id,role,expires_at").eq("space_id", me.space_id)
      .is("accepted_at", null).is("revoked_at", null).gt("expires_at", now.toISOString()).order("id")
      .then((result) => rows<{ id: number; role: Role; expires_at: string }>(result)),
  ]);
  const visible = items.filter((item) => canSee(me, item));
  // De quien salió antes de que uno entrara no se da ni el nombre, salvo que firme algo que sí ve.
  const authors = new Set(visible.map((item) => item.created_by));
  return {
    id: me.space_id,
    name: spaces[0]?.name ?? "",
    role: me.role,
    me: me.id,
    seesFrom: me.sees_from,
    members: members.filter((row) => isActive(row) || authors.has(row.id))
      .map((row) => ({ id: row.id, name: row.display_name, role: row.role, isActive: isActive(row) })),
    items: visible.map(({ participants: _, ...item }) => item),
    balances: visibleBalances(me, members, items),
    invitations,
  };
}

export async function loadSpaces(context: Context, canCreate: boolean) {
  const mine = await activeMemberships(context.db, context.ownerId);
  return { canCreate, spaces: await Promise.all(mine.map((member) => describeSpace(context, member))) };
}

async function createSpace(context: Context, input: Input): Promise<void> {
  const { db, ownerId } = context;
  const name = readText(input.name, "el nombre del espacio", 60),
    display_name = readText(input.member, "tu nombre", 40);
  if ((await activeMemberships(db, ownerId)).length >= MAX_SPACES) throw new UserFacingError("Ya tienes 10 espacios.");
  const [space] = rows<{ id: string }>(
    await db.from("shared_spaces").insert({ name, created_by: ownerId }).select("id"),
  );
  try {
    const owner = { space_id: space.id, user_id: ownerId, role: "owner", display_name };
    rows(await db.from("space_members").insert(owner));
  } catch (error) {
    rows(await db.from("shared_spaces").delete().eq("id", space.id));
    throw error;
  }
}

async function insertItem({ db }: Context, item: Record<string, unknown> & { space_id: string }): Promise<void> {
  const { count, error } = await db.from("space_items").select("id", { count: "exact", head: true })
    .eq("space_id", item.space_id);
  if (error) throw new Error(`No se pudo contar lo del espacio: ${error.message}`);
  if ((count ?? 0) >= MAX_ITEMS) {
    throw new UserFacingError("Este espacio está lleno. Borra compras o tareas ya hechas.");
  }
  rows(await db.from("space_items").insert(item));
}

async function addItem(context: Context, input: Input): Promise<void> {
  const me = await requireRole(context, input.space, "editor");
  const kind = readChoice(input.kind, ["shopping", "task", "expense"] as const, "si es compra, tarea o gasto");
  const item = { space_id: me.space_id, created_by: me.id, kind, text: readText(input.text, "qué es", 200) };
  if (kind !== "expense") return await insertItem(context, item);
  // Quien solo mira no gasta: no entra en el reparto.
  const sharing = (await loadMembers(context.db, me.space_id)).filter((row) => isActive(row) && row.role !== "viewer");
  const participants = sharing.map((row) => row.id);
  await insertItem(context, { ...item, amount: readAmount(input.amount), participants });
}

/** Un pago entre dos es un gasto de quien paga que le toca entero a quien cobra. */
async function settle(context: Context, input: Input): Promise<void> {
  const me = await requireRole(context, input.space, "editor"), to = readId(input.member);
  const receiver = (await loadMembers(context.db, me.space_id)).find((row) => row.id === to && isActive(row));
  if (!receiver || receiver.id === me.id) throw new UserFacingError("Elige a quién has pagado.");
  await insertItem(context, {
    space_id: me.space_id,
    created_by: me.id,
    kind: "expense",
    text: `Pago a ${receiver.display_name}`,
    amount: readAmount(input.amount),
    participants: [receiver.id],
  });
}

async function findItem(context: Context, me: Member, id: unknown): Promise<Item> {
  const found = rows<Item>(
    await context.db.from("space_items").select(ITEM_COLUMNS).eq("space_id", me.space_id).eq("id", readId(id)),
  );
  if (!found.length || !canSee(me, found[0])) throw new UserFacingError("Ya no existe. Actualiza la página.");
  return found[0];
}

async function changeItem(context: Context, input: Input): Promise<void> {
  const me = await requireRole(context, input.space, "editor"), item = await findItem(context, me, input.id);
  const target = () => context.db.from("space_items");
  if (input.action === "check_item") {
    if (item.kind === "expense") throw new UserFacingError("Un gasto no se marca como hecho.");
    const changes = { is_done: input.isDone === true };
    return void rows(await target().update(changes).eq("space_id", me.space_id).eq("id", item.id));
  }
  // Borrar un gasto cambia lo que deben los demás.
  if (item.kind === "expense" && item.created_by !== me.id && me.role !== "owner") {
    throw new UserFacingError("Solo puede borrar un gasto quien lo apuntó o quien creó el espacio.");
  }
  rows(await target().delete().eq("space_id", me.space_id).eq("id", item.id));
}

/** Al salir alguien se anulan los enlaces pendientes: podría tener uno guardado y volver a entrar. */
async function closeMembership({ db, now }: Context, member: Member): Promise<void> {
  const at = now.toISOString();
  rows(await db.from("space_members").update({ removed_at: at }).eq("id", member.id));
  rows(
    await db.from("space_invitations").update({ revoked_at: at }).eq("space_id", member.space_id)
      .is("accepted_at", null).is("revoked_at", null),
  );
}

async function changeMember(context: Context, input: Input): Promise<void> {
  const me = await requireRole(context, input.space, "owner"), id = readId(input.member);
  const member = (await loadMembers(context.db, me.space_id)).find((row) => row.id === id && isActive(row));
  if (!member || member.role === "owner") {
    throw new UserFacingError("Esa persona ya no está o es quien creó el espacio.");
  }
  if (input.action === "remove_member") return await closeMembership(context, member);
  const role = readChoice(input.role, ["editor", "viewer"] as const, "un permiso");
  rows(await context.db.from("space_members").update({ role }).eq("id", member.id));
}

async function leave(context: Context, input: Input): Promise<void> {
  const me = await requireRole(context, input.space, "viewer");
  if (me.role === "owner") throw new UserFacingError("Creaste este espacio: puedes borrarlo, no salir de él.");
  await closeMembership(context, me);
}

async function deleteSpace(context: Context, input: Input): Promise<void> {
  const me = await requireRole(context, input.space, "owner");
  if (input.confirm !== "BORRAR") throw new UserFacingError("Escribe BORRAR para confirmarlo.");
  rows(await context.db.from("shared_spaces").delete().eq("id", me.space_id));
}

export const SPACE_ACTIONS: Record<string, (context: Context, input: Input) => Promise<void>> = {
  create: createSpace,
  delete: deleteSpace,
  add_item: addItem,
  settle,
  check_item: changeItem,
  delete_item: changeItem,
  remove_member: changeMember,
  set_role: changeMember,
  leave,
};
