import { z } from "zod";
import { scopedOrders } from "./desk.ts";
import { earnings } from "./makers.ts";
import type { Mcp } from "./mcp.ts";
import type { Order } from "./orders.ts";
import { allow, type Staff } from "./staff.ts";

/** What buyers paid and what each maker earned, both counted from the same orders. */

const DAY = 86_400_000;
export const PERIODS = ["7", "30", "all"] as const;
export type Period = (typeof PERIODS)[number];
export const periodInput = z.enum(PERIODS).catch("30");

export interface MakerMoney {
  slug: string;
  name: string;
  parcels: number;
  sales: number;
  refunded: number;
  fee: number;
  earned: number;
  /** The part of `earned` whose parcels have arrived. */
  arrived: number;
}

export interface Books {
  period: Period;
  orders: number;
  /** What buyers paid, and what they got back. */
  paid: number;
  returned: number;
  makers: MakerMoney[];
  sums: Omit<MakerMoney, "slug" | "name">;
  /** Shipping the shop kept. */
  shipping: number;
  /** Zero when the orders and the makers' earnings tell the same story. */
  difference: number;
}

const sum = <T>(all: readonly T[], of: (one: T) => number): number =>
  all.reduce((total, one) => total + of(one), 0);

export function booksOf(orders: readonly Order[], period: Period, now: number): Books {
  const from = period === "all" ? 0 : now - Number(period) * DAY;
  const paid = orders.filter((o) => o.status !== "placed" && o.placedAt >= from);
  const parcels = paid.flatMap((o) => o.parcels);
  const names = new Map(paid.flatMap((o) => o.lines).map((l) => [l.vendor, l.vendorName]));
  const makers = [...new Set(parcels.map((p) => p.vendor))]
    .map((slug): MakerMoney => {
      const own = parcels.filter((p) => p.vendor === slug);
      const { sales, refunded, fee, earned, parcels: count } = earnings(own);
      const arrived = earnings(own.filter((p) => p.status === "delivered")).earned;
      const name = names.get(slug) || slug;
      return { slug, name, parcels: count, sales, refunded, fee, earned, arrived };
    })
    .sort((a, b) => b.earned - a.earned);
  const sums = {
    parcels: sum(makers, (m) => m.parcels),
    sales: sum(makers, (m) => m.sales),
    refunded: sum(makers, (m) => m.refunded),
    fee: sum(makers, (m) => m.fee),
    earned: sum(makers, (m) => m.earned),
    arrived: sum(makers, (m) => m.arrived),
  };
  const taken = sum(paid, (o) => o.total);
  const returned = sum(paid, (o) => o.refunded);
  // An order's refund is for its parcels first; the rest of it was shipping.
  const shippingBack = sum(paid, (o) => o.refunded - sum(o.parcels, (p) => p.refunded));
  const shipping = sum(paid, (o) => o.shipping) - shippingBack;
  return {
    period,
    orders: paid.length,
    paid: taken,
    returned,
    makers,
    sums,
    shipping,
    difference: taken - returned - sums.earned - sums.fee - shipping,
  };
}

export async function books(
  mcp: Mcp,
  staff: Staff,
  period: Period,
  now = Date.now(),
): Promise<Books> {
  allow(staff, "finance.read");
  return booksOf(await scopedOrders(mcp, staff), period, now);
}
