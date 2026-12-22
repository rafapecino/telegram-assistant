// Aislamiento de los espacios compartidos con `panel-api` levantado de verdad: propietario, miembro, tercero y expulsado,
// cada uno con una sesión que sigue abierta. Cuentas y datos inventados; las invitaciones no se envían a nadie.
import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { UserFacingError } from "../functions/_shared/errors.ts";
import { buildContext } from "../functions/_shared/home.ts";
import { writeSpace } from "../functions/_shared/space-invitations.ts";
import { loadSpaces } from "../functions/_shared/spaces.ts";
import { check, createAccount, db, dbTest, psql } from "./helpers.ts";

const REST_URL = Deno.env.get("LOCAL_REST_URL") ?? "http://127.0.0.1:54330";
const context = (userId: string, now = new Date()) => buildContext(db, userId, now);
const only = async (userId: string) => (await loadSpaces(context(userId), false)).spaces[0];

/** Supabase en pequeño: la sesión «sesion-<id>» es de esa cuenta y el resto va a la base local. */
function serveSupabase() {
  return Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/auth/v1/user") {
      const id = request.headers.get("authorization")?.replace("Bearer sesion-", "");
      return id ? Response.json({ id, aud: "authenticated" }) : Response.json({ message: "no" }, { status: 401 });
    }
    const headers = new Headers(request.headers);
    headers.delete("authorization");
    headers.delete("host");
    const target = `${REST_URL}${url.pathname.replace("/rest/v1", "")}${url.search}`;
    return await fetch(target, { method: request.method, headers, body: request.body && await request.arrayBuffer() });
  });
}

type Call = (
  userId: string,
  resource: string,
  input?: object,
) => Promise<{ status: number; body: Record<string, unknown> }>;

async function withPanelApi(isEnabled: boolean, test: (call: Call) => Promise<void>) {
  const supabase = serveSupabase(), port = 54400 + Math.floor(Math.random() * 500);
  const index = new URL("../functions/panel-api/index.ts", import.meta.url).pathname;
  const server = new Deno.Command("deno", {
    args: ["run", "--quiet", "--allow-env", "--allow-net=127.0.0.1", index],
    env: {
      DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}`,
      SUPABASE_URL: `http://127.0.0.1:${supabase.addr.port}`,
      SUPABASE_SECRET_KEYS: '{"default":"clave-ficticia"}',
      SHARED_SPACES_ENABLED: String(isEnabled),
      NO_PROXY: "127.0.0.1",
    },
    stdout: "null",
    stderr: "null",
  }).spawn();
  const call: Call = async (userId, resource, input) => {
    const response = await fetch(`http://127.0.0.1:${port}/?resource=${resource}`, {
      method: input ? "POST" : "GET",
      headers: { authorization: `Bearer sesion-${userId}` },
      body: input && JSON.stringify(input),
    });
    return { status: response.status, body: await response.json() };
  };
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (
        await fetch(`http://127.0.0.1:${port}/`, { method: "OPTIONS" }).then((r) => r.body?.cancel(), () => "no") !==
          "no"
      ) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await test(call);
  } finally {
    server.kill();
    await server.status;
    await supabase.shutdown();
  }
}

dbTest("desactivada, la función no existe para nadie", async (ownerId) => {
  const stranger = await createAccount();
  await withPanelApi(false, async (call) => {
    assertEquals((await call(ownerId, "features")).body, { shared_spaces: false });
    assertEquals((await call(ownerId, "spaces")).status, 405);
    assertEquals((await call(ownerId, "spaces", { action: "create", name: "Piso", member: "Ana" })).status, 404);
    assertEquals((await call(stranger, "spaces")).status, 403);
  });
  assertEquals(check(await db.from("shared_spaces").select("id")), []);
});

dbTest("propietario, miembro, tercero y expulsado, con las sesiones abiertas", async (ownerId) => {
  const member = await createAccount(), stranger = await createAccount();
  check(await db.from("tasks").insert({ text: "Tarea personal inventada" }));
  await withPanelApi(true, async (call) => {
    assertEquals((await call(ownerId, "spaces", { action: "create", name: "Piso", member: "Ana Prueba" })).status, 200);
    const space = (await only(ownerId)).id;
    const write = (userId: string, input: object) => call(userId, "spaces", { space, ...input });
    await write(ownerId, { action: "add_item", kind: "shopping", text: "Anterior a la invitación" });
    const { body: { token } } = await write(ownerId, { action: "invite", role: "editor" });

    // Tercero: ni ve el espacio ni puede crear uno, y no se le dice que exista.
    assertEquals((await call(stranger, "spaces")).body, { canCreate: false, spaces: [] });
    for (const action of ["add_item", "invite", "delete", "leave", "remove_member"]) {
      const { status, body } = await write(stranger, {
        action,
        confirm: "BORRAR",
        kind: "task",
        text: "x",
        role: "editor",
      });
      assertEquals([status, body.error], [400, "Este espacio no existe o ya no tienes acceso."]);
    }
    assertEquals((await call(stranger, "spaces", { action: "create", name: "X", member: "X" })).status, 400);

    // Miembro: entra una vez, no ve lo anterior y no llega a nada personal.
    assertEquals((await call(member, "spaces", { action: "accept", token, member: "Berto Prueba" })).status, 200);
    assertEquals((await call(stranger, "spaces", { action: "accept", token, member: "Intruso" })).status, 400);
    assertEquals((await only(member)).items, []);
    assertEquals(
      (await write(member, { action: "add_item", kind: "expense", text: "Cena", amount: "30" })).status,
      200,
    );
    for (const resource of ["dashboard", "life", "expenses", "memory", "data_export", "email_import", "features"]) {
      const { status, body } = await call(member, resource);
      assertEquals([resource, status, Object.keys(body)], [resource, 403, ["error"]]);
    }
    assertEquals((await call(member, "chat", { message: "¿Qué tareas hay?" })).status, 403);
    for (const input of [{ action: "invite", role: "editor" }, { action: "delete", confirm: "BORRAR" }]) {
      assertEquals((await write(member, input)).body.error, "No tienes permiso para hacer eso en este espacio.");
    }
    const seen = JSON.stringify((await call(member, "spaces")).body);
    assertEquals([seen.includes(ownerId), seen.includes("Anterior"), seen.includes("personal")], [false, false, false]);

    // Solo mirar; después, fuera. La sesión es la misma y deja de valer en el acto.
    const me = (await only(member)).me, item = (await only(member)).items[0].id;
    await write(ownerId, { action: "set_role", member: me, role: "viewer" });
    assertEquals((await write(member, { action: "add_item", kind: "task", text: "x" })).status, 400);
    const { body: spare } = await write(ownerId, { action: "invite", role: "editor" });
    await write(ownerId, { action: "remove_member", member: me });
    assertEquals((await call(member, "spaces")).body, { canCreate: false, spaces: [] });
    for (const input of [{ action: "delete_item", id: item }, { action: "add_item", kind: "task", text: "x" }]) {
      assertEquals((await write(member, input)).body.error, "Este espacio no existe o ya no tienes acceso.");
    }
    // Tampoco con un enlace que tuviera guardado.
    assertEquals((await call(member, "spaces", { action: "accept", token: spare.token, member: "Berto" })).status, 400);
    // El propietario conserva las cuentas de quien se fue.
    const { balances, items } = await only(ownerId);
    assertEquals([items.length, balances.map((row) => [row.name, row.amount])], [2, [["Ana Prueba", -15], [
      "Berto Prueba",
      15,
    ]]]);
  });
});

dbTest("una invitación caduca, se anula, sirve una vez y no se guarda en claro", async (ownerId) => {
  const [first, second] = [await createAccount(), await createAccount()];
  await writeSpace(context(ownerId), { action: "create", name: "Viaje", member: "Ana" }, true);
  const space = (await only(ownerId)).id;
  const invite = async (values = {}) =>
    (await writeSpace(context(ownerId), { action: "invite", space, role: "editor", days: 1, ...values }, true)).token!;
  const accept = (userId: string, token: string, now = new Date()) =>
    writeSpace(context(userId, now), { action: "accept", token, member: "Persona" }, false);

  const token = await invite();
  assertEquals((await psql("select token_hash from public.space_invitations")).includes(token), false);
  const later = new Date(Date.now() + 3 * 86_400_000);
  await assertRejects(() => accept(first, token, later), UserFacingError, "caducado");
  const [{ id }] = (await only(ownerId)).invitations;
  await writeSpace(context(ownerId), { action: "revoke_invitation", space, id }, true);
  await assertRejects(() => accept(first, token), UserFacingError, "anulado");

  const shared = await invite({ sharesHistory: true });
  const results = await Promise.allSettled([accept(first, shared), accept(second, shared)]);
  assertEquals(results.map(({ status }) => status).toSorted(), ["fulfilled", "rejected"]);
  // Usarla dos veces la misma persona no gasta una nueva.
  const again = await invite(), winner = results[0].status === "fulfilled" ? first : second;
  await assertRejects(() => accept(winner, again), UserFacingError, "Ya estás");
  assertEquals((await only(ownerId)).invitations.length, 1);
});

dbTest("quien entra después no paga lo de antes, y ver lo anterior solo si se eligió", async (ownerId) => {
  const [full, partial] = [await createAccount(), await createAccount()];
  await writeSpace(context(ownerId), { action: "create", name: "Piso", member: "Ana" }, true);
  const space = (await only(ownerId)).id;
  const write = (userId: string, input: object) => writeSpace(context(userId), { space, ...input }, userId === ownerId);
  const join = async (userId: string, member: string, sharesHistory: boolean) => {
    const { token } = await write(ownerId, { action: "invite", role: "editor", sharesHistory });
    await write(userId, { action: "accept", token, member });
  };
  await join(full, "Berto", true);
  await write(ownerId, { action: "add_item", kind: "expense", text: "Luz", amount: 40 });
  await join(partial, "Carla", false);
  assertEquals((await only(full)).items.map(({ text }) => text), ["Luz"]);
  assertEquals([(await only(partial)).items, (await only(partial)).balances], [[], []]);
  await assertRejects(
    async () => write(partial, { action: "delete_item", id: (await only(full)).items[0].id }),
    UserFacingError,
    "Ya no existe",
  );
  const { me } = await only(ownerId);
  await write(full, { action: "settle", member: me, amount: 20 });
  assertEquals((await only(ownerId)).balances, []);
  // Un gasto lo borra quien lo apuntó o quien creó el espacio.
  const [, payment] = (await only(full)).items;
  await assertRejects(() => write(partial, { action: "delete_item", id: payment.id }), UserFacingError, "Solo puede");
  // Borrar pide confirmación y se lo lleva todo.
  await assertRejects(() => write(ownerId, { action: "delete" }), UserFacingError, "BORRAR");
  await write(ownerId, { action: "delete", confirm: "BORRAR" });
  assertEquals(check(await db.from("space_items").select("id")), []);
  const denied = await psql("set role authenticated; select count(*) from public.space_items").catch(String);
  assertStringIncludes(denied, "permission denied");
});
