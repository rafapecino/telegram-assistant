// Invitaciones a un espacio: un enlace de un solo uso, que caduca y se puede anular. No se envía a nadie: lo comparte quien
// invita. En la base solo queda su huella.
import type { Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { type Input, readChoice, readId, readInteger, readText } from "./fields.ts";
import { addDaysToDate, madridLocalToUtc } from "./madrid-time.ts";
import { type Member, requireRole, rows, SPACE_ACTIONS } from "./spaces.ts";

const DEFAULT_DAYS = 7;
const MAX_DAYS = 30;
const NOT_VALID = "Esta invitación no vale: ha caducado, se ha anulado o ya se ha usado. Pide otra.";

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return toHex(new Uint8Array(digest));
}

async function invite(context: Context, input: Input) {
  const me = await requireRole(context, input.space, "owner");
  const role = readChoice(input.role, ["editor", "viewer"] as const, "un permiso");
  const days = input.days === undefined ? DEFAULT_DAYS : readInteger(input.days, "los días que vale", 1, MAX_DAYS);
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  rows(
    await context.db.from("space_invitations").insert({
      space_id: me.space_id,
      role,
      token_hash: await hashToken(token),
      // Lo de antes solo se comparte si se elige.
      shares_history: input.sharesHistory === true,
      expires_at: madridLocalToUtc(`${addDaysToDate(context.today, days + 1)}T00:00`).toISOString(),
    }),
  );
  return { token };
}

async function revokeInvitation(context: Context, input: Input): Promise<void> {
  const me = await requireRole(context, input.space, "owner");
  rows(
    await context.db.from("space_invitations").update({ revoked_at: context.now.toISOString() })
      .eq("space_id", me.space_id).eq("id", readId(input.id)).is("accepted_at", null),
  );
}

interface Invitation {
  id: number;
  space_id: string;
  role: "editor" | "viewer";
  shares_history: boolean;
}

/** Se queda la invitación en una sola orden: si dos personas abren el enlace a la vez, entra una. */
async function claim({ db, now }: Context, token: string): Promise<Invitation> {
  const at = now.toISOString();
  const [invitation] = rows<Invitation>(
    await db.from("space_invitations").update({ accepted_at: at }).eq("token_hash", await hashToken(token))
      .is("accepted_at", null).is("revoked_at", null).gt("expires_at", at).select("id,space_id,role,shares_history"),
  );
  if (!invitation) throw new UserFacingError(NOT_VALID);
  return invitation;
}

async function accept(context: Context, input: Input): Promise<void> {
  const { db, ownerId, now } = context, display_name = readText(input.member, "tu nombre", 40);
  const invitation = await claim(context, readText(input.token, "la invitación", 100));
  try {
    const [previous] = rows<Member>(
      await db.from("space_members").select("id,removed_at").eq("space_id", invitation.space_id).eq("user_id", ownerId),
    );
    if (previous && previous.removed_at === null) throw new UserFacingError("Ya estás en este espacio.");
    const values = {
      space_id: invitation.space_id,
      user_id: ownerId,
      role: invitation.role,
      display_name,
      sees_from: invitation.shares_history ? null : now.toISOString(),
      removed_at: null,
    };
    rows(await db.from("space_members").upsert(values, { onConflict: "space_id,user_id" }));
  } catch (error) {
    // No ha entrado nadie: el enlace sigue sirviendo.
    rows(await db.from("space_invitations").update({ accepted_at: null }).eq("id", invitation.id));
    throw error;
  }
}

const INVITATION_ACTIONS: Record<string, (context: Context, input: Input) => Promise<{ token: string } | void>> = {
  invite,
  revoke_invitation: revokeInvitation,
  accept,
};

/** Crear espacios es solo de quien tiene panel; a los demás se les invita. */
export async function writeSpace(context: Context, input: Input, canCreate: boolean): Promise<{ token?: string }> {
  const name = String(input.action), actions = { ...SPACE_ACTIONS, ...INVITATION_ACTIONS };
  if (!Object.hasOwn(actions, name)) throw new UserFacingError("No sé qué hacer en el espacio.");
  if (name === "create" && !canCreate) throw new UserFacingError("Tu cuenta no puede crear espacios.");
  return await actions[name](context, input) ?? {};
}
