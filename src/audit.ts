import type { Staff } from "./staff.ts";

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
