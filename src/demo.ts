import type { Mcp } from "./mcp.ts";
import { DEMO_SHOP, PRODUCTS, SHIPPING_CENTS, CURRENCY, VENDORS, skusOf } from "./model.ts";
import { parcelData, splitByMaker, type OrderLine } from "./orders.ts";
import type { ShipTo } from "./shopper.ts";
import { anything } from "./store.ts";
import { artOf } from "./art.ts";

/** "Try the demo": every visitor gets sample records of their own, so nobody sees or changes another's. */

export const DEMO_NAME = "Sample shopper";
export const DEMO_ADDRESS: ShipTo = {
  name: "Sample Shopper",
  address: "12 Example Street",
  city: "Portland",
  postcode: "97200",
};

const DAY = 24 * 3_600_000;

export function sampleLine(sku: string, qty: number): OrderLine {
  for (const p of PRODUCTS) {
    const s = skusOf(p).find((x) => x.code === sku);
    if (!s) continue;
    const vendor = VENDORS.find((v) => v.slug === p.vendor);
    if (!vendor) throw new Error(`unknown maker ${p.vendor}`);
    return {
      sku,
      qty,
      title: p.title,
      unit: s.cents,
      total: s.cents * qty,
      options: s.options,
      handle: p.handle,
      image: artOf(p.handle, s.options),
      vendor: p.vendor,
      vendorName: vendor.name,
    };
  }
  throw new Error(`unknown sku ${sku}`);
}

interface SampleOrder {
  age: number;
  lines: OrderLine[];
  /** How many days after the order the parcels left and arrived. */
  shipped?: number;
  delivered?: number;
}

const orders = (): SampleOrder[] => [
  {
    age: 16,
    lines: [sampleLine("harbour-mug-moss", 2), sampleLine("amber-candle-classic", 1)],
    shipped: 1,
    delivered: 4,
  },
  { age: 2, lines: [sampleLine("market-tote-indigo", 1)], shipped: 1 },
];

/** Parcels only the sample workshop sees: work waiting, on its way and done. */
const workshop = (): SampleOrder[] => [
  { age: 0, lines: [sampleLine("tidepool-bowl-large", 2)] },
  { age: 1, lines: [sampleLine("harbour-mug-oat", 4), sampleLine("ridge-vase-ink", 1)] },
  { age: 5, lines: [sampleLine("harbour-mug-slate", 2)], shipped: 2 },
  { age: 11, lines: [sampleLine("ridge-vase-bone", 1)], shipped: 1, delivered: 4 },
];

const NEIGHBOURS: readonly ShipTo[] = [
  { name: "Sample order 1", address: "4 Example Lane", city: "Hudson", postcode: "12500" },
  { name: "Sample order 2", address: "88 Example Road", city: "Madison", postcode: "53700" },
  { name: "Sample order 3", address: "7 Example Row", city: "Asheville", postcode: "28800" },
  { name: "Sample order 4", address: "31 Example Way", city: "Charleston", postcode: "29400" },
];

/** The rows one demo visitor starts with, written together. */
export function demoOps(id: string, now: number): Record<string, unknown>[] {
  const tag = id.replace(/[^a-z0-9]/gi, "").slice(-6).toUpperCase();
  const add = (collection: string, data: Record<string, unknown>) => ({
    op: "create",
    collection,
    data,
  });
  const parcel = (o: SampleOrder, number: string, vendor: string, l: OrderLine[], to: ShipTo) => {
    const placed = now - o.age * DAY;
    return add("parcels", {
      ...parcelData(number, id, vendor, l, to, placed),
      ...(o.shipped === undefined
        ? {}
        : {
            status: o.delivered === undefined ? "shipped" : "delivered",
            carrier: "Post",
            tracking: `SAMPLE-${tag}`,
            shipped_at: placed + o.shipped * DAY,
          }),
      ...(o.delivered === undefined ? {} : { delivered_at: placed + o.delivered * DAY }),
    });
  };
  return [
    add("addresses", { ...DEMO_ADDRESS, customer: id, is_default: true }),
    add("wishlists", { customer: id, handles: ["hearth-throw", "oakstem-lamp", "tideline-ring"] }),
    ...orders().flatMap((o, i) => {
      const number = `LH-${tag}S${i + 1}`;
      const subtotal = o.lines.reduce((sum, l) => sum + l.total, 0);
      return [
        add("orders", {
          number,
          customer: id,
          status: "paid",
          lines: o.lines,
          total: subtotal + SHIPPING_CENTS,
          shipping: SHIPPING_CENTS,
          currency: CURRENCY,
          ship_to: DEMO_ADDRESS,
          placed_at: now - o.age * DAY,
        }),
        ...[...splitByMaker(o.lines)].map(([v, l]) => parcel(o, number, v, l, DEMO_ADDRESS)),
      ];
    }),
    ...workshop().map((o, i) =>
      parcel(o, `LH-${tag}W${i + 1}`, DEMO_SHOP, o.lines, NEIGHBOURS[i] ?? DEMO_ADDRESS),
    ),
  ];
}

export async function startDemo(mcp: Mcp, id: string, now = Date.now()): Promise<void> {
  await mcp.call("transact", { ops: demoOps(id, now), idempotencyKey: `start-${id}` }, anything);
}
