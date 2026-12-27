import { z } from "zod";
import type { Mcp } from "./mcp.ts";
import { PRODUCTS, SHIPPING_CENTS, CURRENCY, VENDORS, skusOf } from "./model.ts";
import { parcelData, splitByMaker, type OrderLine } from "./orders.ts";
import type { ShipTo } from "./shopper.ts";
import { anything, findOne } from "./store.ts";
import { artOf } from "./art.ts";
import { startedAt } from "./visitor.ts";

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
  /** Which sample buyer placed it; without one it is the visitor's own. */
  buyer?: number;
  /** The maker in it whose parcel has still not left. */
  stuck?: string;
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

/** Orders of other sample buyers that the sample workshop has to pack, has sent or has finished. */
const workshop = (): SampleOrder[] => [
  { buyer: 1, age: 0, lines: [sampleLine("tidepool-bowl-large", 2)] },
  { buyer: 2, age: 1, lines: [sampleLine("harbour-mug-oat", 4), sampleLine("ridge-vase-ink", 1)] },
  { buyer: 3, age: 5, lines: [sampleLine("harbour-mug-slate", 2)], shipped: 2 },
  { buyer: 4, age: 11, lines: [sampleLine("ridge-vase-bone", 1)], shipped: 1, delivered: 4 },
];

const BUYERS: readonly ShipTo[] = [
  { name: "Ada Sample", address: "4 Example Lane", city: "Hudson", postcode: "12500" },
  { name: "Ben Sample", address: "88 Example Road", city: "Madison", postcode: "53700" },
  { name: "Cleo Sample", address: "7 Example Row", city: "Asheville", postcode: "28800" },
  { name: "Dev Sample", address: "31 Example Way", city: "Charleston", postcode: "29400" },
  { name: "Edie Sample", address: "19 Example Hill", city: "Duluth", postcode: "55800" },
  { name: "Finn Sample", address: "2 Example Court", city: "Santa Fe", postcode: "87500" },
  { name: "Gwen Sample", address: "64 Example Avenue", city: "Burlington", postcode: "05400" },
  { name: "Hugo Sample", address: "150 Example Place", city: "Savannah", postcode: "31400" },
  { name: "Iris Sample", address: "9 Example Bend", city: "Bend", postcode: "97700" },
  { name: "Jonas Sample", address: "27 Example Close", city: "Ithaca", postcode: "14850" },
];

type Draft = [buyer: number, age: number, lines: [sku: string, qty: number][], rest?: Partial<SampleOrder>];
const MARKET: readonly Draft[] = [
  [5, 0.05, [["amber-candle-classic", 2]]],
  [6, 0.12, [["hearth-throw-rust", 1], ["dusk-taper-honey", 2]]],
  [7, 0.2, [["tideline-ring-7", 1]]],
  [1, 0.3, [["fieldnotes-book-sage", 3], ["brass-pencil-long", 1]]],
  [8, 0.9, [["oakstem-lamp-smoked", 1], ["amber-candle-grand", 1]]],
  [9, 1.2, [["pebble-pendant-45cm", 1]]],
  [2, 1.6, [["market-tote-natural", 2], ["letterpress-cards-tides", 1]], { shipped: 1 }],
  [10, 2.1, [["tidepool-bowl-small", 1], ["fieldday-towel-hand", 2]]],
  [3, 2.4, [["sandbar-studs-bright", 1]], { shipped: 1 }],
  [5, 3.6, [["hearth-throw-charcoal", 1], ["harbour-mug-slate", 2]], { shipped: 1, stuck: "threadwell" }],
  [4, 4.2, [["oakstem-lamp-natural", 1]]],
  [6, 4.8, [["letterpress-cards-botanical", 2]], { shipped: 1, delivered: 3 }],
  [7, 5.5, [["ridge-vase-bone", 1], ["amber-candle-travel", 2]], { shipped: 1, delivered: 4 }],
  [8, 6.3, [["tideline-ring-8", 1], ["sandbar-studs-oxidised", 1]], { shipped: 2 }],
  [9, 7.1, [["fieldday-towel-bath", 2]], { shipped: 1, delivered: 5 }],
  [10, 8.4, [["harbour-mug-moss", 4]], { shipped: 2, delivered: 5 }],
  [1, 9.6, [["brass-pencil-short", 1], ["fieldnotes-book-plum", 2]], { shipped: 1, delivered: 4 }],
  [2, 12.2, [["hearth-throw-oatmeal", 1]], { shipped: 2, delivered: 6 }],
  [3, 14.7, [["pebble-pendant-60cm", 1], ["dusk-taper-ash", 1]], { shipped: 1, delivered: 5 }],
  [4, 18.3, [["amber-candle-classic", 1], ["tidepool-bowl-large", 1]], { shipped: 2, delivered: 6 }],
  [5, 21.9, [["market-tote-indigo", 1], ["fieldnotes-book-sand", 1]], { shipped: 1, delivered: 4 }],
  [6, 26.5, [["oakstem-lamp-natural", 1]], { shipped: 3, delivered: 7 }],
];
const market = (): SampleOrder[] =>
  MARKET.map(([buyer, age, lines, rest]) => ({
    buyer,
    age,
    lines: lines.map(([sku, qty]) => sampleLine(sku, qty)),
    ...rest,
  }));

type Op = Record<string, unknown>;
const add = (collection: string, data: Record<string, unknown>): Op => ({
  op: "create",
  collection,
  data,
});
const tagOf = (id: string): string => id.replace(/[^a-z0-9]/gi, "").slice(-6).toUpperCase();
/** Sample buyers belong to one visit; staff and the sample workshop find them by the visit's id. */
const buyerId = (visit: string, buyer: number | undefined): string =>
  buyer === undefined ? visit : `${visit}.b${buyer}`;

/** One paid order and its parcels, as checkout would have left them. */
function orderOps(visit: string, number: string, o: SampleOrder, now: number): Op[] {
  const customer = buyerId(visit, o.buyer);
  const shipTo = o.buyer === undefined ? DEMO_ADDRESS : (BUYERS[o.buyer - 1] ?? DEMO_ADDRESS);
  const placed = Math.round(now - o.age * DAY);
  const sent = (days: number) => Math.min(now, Math.round(placed + days * DAY));
  const travel = (vendor: string): Record<string, unknown> =>
    o.shipped === undefined || o.stuck === vendor
      ? {}
      : {
          status: o.delivered === undefined ? "shipped" : "delivered",
          carrier: "Post",
          tracking: `SAMPLE-${number.slice(3)}`,
          shipped_at: sent(o.shipped),
          ...(o.delivered === undefined ? {} : { delivered_at: sent(o.delivered) }),
        };
  return [
    add("orders", {
      number,
      customer,
      status: "paid",
      lines: o.lines,
      total: o.lines.reduce((sum, l) => sum + l.total, 0) + SHIPPING_CENTS,
      shipping: SHIPPING_CENTS,
      currency: CURRENCY,
      ship_to: shipTo,
      placed_at: placed,
    }),
    ...[...splitByMaker(o.lines)].map(([vendor, lines]) =>
      add("parcels", {
        ...parcelData(number, customer, vendor, lines, shipTo, placed),
        ...travel(vendor),
      }),
    ),
  ];
}

/** The rows one demo visitor starts with, written together. */
export function demoOps(id: string, now: number): Op[] {
  const tag = tagOf(id);
  return [
    add("addresses", { ...DEMO_ADDRESS, customer: id, is_default: true }),
    add("wishlists", { customer: id, handles: ["hearth-throw", "oakstem-lamp", "tideline-ring"] }),
    ...orders().flatMap((o, i) => orderOps(id, `LH-${tag}S${i + 1}`, o, now)),
    ...workshop().flatMap((o, i) => orderOps(id, `LH-${tag}W${i + 1}`, o, now)),
  ];
}

export async function startDemo(mcp: Mcp, id: string, now = Date.now()): Promise<void> {
  await mcp.call("transact", { ops: demoOps(id, now), idempotencyKey: `start-${id}` }, anything);
}

/** What the staff area adds to a visit: a marketplace's worth of orders and work already under way. */
export function staffOps(id: string, now: number): Op[] {
  const tag = tagOf(id);
  const number = (i: number): string => `LH-${tag}${String(i).padStart(2, "0")}`;
  const placed = market();
  const note = (i: number, text: string, age: number) =>
    add("order_notes", {
      number: number(i),
      customer: buyerId(id, placed[i - 1]?.buyer),
      author: "Sample support agent",
      role: "support",
      text,
      at: Math.round(now - age * DAY),
    });
  const lamp = placed[21];
  if (!lamp) throw new Error("the sample refund has no order");
  return [
    ...placed.flatMap((o, i) => orderOps(id, number(i + 1), o, now)),
    note(10, "Buyer asked where the throw is. Wrote to Threadwell; they are waiting for wool.", 0.4),
    note(11, "Over the three-day promise. Ask Ember Lane for a date before offering a refund.", 0.6),
    add("refunds", {
      key: `sample-${number(22)}`,
      number: number(22),
      customer: buyerId(id, lamp.buyer),
      amount: 11_800,
      split: {},
      reason: "Lamp arrived with a cracked base; the photo shows it",
      status: "waiting",
      cancels: false,
      returns: false,
      dispute: "",
      asked_by: "Sample support agent",
      asked_at: Math.round(now - 0.3 * DAY),
    }),
  ];
}

const BATCH = 25;

/** Written once, the first time a visit enters as staff; every time after that finds it there. */
export async function startStaffDemo(mcp: Mcp, id: string): Promise<void> {
  const first = await findOne(mcp, "orders", z.object({}).loose(), "number", `LH-${tagOf(id)}01`);
  if (first) return;
  // The visit's own start, so a repeated write carries the same rows.
  const ops = staffOps(id, startedAt(id));
  const batches = Array.from({ length: Math.ceil(ops.length / BATCH) }, (_, i) =>
    ops.slice(i * BATCH, (i + 1) * BATCH),
  );
  // The first batch holds the order looked for above, so it goes last: a cut-off start begins again.
  for (const [i, batch] of [...batches.entries()].reverse())
    await mcp.call(
      "transact",
      { ops: batch, idempotencyKey: `staff-${id}-${i}` },
      anything,
    );
}
