import { z } from "zod";
import { logOp } from "./audit.ts";
import { OUTCOMES, PROBLEMS, type DisputeRow } from "./dispute-list.ts";
import { disputesOfOrder } from "./disputes.ts";
import type { Mcp } from "./mcp.ts";
import { orderSchema, parcelSchema, toOrder, toParcel, type Order, type Parcel } from "./orders.ts";
import {
  loadOrder,
  needsManager,
  refundable,
  refundsOf,
  waitingRefunds,
  type Refund,
} from "./refunds.ts";
import { allow, can, inScope, scopeFilter, STAFF_ROLES, type Staff } from "./staff.ts";
import { anything, find } from "./store.ts";

/** The staff's view of every order: the list, one order's file, and notes only staff can read. */

const HOUR = 3_600_000;
/** Makers promise to send within three days. */
export const PACKING_TIME = 72 * HOUR;

export interface DeskRow {
  number: string;
  buyer: string;
  city: string;
  status: Order["status"];
  placedAt: number;
  total: number;
  refunded: number;
  pieces: number;
  makers: string[];
  titles: string[];
  tracking: string[];
  /** A parcel is still in the workshop after the promised time. */
  late: boolean;
  /** Refunds a manager still has to decide, in cents. */
  waiting: number;
}

export const isLate = (p: Parcel, now: number): boolean =>
  p.status === "packing" && now - p.placedAt > PACKING_TIME;

const toRow = (o: Order, waiting: number, now: number): DeskRow => ({
  waiting,
  number: o.number,
  buyer: o.shipTo?.name ?? "",
  city: o.shipTo?.city ?? "",
  status: o.status,
  placedAt: o.placedAt,
  total: o.total,
  refunded: o.refunded,
  pieces: o.lines.reduce((n, l) => n + l.qty, 0),
  makers: [...new Set(o.lines.map((l) => l.vendorName))],
  titles: [...new Set(o.lines.map((l) => l.title))],
  tracking: o.parcels.map((p) => p.tracking).filter(Boolean),
  late: o.parcels.some((p) => isLate(p, now)),
});

/** Every order the member of staff may see, newest first. */
export async function scopedOrders(mcp: Mcp, staff: Staff): Promise<Order[]> {
  const scope = [scopeFilter(staff)];
  const [rows, parcels] = await Promise.all([
    find(mcp, "orders", orderSchema, scope),
    find(mcp, "parcels", parcelSchema, scope, 2000),
  ]);
  const byOrder = new Map<string, Parcel[]>();
  for (const p of parcels) byOrder.set(p.number, [...(byOrder.get(p.number) ?? []), toParcel(p)]);
  return rows
    .filter((r) => inScope(staff, r.customer))
    .map((r) => toOrder(r, byOrder.get(r.number) ?? []))
    .sort((a, b) => b.placedAt - a.placedAt);
}

export async function deskOrders(mcp: Mcp, staff: Staff, now = Date.now()): Promise<DeskRow[]> {
  allow(staff, "orders.read");
  const [orders, waiting] = await Promise.all([
    scopedOrders(mcp, staff),
    waitingRefunds(mcp, staff),
  ]);
  return orders.map((o) =>
    toRow(
      o,
      waiting.filter((r) => r.number === o.number).reduce((sum, r) => sum + r.amount, 0),
      now,
    ),
  );
}

const noteSchema = z.object({
  author: z.string(),
  role: z.enum(STAFF_ROLES),
  text: z.string(),
  at: z.number(),
});
export type Note = z.infer<typeof noteSchema>;

export interface Moment {
  at: number;
  what: string;
  detail: string;
  /** Good news, a warning, or neither. */
  tone: "plain" | "good" | "bad";
}

export interface OrderFile {
  order: Omit<Order, "parcels"> & { parcels: (Parcel & { maker: string; late: boolean })[] };
  buyer: { name: string; orders: number; spent: number; refunded: number; since: number };
  payment: {
    reference: string;
    paid: number;
    refunded: number;
    /** What is left to give back, by parcel id and `shipping`. */
    left: Record<string, number>;
  };
  refunds: Refund[];
  disputes: DisputeRow[];
  notes: Note[];
  timeline: Moment[];
  may: {
    cancel: boolean;
    refund: boolean;
    decide: boolean;
    dispute: boolean;
    /** Cancelling gives back more than this role may give back alone. */
    cancelWaits: boolean;
  };
}

export async function orderFile(
  mcp: Mcp,
  staff: Staff,
  number: string,
  now = Date.now(),
): Promise<OrderFile> {
  allow(staff, "orders.read");
  const { row, order } = await loadOrder(mcp, staff, number);
  const [disputes, refunds, notes, own] = await Promise.all([
    disputesOfOrder(mcp, staff, order),
    refundsOf(mcp, number),
    find(mcp, "order_notes", noteSchema, [{ field: "number", op: "eq", value: number }]),
    find(mcp, "orders", orderSchema, [{ field: "customer", op: "eq", value: order.customer }]),
  ]);
  const nameOf = (slug: string): string =>
    order.lines.find((l) => l.vendor === slug)?.vendorName || slug;
  const left = refundable(order);
  const rest = Object.values(left).reduce((total, cents) => total + cents, 0);
  const paid = own.filter((o) => o.status !== "placed" && o.status !== "cancelled");
  return {
    order: {
      ...order,
      parcels: order.parcels.map((p) => ({ ...p, maker: nameOf(p.vendor), late: isLate(p, now) })),
    },
    buyer: {
      name: order.shipTo?.name ?? "",
      orders: paid.length,
      spent: paid.reduce((total, o) => total + o.total, 0),
      refunded: paid.reduce((total, o) => total + (o.refunded ?? 0), 0),
      since: Math.min(...own.map((o) => o.placed_at ?? now)),
    },
    payment: {
      reference: row.payment_id ?? "",
      paid: order.status === "placed" ? 0 : order.total,
      refunded: order.refunded,
      left,
    },
    refunds,
    disputes,
    notes: notes
      .sort((a, b) => b.at - a.at)
      .map(({ author, role, text, at }) => ({ author, role, text, at })),
    timeline: timeline(order, refunds, disputes, nameOf, now),
    may: {
      cancel:
        can(staff.role, "orders.cancel") &&
        order.status === "paid" &&
        order.parcels.every((p) => p.status === "packing"),
      refund: can(staff.role, "orders.refund") && rest > 0 && order.status !== "placed",
      decide: can(staff.role, "refunds.decide"),
      dispute: can(staff.role, "disputes.work") && order.status !== "placed" && rest > 0,
      cancelWaits: needsManager(staff, order, rest),
    },
  };
}

function timeline(
  order: Order,
  refunds: readonly Refund[],
  disputes: readonly DisputeRow[],
  nameOf: (slug: string) => string,
  now: number,
): Moment[] {
  const out: Moment[] = [];
  const add = (at: number | null, what: string, detail = "", tone: Moment["tone"] = "plain") => {
    if (at) out.push({ at, what, detail, tone });
  };
  if (order.status !== "placed") add(order.placedAt, "Payment received", "Test card", "good");
  add(order.placedAt, "Order placed", `${order.lines.reduce((n, l) => n + l.qty, 0)} pieces`);
  for (const p of order.parcels) {
    const who = nameOf(p.vendor);
    if (isLate(p, now))
      add(p.placedAt + PACKING_TIME, `${who} is late`, "Not sent within three days", "bad");
    add(p.shippedAt, `${who} sent a parcel`, [p.carrier, p.tracking].filter(Boolean).join(" · "));
    add(p.deliveredAt, `Parcel from ${who} arrived`, "", "good");
  }
  for (const d of disputes) {
    add(
      d.openedAt,
      `Dispute ${d.ref} opened`,
      `${d.maker}: ${PROBLEMS[d.problem].toLowerCase()}`,
      "bad",
    );
    if (d.outcome) add(d.closedAt, `Dispute ${d.ref} closed`, OUTCOMES[d.outcome]);
  }
  for (const r of refunds) {
    if (r.status === "waiting" || r.decidedBy)
      add(r.askedAt, `${r.askedBy} asked for a refund`, r.reason);
    if (r.status === "declined") add(r.doneAt, `${r.decidedBy} declined the refund`, "", "bad");
    if (r.status === "done")
      add(
        r.doneAt,
        r.cancels ? "Order cancelled and refunded" : "Refund made",
        `${r.decidedBy || r.askedBy} · ${r.reason}`,
        r.cancels ? "bad" : "good",
      );
  }
  return out.sort((a, b) => b.at - a.at);
}

export const noteInput = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write a note first")
    .max(2000, "Keep a note under 2000 characters"),
});

export async function addNote(
  mcp: Mcp,
  staff: Staff,
  number: string,
  input: z.infer<typeof noteInput>,
  now = Date.now(),
): Promise<Note> {
  allow(staff, "orders.note");
  const { order } = await loadOrder(mcp, staff, number);
  const note: Note = { author: staff.name, role: staff.role, text: input.text, at: now };
  await mcp.call(
    "transact",
    {
      ops: [
        {
          op: "create",
          collection: "order_notes",
          data: { ...note, number, customer: order.customer },
        },
        logOp(
          staff,
          {
            action: "order.note",
            subject: number,
            customer: order.customer,
            after: { note: input.text },
          },
          now,
        ),
      ],
    },
    anything,
  );
  return note;
}
