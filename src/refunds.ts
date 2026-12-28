import { z } from "zod";
import { logOp } from "./audit.ts";
import { ShopError } from "./errors.ts";
import { hmac } from "./hmac.ts";
import { isConflict, type Mcp } from "./mcp.ts";
import { formatMoney } from "./model.ts";
import {
  announce,
  orderSchema,
  parcelSchema,
  paymentSchema,
  restock,
  toOrder,
  toParcel,
  dateOf,
  type Order,
  type OrderRow,
} from "./orders.ts";
import { allow, inScope, scopeFilter, SUPPORT_REFUND_LIMIT, type Staff } from "./staff.ts";
import { anything, find, findOne, update, type Row } from "./store.ts";
import { isDemo } from "./visitor.ts";

/**
 * Giving money back. A refund row is written first, together with the new totals on the order and its
 * parcels, so two people can never give back more than was paid. The payment follows under the row's own
 * key, so a refund that was cut off can be finished without paying twice.
 */

/** waiting: a manager has to agree. pending: claimed, and the money is on its way. */
export const REFUND_STATUSES = ["waiting", "pending", "done", "declined"] as const;

/** The part of a refund that gives back shipping; every other part is named by its parcel. */
export const SHIPPING_PART = "shipping";

const refundSchema = z.object({
  key: z.string(),
  number: z.string(),
  customer: z.string(),
  amount: z.number(),
  split: z.record(z.string(), z.number()),
  reason: z.string(),
  status: z.enum(REFUND_STATUSES),
  cancels: z.boolean().nullish(),
  returns: z.boolean().nullish(),
  dispute: z.string().nullish(),
  asked_by: z.string(),
  asked_at: z.number().nullish(),
  decided_by: z.string().nullish(),
  done_at: z.number().nullish(),
});
type RefundRow = Row<z.infer<typeof refundSchema>>;

export interface Refund {
  id: string;
  number: string;
  amount: number;
  split: Record<string, number>;
  reason: string;
  status: (typeof REFUND_STATUSES)[number];
  cancels: boolean;
  returns: boolean;
  dispute: string;
  askedBy: string;
  askedAt: number;
  decidedBy: string;
  doneAt: number | null;
}

export const toRefund = (r: RefundRow): Refund => ({
  id: r.id,
  number: r.number,
  amount: r.amount,
  split: r.split,
  reason: r.reason,
  status: r.status,
  cancels: r.cancels ?? false,
  returns: r.returns ?? false,
  dispute: r.dispute ?? "",
  askedBy: r.asked_by,
  askedAt: r.asked_at ?? 0,
  decidedBy: r.decided_by ?? "",
  doneAt: r.done_at ?? null,
});

export async function refundsOf(mcp: Mcp, number: string): Promise<Refund[]> {
  const rows = await find(mcp, "refunds", refundSchema, [
    { field: "number", op: "eq", value: number },
  ]);
  return rows.map(toRefund).sort((a, b) => a.askedAt - b.askedAt);
}

export async function visitRefunds(mcp: Mcp, visit: string): Promise<Refund[]> {
  const rows = await find(mcp, "refunds", refundSchema, [
    { field: "customer", op: "startsWith", value: visit },
  ]);
  return rows.map(toRefund);
}

/** Every refund in this member of staff's scope, whatever became of it. */
export async function scopedRefunds(mcp: Mcp, staff: Staff): Promise<Refund[]> {
  const rows = await find(mcp, "refunds", refundSchema, [scopeFilter(staff)]);
  return rows.filter((r) => inScope(staff, r.customer)).map(toRefund);
}

/** Every refund in this member of staff's scope that waits for a manager. */
export async function waitingRefunds(mcp: Mcp, staff: Staff): Promise<Refund[]> {
  const rows = await find(mcp, "refunds", refundSchema, [
    scopeFilter(staff),
    { field: "status", op: "eq", value: "waiting" },
  ]);
  return rows.filter((r) => inScope(staff, r.customer)).map(toRefund);
}

export const reason = z
  .string()
  .trim()
  .min(3, "Say why, in a few words")
  .max(300, "Keep the reason under 300 characters");
const requestKey = z.uuid();

export const refundInput = z.object({
  /** Everything that is left, the shipping, or one parcel. */
  part: z.string().min(1).max(100),
  /** Left out to give back all that is left of the part. */
  amount: z.int("Write an amount").min(1, "Write an amount above zero").optional(),
  reason,
  key: requestKey,
});
export type RefundInput = z.infer<typeof refundInput>;

export const cancelInput = z.object({ reason, key: requestKey });

/** What can still be given back, by parcel and for shipping. */
export function refundable(order: Order): Record<string, number> {
  const parts: Record<string, number> = {};
  let forParcels = 0;
  for (const p of order.parcels) {
    parts[p.id] = p.subtotal - p.refunded;
    forParcels += p.refunded;
  }
  parts[SHIPPING_PART] = order.shipping - (order.refunded - forParcels);
  return Object.fromEntries(Object.entries(parts).filter(([, cents]) => cents > 0));
}

const sum = (split: Record<string, number>): number =>
  Object.values(split).reduce((total, cents) => total + cents, 0);

/** Takes an amount from every part in proportion to what is left of it, to the cent. */
function spread(left: Record<string, number>, amount: number): Record<string, number> {
  const all = sum(left);
  if (amount > all)
    throw new ShopError("invalid", `At most ${formatMoney(all)} is left to refund on this order.`);
  let toShare = amount;
  let ofAll = all;
  const split: Record<string, number> = {};
  for (const [part, cents] of Object.entries(left)) {
    const share = Math.round((cents * toShare) / ofAll);
    if (share > 0) split[part] = share;
    toShare -= share;
    ofAll -= cents;
  }
  return split;
}

export function splitFor(
  order: Order,
  input: { part: string; amount?: number | undefined },
): Record<string, number> {
  const left = refundable(order);
  const all = sum(left);
  if (all === 0) throw new ShopError("conflict", "This order is already refunded in full.");
  if (input.part === "all") return input.amount === undefined ? left : spread(left, input.amount);
  const most = left[input.part];
  if (most === undefined)
    throw new ShopError("conflict", "Nothing is left to refund for that part of the order.");
  const amount = input.amount ?? most;
  if (amount > most)
    throw new ShopError("invalid", `At most ${formatMoney(most)} is left to refund here.`);
  return { [input.part]: amount };
}

interface Loaded {
  row: Row<OrderRow>;
  order: Order;
}

/** An order this member of staff may see; any other does not exist as far as they can tell. */
export async function loadOrder(mcp: Mcp, staff: Staff, number: string): Promise<Loaded> {
  const [row, parcels] = await Promise.all([
    findOne(mcp, "orders", orderSchema, "number", number),
    find(mcp, "parcels", parcelSchema, [{ field: "number", op: "eq", value: number }]),
  ]);
  if (!row || !inScope(staff, row.customer))
    throw new ShopError("not_found", "There is no order with that number.");
  return { row, order: toOrder(row, parcels.map(toParcel)) };
}

const CHANGED = "Somebody else just changed this order. Look again before you go on.";

/** Support's limit counts everything given back on the order, so small refunds cannot add up past it. */
export const freeUpTo = (staff: Staff, order: Order): number | null =>
  staff.role === "support" ? Math.max(0, SUPPORT_REFUND_LIMIT - order.refunded) : null;
export function needsManager(staff: Staff, order: Order, amount: number): boolean {
  const free = freeUpTo(staff, order);
  return free !== null && amount > free;
}

export interface RefundPlan {
  split: Record<string, number>;
  reason: string;
  key: string;
  cancels?: boolean;
  /** The pieces go back on sale. */
  returns?: boolean;
  dispute?: string;
  /** Marks the dispute with this refund's key, in the same transaction. */
  claim?: (key: string) => Record<string, unknown>;
}

/** Refunds part or all of an order, or asks a manager when it is above support's limit. */
export async function refund(
  mcp: Mcp,
  staff: Staff,
  number: string,
  input: RefundInput,
  now = Date.now(),
): Promise<Refund> {
  allow(staff, "orders.refund");
  const done = await repeated(mcp, staff, number, input.key);
  if (done) return done;
  const loaded = await loadOrder(mcp, staff, number);
  const split = splitFor(loaded.order, input);
  return giveBack(mcp, staff, loaded, { split, reason: input.reason, key: input.key }, now);
}

/** Stops an order nobody has sent yet, returns its pieces to stock and gives all the money back. */
export async function cancelOrder(
  mcp: Mcp,
  staff: Staff,
  number: string,
  input: z.infer<typeof cancelInput>,
  now = Date.now(),
): Promise<Refund> {
  allow(staff, "orders.cancel");
  const done = await repeated(mcp, staff, number, input.key);
  if (done) return done;
  const loaded = await loadOrder(mcp, staff, number);
  const { order } = loaded;
  checkCancel(order);
  const split = refundable(order);
  return giveBack(mcp, staff, loaded, { ...input, split, cancels: true, returns: true }, now);
}

function checkCancel(order: Order): void {
  if (order.status === "cancelled")
    throw new ShopError("conflict", "This order is already cancelled.");
  if (order.status === "placed")
    throw new ShopError("conflict", "This order was never paid, so there is nothing to cancel.");
  if (order.parcels.some((p) => p.status !== "packing"))
    throw new ShopError("conflict", "A parcel has already left. Refund it instead.");
}

const keyOf = (number: string, key: string): Promise<string> =>
  hmac("loomhaven-refund", `${number}/${key}`);

/** A button pressed twice gives back once; a refund that was cut off is finished. */
export async function repeated(
  mcp: Mcp,
  staff: Staff,
  number: string,
  key: string,
): Promise<Refund | null> {
  const row = await findOne(mcp, "refunds", refundSchema, "key", await keyOf(number, key));
  if (!row || !inScope(staff, row.customer)) return null;
  return row.status === "pending" ? settle(mcp, staff, row, Date.now()) : toRefund(row);
}

/** Finishes a refund on this order that stopped after it was claimed, unless this same press started it. */
export async function finishCutOff(
  mcp: Mcp,
  staff: Staff,
  number: string,
  key: string,
): Promise<Refund | null> {
  const mine = await keyOf(number, key);
  const rows = await find(mcp, "refunds", refundSchema, [
    { field: "number", op: "eq", value: number },
    { field: "status", op: "eq", value: "pending" },
  ]);
  const stuck = rows.find((r) => r.key !== mine && inScope(staff, r.customer));
  return stuck ? settle(mcp, staff, stuck, Date.now()) : null;
}

export async function giveBack(
  mcp: Mcp,
  staff: Staff,
  { row, order }: Loaded,
  plan: RefundPlan,
  now: number,
): Promise<Refund> {
  const amount = sum(plan.split);
  if (!row.payment_id && !isDemo(row.customer))
    throw new ShopError("conflict", "This order has no payment to give back.");
  const waits = needsManager(staff, order, amount);
  const data = {
    key: await keyOf(order.number, plan.key),
    number: order.number,
    customer: order.customer,
    amount,
    split: plan.split,
    reason: plan.reason,
    status: waits ? "waiting" : "pending",
    cancels: plan.cancels ?? false,
    returns: plan.returns ?? false,
    dispute: plan.dispute ?? "",
    asked_by: staff.name,
    asked_at: now,
  };
  const create = { op: "create", collection: "refunds", data };
  const asked = logOp(
    staff,
    {
      action: "refund.ask",
      subject: order.number,
      customer: order.customer,
      before: { refunded: order.refunded },
      after: { asked: amount },
      reason: plan.reason,
    },
    now,
  );
  const marked = {
    op: "update",
    collection: "orders",
    id: row.id,
    data: { refund_asked_at: now },
  };
  const claimed = plan.claim ? [plan.claim(data.key)] : [];
  await write(
    mcp,
    waits
      ? [create, ...claimed, marked, asked]
      : [create, ...claimed, ...claimOps(row, order, data, now)],
  );
  const made = await findOne(mcp, "refunds", refundSchema, "key", data.key);
  if (!made) throw new Error(`refund for ${order.number} was not saved`);
  return waits ? toRefund(made) : settle(mcp, staff, made, now);
}

/** Moves the totals, only while the order still is as it was read. */
function claimOps(
  row: Row<OrderRow>,
  order: Order,
  r: Pick<z.infer<typeof refundSchema>, "amount" | "split" | "cancels">,
  now: number,
): Record<string, unknown>[] {
  const unset = (field: string) => ({ not: { field, op: "exists", value: true } });
  const same =
    typeof row.refunded === "number"
      ? { field: "refunded", op: "eq", value: row.refunded }
      : unset("refunded");
  const stop = r.cancels ? { cancelled_at: now } : {};
  return [
    {
      op: "update_if",
      collection: "orders",
      id: row.id,
      if: [same, ...(r.cancels ? [unset("cancelled_at")] : [])],
      data: { refunded: order.refunded + r.amount, ...stop },
    },
    ...order.parcels
      .filter((p) => r.cancels || r.split[p.id])
      .map((p) => ({
        op: "update_if",
        collection: "parcels",
        id: p.id,
        if: [
          r.cancels
            ? { field: "status", op: "eq", value: "packing" }
            : { field: "number", op: "eq", value: order.number },
        ],
        data: { refunded: p.refunded + (r.split[p.id] ?? 0), ...stop },
      })),
  ];
}

async function write(mcp: Mcp, ops: readonly Record<string, unknown>[]): Promise<void> {
  try {
    await mcp.call("transact", { ops }, anything);
  } catch (err) {
    if (isConflict(err)) throw new ShopError("conflict", CHANGED);
    throw err;
  }
}

async function disputeOp(mcp: Mcp, ref: string, data: Record<string, unknown>) {
  const dispute = await findOne(mcp, "disputes", z.object({}).loose(), "ref", ref);
  if (!dispute) throw new Error(`refund without its dispute ${ref}`);
  return { op: "update", collection: "disputes", id: dispute.id, data };
}

/** Pays a claimed refund and closes it. Every step may run twice without doing anything twice. */
async function settle(mcp: Mcp, staff: Staff, r: RefundRow, now: number): Promise<Refund> {
  const { row, order } = await loadOrder(mcp, staff, r.number);
  const paymentId = row.payment_id ?? (await samplePayment(mcp, row));
  await mcp.call(
    "payments_refunds_create",
    { idempotencyKey: `refund-${r.id}`, paymentId, amount: r.amount, reason: r.reason },
    anything,
  );
  // A demo order never took stock from the shared shelves, so it gives none back to them.
  if (r.returns && !isDemo(r.customer))
    await restock(
      mcp,
      `refund-${r.id}`,
      order.parcels.filter((p) => r.cancels || r.split[p.id]).flatMap((p) => p.lines),
    );
  const deed = {
    action: r.cancels ? "order.cancel" : r.decided_by ? "refund.approve" : ("refund.make" as const),
    subject: r.number,
    customer: r.customer,
    before: { refunded: order.refunded - r.amount },
    after: {
      refunded: order.refunded,
      ...(r.cancels ? { status: "cancelled" } : {}),
      ...(r.dispute ? { dispute: r.dispute } : {}),
    },
    reason: r.reason,
  } as const;
  const closing = r.dispute
    ? [
        await disputeOp(mcp, r.dispute, { status: "closed", closed_at: now }),
        {
          op: "create",
          collection: "dispute_messages",
          data: {
            ref: r.dispute,
            customer: r.customer,
            side: "staff",
            name: r.asked_by,
            text: r.reason,
            at: now,
          },
        },
      ]
    : [];
  try {
    await mcp.call(
      "transact",
      {
        ops: [
          {
            op: "update_if",
            collection: "refunds",
            id: r.id,
            if: [{ field: "status", op: "eq", value: "pending" }],
            data: { status: "done", done_at: now, done_on: dateOf(now) },
          },
          ...closing,
          logOp(staff, deed, now),
        ],
      },
      anything,
    );
  } catch (err) {
    if (!isConflict(err)) throw err;
    return { ...toRefund(r), status: "done", doneAt: now };
  }
  const kind = r.cancels ? "cancelled" : "refunded";
  await announce(
    mcp,
    { number: r.number, customer: r.customer, total: r.amount, currency: order.currency },
    order.shipTo?.name ?? "",
    `order-${kind}`,
    `marketplace.order.${kind}`,
    r.id,
  );
  return { ...toRefund(r), status: "done", doneAt: now };
}

/** A sample order gets its test payment the first time money has to go back. */
async function samplePayment(mcp: Mcp, row: Row<OrderRow>): Promise<string> {
  if (!isDemo(row.customer)) throw new Error(`order ${row.number} has no payment`);
  const { payment } = await mcp.call(
    "payments_payments_create",
    {
      idempotencyKey: `pay-${row.number}`,
      amount: row.total,
      currency: row.currency.toLowerCase(),
      source: { service: "marketplace", ref: row.number },
      subject: `user:${row.customer}`,
      method: "fake:ok",
    },
    paymentSchema,
  );
  await update(mcp, "orders", row.id, { payment_id: payment.id });
  return payment.id;
}

export const decisionInput = z.object({ approve: z.boolean(), reason: reason.optional() });

/** A manager agrees to a refund that waits, or turns it down. */
export async function decideRefund(
  mcp: Mcp,
  staff: Staff,
  number: string,
  id: string,
  input: z.infer<typeof decisionInput>,
  now = Date.now(),
): Promise<Refund> {
  allow(staff, "refunds.decide");
  const asked = await find(mcp, "refunds", refundSchema, [
    { field: "number", op: "eq", value: number },
  ]);
  const waiting = asked.find((r) => r.id === id);
  if (!waiting || !inScope(staff, waiting.customer))
    throw new ShopError("not_found", "There is no such refund.");
  if (waiting.status === "pending") return settle(mcp, staff, waiting, now);
  if (waiting.status !== "waiting")
    throw new ShopError("conflict", "This refund was already decided.");
  const decide = (data: Record<string, unknown>) => ({
    op: "update_if",
    collection: "refunds",
    id,
    if: [{ field: "status", op: "eq", value: "waiting" }],
    data: { decided_by: staff.name, ...data },
  });
  if (!input.approve) {
    if (!input.reason) throw new ShopError("invalid", "Say why, in a few words.");
    const deed = {
      action: "refund.decline",
      subject: waiting.number,
      customer: waiting.customer,
      before: { asked: waiting.amount },
      after: { status: "declined" },
      reason: input.reason,
    } as const;
    // The dispute is free again, for another outcome.
    const freed = waiting.dispute
      ? [await disputeOp(mcp, waiting.dispute, { refund: "", outcome: "" })]
      : [];
    await write(mcp, [
      decide({ status: "declined", done_at: now }),
      ...freed,
      logOp(staff, deed, now),
    ]);
    return { ...toRefund(waiting), status: "declined", decidedBy: staff.name, doneAt: now };
  }
  const { row, order } = await loadOrder(mcp, staff, waiting.number);
  if (waiting.cancels) checkCancel(order);
  const left = refundable(order);
  // A request without parts asks for all that is left.
  const split = sum(waiting.split) > 0 ? waiting.split : left;
  if (
    sum(split) !== waiting.amount ||
    Object.entries(split).some(([part, cents]) => cents > (left[part] ?? 0))
  )
    throw new ShopError("conflict", "Less than this is left to refund. Decline it and ask again.");
  const agreed = { ...waiting, split, status: "pending" as const, decided_by: staff.name };
  await write(mcp, [decide({ status: "pending", split }), ...claimOps(row, order, agreed, now)]);
  return settle(mcp, staff, agreed, now);
}
