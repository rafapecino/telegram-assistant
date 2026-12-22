// Pedidos: su cargo en el banco, el plazo para devolverlos y el reembolso. Un pedido nunca crea un gasto: solo se une al que
// trae el banco, así no se cuenta dos veces.
import type { Candidate, Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { euros } from "./expenses.ts";
import {
  type Input,
  readChoice,
  readDate,
  readId,
  readOptionalAmount,
  readOptionalDate,
  readOptionalText,
  readText,
} from "./fields.ts";
import { loadMovementsSince } from "./finance-insights.ts";
import { addDaysToDate, describeDate, madridLocalToUtc } from "./madrid-time.ts";
import { isSameMerchant, type Movement } from "./merchants.ts";
import { deleteOwned, findOwned, insertOwned, listOwned, type OwnedTable, updateOwned } from "./owned.ts";
import { comparable } from "./text.ts";

const STATUSES = ["open", "received", "returning", "returned"] as const;
export interface Order {
  id: number;
  merchant: string;
  item: string | null;
  amount: number | null;
  ordered_on: string;
  return_by: string | null;
  status: typeof STATUSES[number];
  returning_since: string | null;
  expense_id: number | null;
  refund_income_id: number | null;
  reference: string | null;
}
export const ORDERS: OwnedTable<Order> = {
  table: "orders",
  columns: "id,merchant,item,amount,ordered_on,return_by,status,returning_since,expense_id,refund_income_id,reference",
  what: "el pedido",
  order: "ordered_on",
};

/** Un cobro se retrasa hasta el envío; a veces entra un par de días antes de la fecha apuntada. */
const CHARGE_DAYS = 45;
const DAYS_BEFORE = 3;
const RETURN_NOTICE_DAYS = 3;
const REFUND_LATE_DAYS = 14;

export const orderName = ({ merchant, item }: Pick<Order, "merchant" | "item">) =>
  item ? `«${item}» de ${merchant}` : `el pedido de ${merchant}`;

/** El movimiento con el mismo comercio y el mismo importe, solo si no hay dudas entre varios. */
export function findCharge(
  order: Pick<Order, "merchant" | "amount">,
  movements: Movement[],
  used: Set<number>,
  from: string,
  to: string,
): Movement | null {
  if (order.amount === null) return null;
  const matches = movements.filter((row) =>
    !used.has(row.id) && row.currency === "EUR" && row.booking_date >= from && row.booking_date <= to &&
    Math.abs(Number(row.amount) - Number(order.amount)) < 0.005 && isSameMerchant(order.merchant, row.description)
  );
  return matches.length === 1 ? matches[0] : null;
}

/** Une cada pedido con su cargo y, si se está devolviendo, con su reembolso. */
async function reconcile(context: Context, orders: Order[]): Promise<Order[]> {
  const { db, ownerId, today } = context;
  const isWaiting = (order: Order) =>
    order.amount !== null && (order.expense_id === null || order.status === "returning");
  const waiting = orders.filter(isWaiting);
  if (!waiting.length) return orders;
  const from = addDaysToDate(waiting.map((order) => order.ordered_on).sort()[0], -DAYS_BEFORE);
  const columns = "id,booking_date,amount,currency,description";
  const [expenses, incomes] = await Promise.all([
    loadMovementsSince(db, "expenses", columns, from),
    loadMovementsSince(db, "incomes", columns, from),
  ]) as unknown as Movement[][];
  const charges = new Set(orders.flatMap((order) => order.expense_id ?? []));
  const refunds = new Set(orders.flatMap((order) => order.refund_income_id ?? []));
  const result: Order[] = [];
  for (const order of orders) {
    const changes: Partial<Order> = {}, start = addDaysToDate(order.ordered_on, -DAYS_BEFORE);
    const charge = order.expense_id === null &&
      findCharge(order, expenses, charges, start, addDaysToDate(order.ordered_on, CHARGE_DAYS));
    if (charge) charges.add(changes.expense_id = charge.id);
    const refund = order.status === "returning" && findCharge(order, incomes, refunds, order.returning_since!, today);
    if (refund) Object.assign(changes, { status: "returned", refund_income_id: refund.id }), refunds.add(refund.id);
    result.push(Object.keys(changes).length ? await updateOwned(db, ownerId, ORDERS, order.id, changes) : order);
  }
  return result;
}

export const loadOrders = async (context: Context): Promise<Order[]> =>
  (await reconcile(context, await listOwned(context.db, context.ownerId, ORDERS))).reverse();

export function readOrder(input: Input, today: string) {
  const ordered_on = readOptionalDate(input.ordered_on, "la fecha del pedido") ?? today;
  if (ordered_on > today) throw new UserFacingError("La fecha del pedido no puede ser futura.");
  const return_by = readOptionalDate(input.return_by, "el plazo de devolución");
  if (return_by && return_by < ordered_on) throw new UserFacingError("El plazo acaba antes de la fecha del pedido.");
  return {
    merchant: readText(input.merchant, "la tienda", 100),
    item: readOptionalText(input.item, "qué has pedido", 200),
    amount: readOptionalAmount(input.amount),
    ordered_on,
    return_by,
    reference: readOptionalText(input.reference, "la referencia", 80),
  };
}

/** El mismo pedido apuntado dos veces es uno: misma tienda y referencia. */
export async function createOrder({ db, ownerId, today }: Context, input: Input): Promise<Order> {
  const order = readOrder(input, today);
  const known = order.reference &&
    (await listOwned(db, ownerId, ORDERS)).find((saved) =>
      comparable(saved.reference ?? "") === comparable(order.reference!) &&
      isSameMerchant(saved.merchant, order.merchant)
    );
  if (known) throw new UserFacingError(`Ese pedido ya está apuntado: ${orderName(known)}.`);
  return await insertOwned(db, ownerId, ORDERS, order);
}

export async function writeOrder(context: Context, input: Input): Promise<void> {
  const { db, ownerId, today } = context;
  if (input.action === "create") return void await createOrder(context, input);
  const order = await findOwned(db, ownerId, ORDERS, readId(input.id));
  if (input.action === "delete") return await deleteOwned(db, ownerId, ORDERS, order.id);
  if (input.action === "status") {
    const status = readChoice(input.status, STATUSES, "cómo va el pedido");
    const returning_since = status === "returning" ? today : order.returning_since;
    return void await updateOwned(db, ownerId, ORDERS, order.id, { status, returning_since });
  }
  if (input.action === "edit") {
    const { reference: _reference, ...changes } = readOrder(input, today);
    // Con otro importe, el cargo unido ya no es el suyo: se vuelve a buscar.
    const isSameAmount = Number(changes.amount) === Number(order.amount);
    const values = isSameAmount ? changes : { ...changes, expense_id: null };
    return void await updateOwned(db, ownerId, ORDERS, order.id, values);
  }
  throw new UserFacingError("No sé qué hacer con ese pedido.");
}

/** El fin del plazo, si se conoce, y los reembolsos que tardan. Resuelto uno, su aviso se retira. */
export async function orderNotices(context: Context): Promise<Candidate[]> {
  const { today } = context;
  return (await loadOrders(context)).flatMap((order): Candidate[] => {
    const common = { topic: "orders" as const, sources: ["tus pedidos", "tus movimientos"], section: "deliveries" };
    const isKept = order.status === "open" || order.status === "received";
    const isDue = order.return_by && order.return_by >= today &&
      addDaysToDate(order.return_by, -RETURN_NOTICE_DAYS) <= today;
    if (isKept && isDue) {
      return [{
        ...common,
        key: `order:return:${order.id}:${order.return_by}`,
        series: "order_returns",
        title: `Puedes devolver ${orderName(order)} hasta el ${describeDate(order.return_by!)}`,
        reason: `Lo pediste el ${describeDate(order.ordered_on)} y ese es el plazo que apuntaste.`,
        priority: 45,
        validUntil: madridLocalToUtc(`${addDaysToDate(order.return_by!, 1)}T00:00`),
      }];
    }
    if (order.status !== "returning" || addDaysToDate(order.returning_since!, REFUND_LATE_DAYS) > today) return [];
    return [{
      ...common,
      key: `order:refund:${order.id}`,
      series: "order_refunds",
      title: `No veo el reembolso de ${orderName(order)}${
        order.amount ? ` (${euros.format(Number(order.amount))})` : ""
      }`,
      reason: `Lo devolviste el ${describeDate(order.returning_since!)} y no hay ningún ingreso igual de esa tienda.`,
      priority: 40,
    }];
  });
}

export const ORDER_INTENT_FORMAT =
  "Pedido o compra por internet que ha hecho y espera recibir («he pedido unas zapatillas en Zalando por 60 €, puedo " +
  'devolverlas hasta el 20»): {"intent": "order", "action": "create", "merchant": "Zalando", "item": "zapatillas" o ' +
  'null, "amount": 60 o null, "ordered_on": "YYYY-MM-DD" o null si es hoy, "return_by": "YYYY-MM-DD" o null si no lo ' +
  'dice, "reference": null}. Ver sus pedidos y devoluciones: {"intent": "order", "action": "list"}';

export type OrderRequest = { kind: "order"; raw: Input };

const STATUS_NAMES = { open: "en camino", received: "recibido", returning: "devolviéndose", returned: "devuelto" };

function describeOrder(order: Order): string {
  const amount = order.amount ? `, ${euros.format(Number(order.amount))}` : "";
  const charge = order.expense_id ? ", cargado en el banco" : "";
  const due = order.return_by && order.status !== "returned"
    ? `, devolución hasta el ${describeDate(order.return_by)}`
    : "";
  return `• ${order.item ?? order.merchant}${order.item ? ` (${order.merchant})` : ""}: ${
    STATUS_NAMES[order.status]
  }${amount}${charge}${due}`;
}

export async function replyToOrder(context: Context, { raw }: OrderRequest): Promise<string> {
  if (raw.action !== "list") {
    const order = await createOrder(context, raw);
    const due = order.return_by ? ` Plazo de devolución: ${describeDate(order.return_by)}.` : "";
    return `Pedido apuntado: ${orderName(order)}.${due} El gasto lo traerá el banco: no lo he sumado.`;
  }
  const orders = (await loadOrders(context)).filter((order) => order.status !== "returned").slice(0, 15);
  return orders.length ? ["Tus pedidos:", ...orders.map(describeOrder)].join("\n") : "No tienes pedidos en marcha.";
}
