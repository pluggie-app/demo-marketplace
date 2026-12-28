import type { Mcp } from "./mcp.ts";
import { anything } from "./store.ts";
import { PARCEL_STATUSES } from "./orders.ts";
import { VENDOR_STATUSES } from "./catalogue.ts";
import { REFUND_STATUSES } from "./refunds.ts";
import { STAFF_ROLES } from "./staff.ts";
import { DISPUTE_STATUSES } from "./dispute-list.ts";

/** The collections and fields the shop writes to. pluggie.yaml holds the same for a new environment. */

interface Field {
  name: string;
  type: "text" | "number" | "json" | "enum" | "boolean" | "date";
  label: string;
  required?: boolean;
  unique?: boolean;
  indexed?: boolean;
  options?: readonly string[];
}

const customer: Field = { name: "customer", type: "text", label: "Shopper id", required: true };
const text = (name: string, label: string, required = false): Field => ({
  name,
  type: "text",
  label,
  required,
});
const time = (name: string, label: string): Field => ({ name, type: "number", label });
const date = (name: string, label: string): Field => ({ name, type: "date", label });

const list = (name: string, label: string, options: readonly string[]): Field => ({
  name,
  type: "enum",
  label,
  options,
  required: true,
});
const cents = (name: string, label: string): Field => ({ name, type: "number", label });
const data = (name: string, label: string): Field => ({ name, type: "json", label });
const flag = (name: string, label: string): Field => ({ name, type: "boolean", label });
const indexed = (field: Field): Field => ({ ...field, indexed: true });

interface Collection {
  name: string;
  displayName: string;
  fields: Field[];
  /** Kept off the delivery API altogether. */
  access?: { private: true };
}

export const NEW_COLLECTIONS: readonly Collection[] = [
  {
    name: "parcels",
    displayName: "Parcels",
    fields: [
      { ...text("number", "Order number", true), indexed: true },
      { ...text("vendor", "Maker", true), indexed: true },
      { ...customer, indexed: true },
      { name: "status", type: "enum", label: "Status", options: PARCEL_STATUSES, required: true },
      { name: "lines", type: "json", label: "Lines", required: true },
      { name: "subtotal", type: "number", label: "Subtotal in cents", required: true },
      { name: "ship_to", type: "json", label: "Ship to", required: true },
      text("carrier", "Carrier"),
      text("tracking", "Tracking code"),
      { ...time("placed_at", "Placed at (ms)"), required: true },
      time("shipped_at", "Shipped at (ms)"),
      time("delivered_at", "Delivered at (ms)"),
    ],
  },
  {
    name: "addresses",
    displayName: "Addresses",
    fields: [
      { ...customer, indexed: true },
      text("name", "Name", true),
      text("address", "Street address", true),
      text("city", "Town or city", true),
      text("postcode", "Postcode", true),
      { name: "is_default", type: "boolean", label: "Default" },
    ],
  },
  {
    name: "makers",
    displayName: "Maker accounts",
    fields: [
      { ...text("user", "User id", true), unique: true },
      { ...text("vendor", "Shop", true), unique: true },
    ],
  },
  {
    name: "staff",
    displayName: "Staff",
    access: { private: true },
    fields: [
      { ...text("user", "User id", true), unique: true },
      text("name", "Name", true),
      list("role", "Role", STAFF_ROLES),
    ],
  },
  {
    name: "refunds",
    displayName: "Refunds",
    access: { private: true },
    fields: [
      { ...text("key", "Request", true), unique: true },
      indexed(text("number", "Order number", true)),
      indexed(customer),
      cents("amount", "Amount in cents"),
      data("split", "Share of each parcel and of shipping"),
      text("reason", "Reason", true),
      list("status", "Status", REFUND_STATUSES),
      flag("cancels", "Cancels the order"),
      text("dispute", "Dispute"),
      flag("returns", "Puts the pieces back in stock"),
      text("asked_by", "Asked by", true),
      time("asked_at", "Asked at (ms)"),
      text("decided_by", "Decided by"),
      time("done_at", "Done at (ms)"),
    ],
  },
  {
    name: "order_notes",
    displayName: "Order notes",
    access: { private: true },
    fields: [
      indexed(text("number", "Order number", true)),
      indexed(customer),
      text("author", "Author", true),
      text("role", "Role", true),
      text("text", "Note", true),
      time("at", "Written at (ms)"),
    ],
  },
  {
    name: "staff_log",
    displayName: "Staff actions",
    access: { private: true },
    fields: [
      indexed(customer),
      text("actor", "Who", true),
      text("role", "Role", true),
      text("action", "Action", true),
      indexed(text("subject", "Subject", true)),
      data("before", "Before"),
      data("after", "After"),
      text("reason", "Reason"),
      time("at", "At (ms)"),
    ],
  },
  {
    name: "disputes",
    displayName: "Disputes",
    access: { private: true },
    fields: [
      { ...text("ref", "Reference", true), unique: true },
      indexed(text("number", "Order number", true)),
      indexed(customer),
      indexed(text("vendor", "Maker", true)),
      text("parcel", "Parcel", true),
      text("problem", "Problem", true),
      list("status", "Status", DISPUTE_STATUSES),
      text("owner", "Owner"),
      time("due_at", "Due at (ms)"),
      text("opened_by", "Opened by", true),
      time("opened_at", "Opened at (ms)"),
      text("outcome", "Outcome"),
      text("refund", "Refund request"),
      time("closed_at", "Closed at (ms)"),
    ],
  },
  {
    name: "dispute_messages",
    displayName: "Dispute messages",
    access: { private: true },
    fields: [
      indexed(text("ref", "Dispute", true)),
      indexed(customer),
      text("side", "Side", true),
      text("name", "Name", true),
      text("text", "Message", true),
      time("at", "Sent at (ms)"),
    ],
  },
];

export const ADDED_FIELDS: readonly { name: string; displayName: string; addFields: Field[] }[] = [
  {
    name: "vendors",
    displayName: "Vendors",
    addFields: [
      text("craft", "Craft"),
      { name: "status", type: "enum", label: "Status", options: VENDOR_STATUSES },
      cents("paid_out", "Paid out in cents"),
      date("paid_out_on", "Last payout"),
      date("stock_changed_on", "Last stock change"),
    ],
  },
  {
    name: "orders",
    displayName: "Orders",
    addFields: [
      { name: "shipping", type: "number", label: "Shipping in cents" },
      { name: "ship_to", type: "json", label: "Ship to" },
      text("reservation", "Stock reservation"),
      text("payment_id", "Payment"),
      time("placed_at", "Placed at (ms)"),
      cents("refunded", "Refunded in cents"),
      time("cancelled_at", "Cancelled at (ms)"),
      date("placed_on", "Placed"),
      time("refund_asked_at", "Refund asked at (ms)"),
    ],
  },
  {
    name: "parcels",
    displayName: "Parcels",
    addFields: [
      cents("refunded", "Refunded in cents"),
      time("cancelled_at", "Cancelled at (ms)"),
      date("placed_on", "Placed"),
    ],
  },
  { name: "refunds", displayName: "Refunds", addFields: [date("done_on", "Paid back")] },
  {
    name: "order_notes",
    displayName: "Staff notes and rulings",
    addFields: [
      { ...text("ref", "Reference of a ruling or report"), unique: true },
      indexed(text("record", "Ruling or report")),
      text("state", "State"),
      data("details", "Details"),
    ],
  },
  {
    name: "carts",
    displayName: "Carts",
    addFields: [time("reminded_at", "Reminded at (ms)"), time("saved_at", "Saved at (ms)")],
  },
];

export async function defineCollection(
  mcp: Mcp,
  c: (typeof NEW_COLLECTIONS)[number] | (typeof ADDED_FIELDS)[number],
): Promise<void> {
  await mcp.call("define_collection", { ...c }, anything);
}
