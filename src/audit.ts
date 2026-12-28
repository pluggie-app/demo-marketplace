import { z } from "zod";
import type { Mcp } from "./mcp.ts";
import { formatMoney } from "./model.ts";
import {
  allow,
  can,
  inScope,
  scopeFilter,
  STAFF_ROLES,
  type Permission,
  type Staff,
  type StaffRole,
} from "./staff.ts";
import { find } from "./store.ts";

/** One line of the audit trail for each staff action, written in the same transaction as the action. */

export const ACTIONS = {
  "order.note": "Wrote a note",
  "order.cancel": "Cancelled an order",
  "refund.make": "Refunded",
  "refund.ask": "Asked for a refund",
  "refund.approve": "Approved a refund",
  "refund.decline": "Declined a refund",
  "dispute.open": "Opened a dispute",
  "dispute.take": "Took a dispute",
  "dispute.release": "Gave a dispute back",
  "dispute.message": "Wrote in a dispute",
  "maker.approve": "Approved a maker",
  "maker.decline": "Declined a maker",
  "maker.suspend": "Suspended a maker",
  "maker.restore": "Restored a maker",
  "report.hide": "Hid what was reported",
  "report.keep": "Kept what was reported",
  "dispute.reject": "Closed a dispute without a refund",
  "payout.record": "Recorded a payout",
  "stock.change": "Changed stock",
} as const;
export type Action = keyof typeof ACTIONS;

export interface Deed {
  action: Action;
  /** What it was done to: an order number, a dispute, a shop. */
  subject: string;
  /** Whose data it belongs to, so a demo visit's trail stays in that visit. */
  customer: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  reason?: string;
}

export const logOp = (staff: Staff, deed: Deed, now: number): Record<string, unknown> => ({
  op: "create",
  collection: "staff_log",
  data: {
    before: {},
    after: {},
    reason: "",
    ...deed,
    actor: staff.name,
    role: staff.role,
    at: now,
  },
});

const isAction = (name: string): name is Action => Object.hasOwn(ACTIONS, name);

const logSchema = z.object({
  action: z.string(),
  subject: z.string(),
  customer: z.string(),
  before: z.record(z.string(), z.unknown()).nullish(),
  after: z.record(z.string(), z.unknown()).nullish(),
  reason: z.string().nullish(),
  actor: z.string(),
  role: z.enum(STAFF_ROLES),
  at: z.number(),
});

export type Area = "orders" | "disputes" | "makers" | "reports";

/** One line of the trail, as the page shows it. */
export interface LogLine {
  id: string;
  at: number;
  actor: string;
  role: StaffRole;
  action: string;
  area: Area;
  subject: string;
  /** Where the thing it was done to can be seen; empty when the role may not open it. */
  href: string;
  changes: { name: string; before: string; after: string }[];
  reason: string;
}

const isMoney = (name: string): boolean => ["refunded", "asked", "paid_out"].includes(name);
const shown = (name: string, value: unknown): string => {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value === "number") return isMoney(name) ? formatMoney(value) : String(value);
  const words = typeof value === "string" ? value : JSON.stringify(value);
  // A key such as waiting_maker is not a word people use.
  return words.replace(/^waiting_(buyer|maker)$/, "waiting for the $1");
};

const areaOf = (action: string): Area =>
  /^(maker|payout|stock)\./.test(action)
    ? "makers"
    : action.startsWith("report.")
      ? "reports"
      : action.startsWith("dispute.")
        ? "disputes"
        : "orders";
const OPENS: Record<Area, Permission> = {
  orders: "orders.read",
  disputes: "disputes.read",
  makers: "makers.read",
  reports: "reports.decide",
};
const hrefOf = (staff: Staff, area: Area, subject: string): string =>
  !can(staff.role, OPENS[area])
    ? ""
    : area === "reports"
      ? "/staff/reports?view=decided"
      : `/staff/${area}/${subject}`;

/** The newest lines first; a demo role reads only what was done in its own visit. */
export async function trail(mcp: Mcp, staff: Staff): Promise<LogLine[]> {
  allow(staff, "audit.read");
  const rows = await find(mcp, "staff_log", logSchema, [scopeFilter(staff)], 500, {
    field: "at",
    dir: "desc",
  });
  return rows
    .filter((r) => inScope(staff, r.customer))
    .map((r) => {
      const before = r.before ?? {};
      const after = r.after ?? {};
      return {
        id: r.id,
        at: r.at,
        actor: r.actor,
        role: r.role,
        action: isAction(r.action) ? ACTIONS[r.action] : r.action,
        area: areaOf(r.action),
        subject: r.subject,
        href: hrefOf(staff, areaOf(r.action), r.subject),
        changes: Object.keys(after).map((name) => ({
          name,
          before: shown(name, before[name]),
          after: shown(name, after[name]),
        })),
        reason: r.reason ?? "",
      };
    })
    .sort((a, b) => b.at - a.at);
}
