import { isLate, scopedOrders } from "./desk.ts";
import { isOverdue, type DisputeRow } from "./dispute-list.ts";
import type { Mcp } from "./mcp.ts";
import { makersAndReports } from "./moderation.ts";
import { scopedRefunds } from "./refunds.ts";
import { allow, can, type Staff } from "./staff.ts";

/** The staff's first page: the last day in numbers, two weeks of sales, and what waits for somebody. */

const DAY = 86_400_000;
const CHART_DAYS = 14;
const NEXT = 6;

export interface Numbers {
  orders: number;
  sales: number;
  refunded: number;
  sent: number;
}

export interface Overview {
  today: Numbers;
  dayBefore: Numbers;
  /** Oldest first; the last one is `today`. */
  days: { until: number; orders: number; sales: number }[];
  refunds: { number: string; amount: number; askedBy: string; askedAt: number }[];
  late: { number: string; maker: string; buyer: string; placedAt: number }[];
  /** Null for a role that does not read them. */
  disputes: { open: number; overdue: number; unowned: number; next: DisputeRow[] } | null;
  applications: { slug: string; name: string; craft: string; city: string }[] | null;
  reports: number | null;
}

export async function overview(mcp: Mcp, staff: Staff, now = Date.now()): Promise<Overview> {
  allow(staff, "orders.read");
  const loading = scopedOrders(mcp, staff);
  const [all, refunds, more] = await Promise.all([
    loading,
    scopedRefunds(mcp, staff),
    can(staff.role, "makers.read") && can(staff.role, "disputes.read")
      ? makersAndReports(mcp, staff, loading, now)
      : null,
  ]);
  const orders = all.filter((o) => o.status !== "placed");
  const parcels = orders.flatMap((o) =>
    o.parcels.map((parcel) => ({
      parcel,
      number: o.number,
      buyer: o.shipTo?.name ?? "",
      maker: o.lines.find((l) => l.vendor === parcel.vendor)?.vendorName || parcel.vendor,
    })),
  );
  const numbers = (until: number): Numbers => {
    const within = (at: number | null): boolean => at !== null && at > until - DAY && at <= until;
    const placed = orders.filter((o) => within(o.placedAt));
    return {
      orders: placed.length,
      sales: placed.reduce((sum, o) => sum + o.total, 0),
      refunded: refunds
        .filter((r) => r.status === "done" && within(r.doneAt))
        .reduce((sum, r) => sum + r.amount, 0),
      sent: parcels.filter((p) => within(p.parcel.shippedAt)).length,
    };
  };
  const open = more?.disputes.filter((d) => d.status !== "closed") ?? [];
  return {
    today: numbers(now),
    dayBefore: numbers(now - DAY),
    days: Array.from({ length: CHART_DAYS }, (_, i) => {
      const until = now - (CHART_DAYS - 1 - i) * DAY;
      const { orders: count, sales } = numbers(until);
      return { until, orders: count, sales };
    }),
    refunds: refunds
      .filter((r) => r.status === "waiting")
      .map(({ number, amount, askedBy, askedAt }) => ({ number, amount, askedBy, askedAt })),
    late: parcels
      .filter((p) => isLate(p.parcel, now))
      .map(({ number, maker, buyer, parcel }) => ({
        number,
        maker,
        buyer,
        placedAt: parcel.placedAt,
      }))
      .sort((a, b) => a.placedAt - b.placedAt),
    disputes: more && {
      open: open.length,
      overdue: open.filter((d) => isOverdue(d, now)).length,
      unowned: open.filter((d) => d.owner === "").length,
      next: open.sort((a, b) => a.dueAt - b.dueAt).slice(0, NEXT),
    },
    applications:
      more &&
      more.makers
        .filter((m) => m.state === "review")
        .map(({ slug, name, craft, city }) => ({ slug, name, craft, city })),
    reports: more && more.openReports,
  };
}
