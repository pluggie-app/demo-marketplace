import { z } from "zod";
import { quote, type Catalogue, type PricedLine } from "./catalogue.ts";
import { ShopError } from "./errors.ts";
import { hmac } from "./hmac.ts";
import { McpError, type Mcp } from "./mcp.ts";
import {
  CHANNEL,
  CURRENCY,
  formatMoney,
  LOCATION,
  SHIPPING_CENTS,
  type TestCard,
} from "./model.ts";
import { getCart, lineSchema, saveCart, shipToSchema, type ShipTo } from "./shopper.ts";
import { anything, create, find, findOne, update } from "./store.ts";
import { isDemo } from "./visitor.ts";

/** Checkout and tracking. An order is one payment; each maker in it packs a parcel of their own. */

export const ORDER_STATUSES = ["placed", "paid", "shipped", "delivered", "cancelled"] as const;
export const PARCEL_STATUSES = ["packing", "shipped", "delivered"] as const;
/** A cancelled parcel keeps the stored status it had; `cancelled_at` says it will not be sent. */
export type ParcelStatus = (typeof PARCEL_STATUSES)[number] | "cancelled";

const orderLineSchema = lineSchema.extend({
  title: z.string(),
  unit: z.number(),
  total: z.number(),
  options: z.record(z.string(), z.string()).default({}),
  handle: z.string().default(""),
  image: z.string().default(""),
  vendor: z.string().default(""),
  vendorName: z.string().default(""),
});
export type OrderLine = z.infer<typeof orderLineSchema>;

/** The same moment as a date field, which reports count by. */
export const dateOf = (at: number): string => new Date(at).toISOString();

export const orderSchema = z.object({
  number: z.string(),
  customer: z.string(),
  status: z.enum(ORDER_STATUSES),
  lines: z.array(orderLineSchema),
  total: z.number(),
  shipping: z.number().nullish(),
  currency: z.string(),
  ship_to: shipToSchema.nullish(),
  payment_id: z.string().nullish(),
  placed_at: z.number().nullish(),
  refunded: z.number().nullish(),
  cancelled_at: z.number().nullish(),
});

export const parcelSchema = z.object({
  number: z.string(),
  vendor: z.string(),
  customer: z.string(),
  status: z.enum(PARCEL_STATUSES),
  lines: z.array(orderLineSchema),
  subtotal: z.number(),
  ship_to: shipToSchema,
  carrier: z.string().nullish(),
  tracking: z.string().nullish(),
  placed_at: z.number(),
  shipped_at: z.number().nullish(),
  delivered_at: z.number().nullish(),
  refunded: z.number().nullish(),
  cancelled_at: z.number().nullish(),
});

export interface Parcel {
  id: string;
  number: string;
  vendor: string;
  customer: string;
  status: ParcelStatus;
  lines: OrderLine[];
  subtotal: number;
  shipTo: ShipTo;
  carrier: string;
  tracking: string;
  placedAt: number;
  shippedAt: number | null;
  deliveredAt: number | null;
  cancelledAt: number | null;
  /** What the buyer got back for this parcel. */
  refunded: number;
}

export interface Order {
  id: string;
  number: string;
  customer: string;
  status: (typeof ORDER_STATUSES)[number];
  lines: OrderLine[];
  /** Items plus shipping. */
  total: number;
  shipping: number;
  currency: string;
  shipTo: ShipTo | null;
  placedAt: number;
  cancelledAt: number | null;
  /** Given back so far, for pieces and shipping. */
  refunded: number;
  parcels: Parcel[];
}

export type OrderRow = z.infer<typeof orderSchema> & { id: string };
type ParcelRow = z.infer<typeof parcelSchema> & { id: string };

export function toParcel(r: ParcelRow): Parcel {
  return {
    id: r.id,
    number: r.number,
    vendor: r.vendor,
    customer: r.customer,
    status: r.cancelled_at ? "cancelled" : r.status,
    lines: r.lines,
    subtotal: r.subtotal,
    shipTo: r.ship_to,
    carrier: r.carrier ?? "",
    tracking: r.tracking ?? "",
    placedAt: r.placed_at,
    shippedAt: r.shipped_at ?? null,
    deliveredAt: r.delivered_at ?? null,
    cancelledAt: r.cancelled_at ?? null,
    refunded: r.refunded ?? 0,
  };
}

export function toOrder(r: OrderRow, parcels: Parcel[]): Order {
  return {
    id: r.id,
    number: r.number,
    customer: r.customer,
    status: r.cancelled_at ? "cancelled" : r.status === "paid" ? progress(parcels) : r.status,
    lines: r.lines,
    total: r.total,
    shipping: r.shipping ?? 0,
    currency: r.currency,
    shipTo: r.ship_to ?? null,
    placedAt: r.placed_at ?? 0,
    cancelledAt: r.cancelled_at ?? null,
    refunded: r.refunded ?? 0,
    parcels,
  };
}

/** A paid order is as far along as the slowest parcel that is still coming. */
function progress(all: readonly Parcel[]): "paid" | "shipped" | "delivered" {
  const parcels = all.filter((p) => p.status !== "cancelled");
  if (parcels.length === 0 || parcels.some((p) => p.status === "packing")) return "paid";
  return parcels.every((p) => p.status === "delivered") ? "delivered" : "shipped";
}

/** The same shopper and checkout key always give the same number, so a repeated request is one order. */
export async function orderNumber(shopper: string, key: string): Promise<string> {
  const digest = await hmac("loomhaven-order", `${shopper}/${key}`);
  return `LH-${digest
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, 8)
    .toUpperCase()}`;
}

/** One parcel per maker, in the order the makers first appear in the cart. */
export function splitByMaker(lines: readonly OrderLine[]): Map<string, OrderLine[]> {
  const out = new Map<string, OrderLine[]>();
  for (const l of lines) out.set(l.vendor, [...(out.get(l.vendor) ?? []), l]);
  return out;
}

export function parcelData(
  number: string,
  customer: string,
  vendor: string,
  lines: readonly OrderLine[],
  shipTo: ShipTo,
  placedAt: number,
): Record<string, unknown> {
  return {
    number,
    vendor,
    customer,
    status: "packing",
    lines,
    subtotal: lines.reduce((sum, l) => sum + l.total, 0),
    ship_to: shipTo,
    placed_at: placedAt,
    placed_on: dateOf(placedAt),
  };
}

const toOrderLine = (line: PricedLine): OrderLine => orderLineSchema.parse(line);

export const paymentSchema = z.object({
  payment: z.object({ id: z.string(), status: z.string() }).loose(),
});

export interface CheckoutInput {
  shopper: string;
  name: string;
  shipTo: ShipTo;
  card: TestCard;
  /** Made once by the checkout page, so pressing the button twice places one order. */
  key: string;
}

/**
 * Checks out the cart: holds the stock, takes the test payment, commits the stock, then records the paid
 * order and its parcels together. A failure gives the stock and the money back and cancels the order.
 * A demo order gives its hold back instead, so it never uses up what a maker has.
 */
export async function placeOrder(
  mcp: Mcp,
  catalogue: Catalogue,
  input: CheckoutInput,
  now = Date.now(),
): Promise<Order> {
  const number = await orderNumber(input.shopper, input.key);
  const [earlier, cart] = await Promise.all([
    findOne(mcp, "orders", orderSchema, "number", number),
    getCart(mcp, input.shopper),
  ]);
  if (earlier?.status === "paid") return getOrder(mcp, input.shopper, number);
  if (earlier?.status === "cancelled")
    throw new ShopError("conflict", "That attempt did not go through. Please try again.");
  if (cart.length === 0) throw new ShopError("empty_cart", "Your cart is empty.");

  const priced = await quote(mcp, catalogue, cart);
  if (priced.gone.length > 0)
    throw new ShopError(
      "conflict",
      "A piece in your cart is no longer on sale. Review your cart first.",
    );
  const short = priced.lines.find((l) => l.available < l.qty);
  if (short) throw new ShopError("conflict", shortage(short.title, short.available));

  const lines = priced.lines.map(toOrderLine);
  const total = priced.subtotal + SHIPPING_CENTS;
  await reserve(mcp, number, lines);
  const id =
    earlier?.id ??
    (await create(
      mcp,
      "orders",
      {
        number,
        customer: input.shopper,
        status: "placed",
        lines,
        total,
        shipping: SHIPPING_CENTS,
        currency: CURRENCY,
        ship_to: input.shipTo,
        reservation: number,
        placed_at: now,
        placed_on: dateOf(now),
      },
      `order-${number}`,
    ));

  const paymentId = await pay(mcp, { id, number, total, input });
  const parcels = [...splitByMaker(lines)];
  let sold = false;
  try {
    const demo = isDemo(input.shopper);
    await mcp.call(
      demo ? "catalog_reservations_release" : "catalog_reservations_commit",
      { ref: number },
      anything,
    );
    sold = !demo;
    await mcp.call(
      "transact",
      {
        idempotencyKey: `paid-${number}`,
        ops: [
          {
            op: "update",
            collection: "orders",
            id,
            data: { status: "paid", payment_id: paymentId },
          },
          ...parcels.map(([vendor, own]) => ({
            op: "create",
            collection: "parcels",
            data: parcelData(number, input.shopper, vendor, own, input.shipTo, now),
          })),
        ],
      },
      anything,
    );
  } catch (err) {
    const saved = await findOne(mcp, "orders", orderSchema, "number", number);
    if (saved?.status === "paid") return getOrder(mcp, input.shopper, number);
    await mcp.call(
      "payments_refunds_create",
      { idempotencyKey: `undo-${number}`, paymentId, reason: "The order could not be recorded" },
      anything,
    );
    if (sold) await restock(mcp, `undo-${number}`, lines);
    await cancel(mcp, id, number);
    throw err;
  }
  await saveCart(mcp, input.shopper, []);
  const order = await getOrder(mcp, input.shopper, number);
  await announce(mcp, order, input.name, "order-paid", "marketplace.order.paid", number);
  return order;
}

const shortage = (title: string, left: number): string =>
  left === 0 ? `${title} has sold out.` : `Only ${left} of ${title} left.`;

async function reserve(mcp: Mcp, number: string, lines: readonly OrderLine[]): Promise<void> {
  try {
    await mcp.call(
      "catalog_reservations_create",
      {
        ref: number,
        lines: lines.map((l) => ({ sku: l.sku, qty: l.qty })),
        channel: CHANNEL,
        holdSeconds: 900,
      },
      anything,
    );
  } catch (err) {
    if (err instanceof McpError && err.detail.includes("E_INSUFFICIENT_STOCK"))
      throw new ShopError("conflict", "Someone just bought the last one. Review your cart.");
    throw err;
  }
}

async function pay(
  mcp: Mcp,
  o: { id: string; number: string; total: number; input: CheckoutInput },
): Promise<string> {
  let message = "The test card was declined. Nothing was charged.";
  try {
    const { payment } = await mcp.call(
      "payments_payments_create",
      {
        idempotencyKey: `pay-${o.number}`,
        amount: o.total,
        currency: CURRENCY.toLowerCase(),
        source: { service: "marketplace", ref: o.number },
        subject: `user:${o.input.shopper}`,
        method: o.input.card,
      },
      paymentSchema,
    );
    if (payment.status === "succeeded") return payment.id;
    if (payment.status === "requires_action")
      message = "The bank did not confirm the payment. Nothing was charged.";
  } catch (err) {
    if (!(err instanceof McpError) || !/declin/i.test(err.detail)) {
      await cancel(mcp, o.id, o.number);
      throw err;
    }
  }
  await cancel(mcp, o.id, o.number);
  throw new ShopError("payment_failed", message);
}

/** Puts back stock that left with a committed hold; the same key never does it twice. */
export async function restock(mcp: Mcp, key: string, lines: readonly OrderLine[]): Promise<void> {
  for (const l of lines)
    await mcp.call(
      "catalog_stock_adjust",
      {
        sku: l.sku,
        location: LOCATION,
        delta: l.qty,
        reason: "correction",
        key: `${key}-${l.sku}`,
      },
      anything,
    );
}

/** Gives the held stock back; after a commit there is nothing held, which is fine. */
async function cancel(mcp: Mcp, id: string, number: string): Promise<void> {
  try {
    await mcp.call("catalog_reservations_release", { ref: number }, anything);
  } catch (err) {
    if (!(err instanceof McpError)) throw err;
    logRefusal("release", err);
  }
  await update(mcp, "orders", id, { status: "cancelled" });
}

function logRefusal(step: string, err: McpError): void {
  console.error(
    JSON.stringify({ level: "error", step, tool: err.tool, detail: err.detail.slice(0, 300) }),
  );
}

/** Tells the shopper and publishes the event. The order stands whether or not the message goes out. */
export async function announce(
  mcp: Mcp,
  order: Pick<Order, "number" | "customer" | "total" | "currency">,
  name: string,
  template: "order-paid" | "order-shipped" | "order-refunded" | "order-cancelled",
  event: `marketplace.order.${"paid" | "shipped" | "refunded" | "cancelled"}`,
  key: string,
): Promise<void> {
  try {
    await Promise.all([
      mcp.call(
        "notify_send",
        {
          template,
          to: { userId: order.customer },
          variables: {
            number: order.number,
            name,
            total: formatMoney(order.total, order.currency),
          },
          channels: ["in_app"],
          idempotencyKey: `${template}-${key}`,
        },
        anything,
      ),
      mcp.call(
        "webhooks_events_publish",
        { type: event, data: { number: order.number, total: order.total } },
        anything,
      ),
    ]);
  } catch (err) {
    if (!(err instanceof McpError)) throw err;
    logRefusal("announce", err);
  }
}

/** One order of this shopper; anybody else's order does not exist as far as they can tell. */
export async function getOrder(mcp: Mcp, shopper: string, number: string): Promise<Order> {
  const [row, parcels] = await Promise.all([
    findOne(mcp, "orders", orderSchema, "number", number),
    find(mcp, "parcels", parcelSchema, [{ field: "number", op: "eq", value: number }]),
  ]);
  if (!row || row.customer !== shopper)
    throw new ShopError("not_found", "There is no such order in your account.");
  return toOrder(row, parcels.map(toParcel));
}

export async function listOrders(mcp: Mcp, shopper: string): Promise<Order[]> {
  const mine = [{ field: "customer", op: "eq", value: shopper }] as const;
  const [rows, parcels] = await Promise.all([
    find(mcp, "orders", orderSchema, mine),
    find(mcp, "parcels", parcelSchema, mine),
  ]);
  return rows
    .map((r) => toOrder(r, parcels.filter((p) => p.number === r.number).map(toParcel)))
    .sort((a, b) => b.placedAt - a.placedAt);
}

/** The shopper confirms a parcel arrived. */
export async function confirmArrival(
  mcp: Mcp,
  shopper: string,
  number: string,
  parcelId: string,
  now = Date.now(),
): Promise<Order> {
  const order = await getOrder(mcp, shopper, number);
  const parcel = order.parcels.find((p) => p.id === parcelId);
  if (!parcel) throw new ShopError("not_found", "That parcel is not part of this order.");
  if (parcel.status === "cancelled")
    throw new ShopError("conflict", "This parcel was cancelled and will not be sent.");
  if (parcel.status === "packing")
    throw new ShopError("conflict", "The maker has not sent this parcel yet.");
  if (parcel.status === "shipped")
    await update(mcp, "parcels", parcel.id, { status: "delivered", delivered_at: now });
  return getOrder(mcp, shopper, number);
}
