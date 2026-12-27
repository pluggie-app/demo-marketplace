import type { Mcp } from "./mcp.ts";
import { anything } from "./store.ts";
import { PARCEL_STATUSES } from "./orders.ts";
import { VENDOR_STATUSES } from "./catalogue.ts";

/** The collections and fields the shop writes to. pluggie.yaml holds the same for a new environment. */

interface Field {
  name: string;
  type: "text" | "number" | "json" | "enum" | "boolean";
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

export const NEW_COLLECTIONS: readonly { name: string; displayName: string; fields: Field[] }[] = [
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
];

export const ADDED_FIELDS: readonly { name: string; displayName: string; addFields: Field[] }[] = [
  {
    name: "vendors",
    displayName: "Vendors",
    addFields: [
      text("craft", "Craft"),
      { name: "status", type: "enum", label: "Status", options: VENDOR_STATUSES },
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
