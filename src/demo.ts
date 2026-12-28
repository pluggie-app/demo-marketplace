import { z } from "zod";
import { logOp, type Deed } from "./audit.ts";
import type { DisputeStatus, Outcome, Problem } from "./dispute-list.ts";
import type { Side } from "./disputes.ts";
import type { Mcp } from "./mcp.ts";
import { PRODUCTS, SHIPPING_CENTS, CURRENCY, VENDORS, skusOf } from "./model.ts";
import { dateOf, parcelData, splitByMaker, type OrderLine } from "./orders.ts";
import type { ReportReason } from "./moderation-list.ts";
import { SHIPPING_PART } from "./refunds.ts";
import { newReport } from "./moderation.ts";
import { createRecord } from "./records.ts";
import type { Review } from "./reviews.ts";
import { reviewKey, rulingRef, type Application } from "./rulings.ts";
import type { ShipTo } from "./shopper.ts";
import { ROLE_NAMES, type StaffRole } from "./staff.ts";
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

type Draft = [
  buyer: number,
  age: number,
  lines: [sku: string, qty: number][],
  rest?: Partial<SampleOrder>,
];
const MARKET: readonly Draft[] = [
  [5, 0.05, [["amber-candle-classic", 2]]],
  [
    6,
    0.12,
    [
      ["hearth-throw-rust", 1],
      ["dusk-taper-honey", 2],
    ],
  ],
  [7, 0.2, [["tideline-ring-7", 1]]],
  [
    1,
    0.3,
    [
      ["fieldnotes-book-sage", 3],
      ["brass-pencil-long", 1],
    ],
  ],
  [
    8,
    0.9,
    [
      ["oakstem-lamp-smoked", 1],
      ["amber-candle-grand", 1],
    ],
  ],
  [9, 1.2, [["pebble-pendant-45cm", 1]]],
  [
    2,
    1.6,
    [
      ["market-tote-natural", 2],
      ["letterpress-cards-tides", 1],
    ],
    { shipped: 1 },
  ],
  [
    10,
    2.1,
    [
      ["tidepool-bowl-small", 1],
      ["fieldday-towel-hand", 2],
    ],
  ],
  [3, 2.4, [["sandbar-studs-bright", 1]], { shipped: 1 }],
  [
    5,
    3.6,
    [
      ["hearth-throw-charcoal", 1],
      ["harbour-mug-slate", 2],
    ],
    { shipped: 1, stuck: "threadwell" },
  ],
  [4, 4.2, [["oakstem-lamp-natural", 1]]],
  [6, 4.8, [["letterpress-cards-botanical", 2]], { shipped: 1, delivered: 3 }],
  [
    7,
    5.5,
    [
      ["ridge-vase-bone", 1],
      ["amber-candle-travel", 2],
    ],
    { shipped: 1, delivered: 4 },
  ],
  [
    8,
    6.3,
    [
      ["tideline-ring-8", 1],
      ["sandbar-studs-oxidised", 1],
    ],
    { shipped: 2 },
  ],
  [9, 7.1, [["fieldday-towel-bath", 2]], { shipped: 1, delivered: 5 }],
  [10, 8.4, [["harbour-mug-moss", 4]], { shipped: 2, delivered: 5 }],
  [
    1,
    9.6,
    [
      ["brass-pencil-short", 1],
      ["fieldnotes-book-plum", 2],
    ],
    { shipped: 1, delivered: 4 },
  ],
  [2, 12.2, [["hearth-throw-oatmeal", 1]], { shipped: 2, delivered: 6 }],
  [
    3,
    14.7,
    [
      ["pebble-pendant-60cm", 1],
      ["dusk-taper-ash", 1],
    ],
    { shipped: 1, delivered: 5 },
  ],
  [
    4,
    18.3,
    [
      ["amber-candle-classic", 1],
      ["tidepool-bowl-large", 1],
    ],
    { shipped: 2, delivered: 6 },
  ],
  [
    5,
    21.9,
    [
      ["market-tote-indigo", 1],
      ["fieldnotes-book-sand", 1],
    ],
    { shipped: 1, delivered: 4 },
  ],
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
const tagOf = (id: string): string =>
  id
    .replace(/[^a-z0-9]/gi, "")
    .slice(-6)
    .toUpperCase();
/** Sample buyers belong to one visit; staff and the sample workshop find them by the visit's id. */
const buyerId = (visit: string, buyer: number | undefined): string =>
  buyer === undefined ? visit : `${visit}.b${buyer}`;

/** One paid order and its parcels, as checkout would have left them. */
function orderOps(
  visit: string,
  number: string,
  o: SampleOrder,
  now: number,
  back?: SampleRefund,
): Op[] {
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
      placed_on: dateOf(placed),
      ...(back && { refunded: back.amount }),
    }),
    ...[...splitByMaker(o.lines)].map(([vendor, lines]) =>
      add("parcels", {
        ...parcelData(number, customer, vendor, lines, shipTo, placed),
        ...travel(vendor),
        ...(back?.vendor === vendor && { refunded: back.amount }),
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

/** False once the visit's sample orders are erased to make room for newer visits. */
export const isKept = async (mcp: Mcp, id: string): Promise<boolean> =>
  (await findOne(mcp, "orders", z.object({}).loose(), "customer", id)) !== null;

interface SampleDispute {
  /** Its place in the market's list of orders, from 1, or the visitor's own first order. */
  order: number | "own";
  vendor: string;
  problem: Problem;
  status: DisputeStatus;
  owned?: boolean;
  /** Days from now; below zero it is overdue. */
  due: number;
  talk: [side: Side, age: number, text: string][];
  outcome?: Outcome;
  refund?: string;
  closed?: number;
}
const SAMPLE_DISPUTES: readonly SampleDispute[] = [
  {
    order: "own",
    vendor: "kiln-and-kin",
    problem: "damaged",
    status: "waiting_maker",
    due: 0.9,
    talk: [
      ["buyer", 0.4, "One of the mugs has a crack along the handle."],
      [
        "staff",
        0.3,
        "Sorry to hear it. Kiln & Kin, can you send a new one, or shall we refund it?",
      ],
    ],
  },
  {
    order: 14,
    vendor: "saltmarsh-silver",
    problem: "missing",
    status: "open",
    due: -0.2,
    talk: [["buyer", 1.2, "Tracking has not moved for three days. Is my parcel lost?"]],
  },
  {
    order: 13,
    vendor: "kiln-and-kin",
    problem: "damaged",
    status: "waiting_maker",
    owned: true,
    due: 0.6,
    talk: [
      ["buyer", 1.1, "The vase arrived with a chip in the rim, about the size of a fingernail."],
      [
        "staff",
        0.9,
        "Sorry about that. Kiln & Kin, did this one leave the workshop without a chip?",
      ],
    ],
  },
  {
    order: 11,
    vendor: "ember-lane",
    problem: "late",
    status: "open",
    owned: true,
    due: 0.25,
    talk: [
      ["buyer", 0.8, "I ordered this lamp for Saturday. Has it left yet?"],
      ["staff", 0.7, "It has not. Ember Lane, when can you send it?"],
      ["maker", 0.5, "The oak is still drying. Tuesday at the earliest, I am sorry."],
    ],
  },
  {
    order: 15,
    vendor: "threadwell",
    problem: "different",
    status: "waiting_buyer",
    owned: true,
    due: 1.4,
    talk: [
      ["buyer", 0.7, "The towels are much thinner than in the picture."],
      [
        "staff",
        0.6,
        "Thank you for telling us. Would you like to return them or keep them for less?",
      ],
    ],
  },
  {
    order: 16,
    vendor: "kiln-and-kin",
    problem: "different",
    status: "closed",
    owned: true,
    due: -1,
    outcome: "none",
    closed: 1.5,
    talk: [
      ["buyer", 2.6, "The four mugs do not have exactly the same green."],
      ["maker", 2.1, "Every glaze comes out a little different; the page says so."],
      ["staff", 1.5, "The page describes this, so there is no refund. Thank you both."],
    ],
  },
];
const LAMP: SampleDispute = {
  order: 22,
  vendor: "ember-lane",
  problem: "damaged",
  status: "open",
  owned: true,
  due: 0.7,
  outcome: "return",
  talk: [
    ["buyer", 0.6, "The base of the lamp is cracked right through. It does not stand safely."],
    ["maker", 0.4, "That must have happened on the way. Please send it back, I can repair it."],
  ],
};

interface SampleRefund {
  /** Its order's place in the market's list, from 1. */
  order: number;
  /** The maker whose parcel it is for; without one it gives back the shipping. */
  vendor?: string;
  amount: number;
  age: number;
  role: StaffRole;
  reason: string;
}
const REFUNDED: readonly SampleRefund[] = [
  {
    order: 18,
    amount: SHIPPING_CENTS,
    age: 0.45,
    role: "support",
    reason: "The throw came two days after the promised date",
  },
  {
    order: 19,
    vendor: "saltmarsh-silver",
    amount: 1500,
    age: 1.4,
    role: "manager",
    reason: "Scratch on the back; the buyer keeps it for less",
  },
];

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
  const refundKey = `sample-${number(22)}`;
  const at = (age: number): number => Math.round(now - age * DAY);
  const dispute = (d: SampleDispute): Op[] => {
    const own = d.order === "own";
    const order = own ? orders()[0] : placed[Number(d.order) - 1];
    const about = own ? `LH-${tag}S1` : number(Number(d.order));
    const vendors = [...splitByMaker(order?.lines ?? []).keys()];
    if (!order || !vendors.includes(d.vendor)) throw new Error(`no parcel for dispute ${d.order}`);
    const ref = `D${about.slice(2)}-${vendors.indexOf(d.vendor) + 1}`;
    const customer = buyerId(id, order.buyer);
    const names: Record<Side, string> = {
      buyer: (own ? DEMO_ADDRESS : BUYERS[(order.buyer ?? 1) - 1])?.name ?? "",
      maker: VENDORS.find((v) => v.slug === d.vendor)?.name ?? "",
      staff: "Sample support agent",
    };
    const [first] = d.talk;
    if (!first) throw new Error("a dispute starts with a message");
    return [
      add("disputes", {
        ref,
        number: about,
        customer,
        vendor: d.vendor,
        parcel: d.vendor,
        problem: d.problem,
        status: d.status,
        owner: d.owned ? names.staff : "",
        due_at: at(-d.due),
        opened_by: names[first[0]],
        opened_at: at(first[1]),
        outcome: d.outcome ?? "",
        refund: d.refund ?? "",
        ...(d.closed === undefined ? {} : { closed_at: at(d.closed) }),
      }),
      ...d.talk.map(([side, age, text]) =>
        add("dispute_messages", { ref, customer, side, name: names[side], text, at: at(age) }),
      ),
    ];
  };
  const nameOf = (role: StaffRole): string => `Sample ${ROLE_NAMES[role].toLowerCase()}`;
  const did = (role: StaffRole, i: number, age: number, deed: Omit<Deed, "customer">): Op =>
    logOp(
      { visit: id, role, name: nameOf(role) },
      { ...deed, customer: buyerId(id, placed[i - 1]?.buyer) },
      at(age),
    );
  const refunded = (r: SampleRefund): Op[] => {
    const about = number(r.order);
    const by = nameOf(r.role);
    return [
      add("refunds", {
        key: `sample-${about}`,
        number: about,
        customer: buyerId(id, placed[r.order - 1]?.buyer),
        amount: r.amount,
        split: r.vendor ? {} : { [SHIPPING_PART]: r.amount },
        reason: r.reason,
        status: "done",
        asked_by: by,
        asked_at: at(r.age),
        done_at: at(r.age),
        done_on: dateOf(at(r.age)),
      }),
      did(r.role, r.order, r.age, {
        action: "refund.make",
        subject: about,
        before: { refunded: 0 },
        after: { refunded: r.amount },
        reason: r.reason,
      }),
    ];
  };
  return [
    ...placed.flatMap((o, i) =>
      orderOps(
        id,
        number(i + 1),
        o,
        now,
        REFUNDED.find((r) => r.order === i + 1),
      ),
    ),
    ...REFUNDED.flatMap(refunded),
    did("support", 22, 0.3, {
      action: "refund.ask",
      subject: number(22),
      before: { refunded: 0 },
      after: { asked: 11_800 },
      reason: "Lamp arrived with a cracked base; the photo shows it",
    }),
    did("support", 16, 1.5, {
      action: "dispute.reject",
      subject: `D${number(16).slice(2)}-1`,
      before: { status: "open" },
      after: { status: "closed", outcome: "none" },
      reason: "The page says every glaze comes out a little different",
    }),
    did("support", 15, 0.6, {
      action: "dispute.message",
      subject: `D${number(15).slice(2)}-1`,
      before: { status: "open" },
      after: { status: "waiting_buyer" },
    }),
    note(
      10,
      "Buyer asked where the throw is. Wrote to Threadwell; they are waiting for wool.",
      0.4,
    ),
    note(
      11,
      "Over the three-day promise. Ask Ember Lane for a date before offering a refund.",
      0.6,
    ),
    ...moderation(id, now),
    ...SAMPLE_DISPUTES.flatMap(dispute),
    ...dispute({ ...LAMP, refund: refundKey }),
    add("refunds", {
      key: refundKey,
      number: number(22),
      customer: buyerId(id, lamp.buyer),
      amount: 11_800,
      split: {},
      reason: "Lamp arrived with a cracked base; the photo shows it",
      status: "waiting",
      cancels: false,
      returns: true,
      dispute: `D${number(22).slice(2)}-1`,
      asked_by: "Sample support agent",
      asked_at: Math.round(now - 0.3 * DAY),
    }),
  ];
}

/** Shops asking to join, and things shoppers reported. */
const APPLICANTS: readonly (Application & { slug: string; age: number })[] = [
  {
    slug: "moss-and-mortar",
    age: 0.4,
    name: "Moss & Mortar",
    applicant: "Kit Sample",
    craft: "Ceramics",
    city: "Asheville",
    tagline: "Planters cast by hand from lime and sand",
    about:
      "I cast each planter in a mould I carve myself, then cure it for three weeks. Two sizes, four colours.",
    pieces: [
      { title: "Low planter", price: 4200 },
      { title: "Window planter", price: 6400 },
      { title: "Seedling pot, set of three", price: 2800 },
    ],
  },
  {
    slug: "northlight-weavers",
    age: 1.3,
    name: "Northlight Weavers",
    applicant: "Lou Sample",
    craft: "Textiles",
    city: "Duluth",
    tagline: "Undyed wool scarves from a floor loom",
    about:
      "Two of us weave scarves from the wool of one farm. We leave the colour as the sheep made it.",
    pieces: [
      { title: "Ribbed scarf", price: 7800 },
      { title: "Shawl", price: 12_400 },
    ],
  },
  {
    slug: "brightside-prints",
    age: 2.6,
    name: "Brightside Prints",
    applicant: "Max Sample",
    craft: "Stationery",
    city: "Tucson",
    tagline: "Posters and cards, printed on demand",
    about: "We sell many designs. A printing company prints and posts them for us.",
    pieces: [{ title: "Quote poster", price: 1900 }],
  },
];

function moderation(id: string, now: number): Op[] {
  const at = (age: number): number => Math.round(now - age * DAY);
  const report = (
    kind: "piece" | "review",
    target: string,
    handle: string,
    words: string,
    reason: ReportReason,
    text: string,
    buyer: number,
    age: number,
  ): Op => {
    const piece = PRODUCTS.find((p) => p.handle === handle);
    return createRecord(
      newReport(
        { id: buyerId(id, buyer), name: BUYERS[buyer - 1]?.name ?? "" },
        target,
        {
          kind,
          handle,
          title: piece?.title ?? handle,
          words: words || (piece?.description ?? ""),
          maker: VENDORS.find((v) => v.slug === piece?.vendor)?.name ?? "",
          reason,
          text,
        },
        at(age),
      ),
    );
  };
  // Order 16 of the marketplace: Jonas Sample's four mugs, delivered.
  const reviewer = buyerId(id, 10);
  const review: Pick<Review, "handle" | "customer"> = { handle: "harbour-mug", customer: reviewer };
  return [
    add("reviews", {
      ...review,
      name: "Jonas Sample",
      rating: 1,
      title: "Do not bother",
      body: "The potter is an idiot and so is anybody who buys this.",
      order_number: `LH-${tagOf(id)}16`,
    }),
    report(
      "review",
      reviewKey(review),
      review.handle,
      "Do not bother. The potter is an idiot and so is anybody who buys this.",
      "rude",
      "This insults the maker and says nothing about the mug.",
      4,
      0.8,
    ),
    ...APPLICANTS.map(({ slug, age, ...application }) =>
      createRecord({
        record: "ruling",
        ref: rulingRef(id, "maker", slug),
        customer: id,
        target: slug,
        state: "review",
        author: application.applicant,
        role: "maker",
        text: "Asked to sell on Loomhaven",
        details: { kind: "maker", application },
        at: at(age),
      }),
    ),
    report(
      "piece",
      "ridge-vase",
      "ridge-vase",
      "",
      "copied",
      "I have seen the same vase in another shop, with the same photo.",
      9,
      0.3,
    ),
    report(
      "piece",
      "dusk-taper",
      "dusk-taper",
      "",
      "unsafe",
      "The candle leans in the holder that is shown.",
      1,
      1.1,
    ),
  ];
}

const BATCH = 25;

/** Written once, the first time a visit enters as staff; every time after that finds it there. */
export async function startStaffDemo(mcp: Mcp, id: string): Promise<boolean> {
  const first = await findOne(mcp, "orders", z.object({}).loose(), "number", `LH-${tagOf(id)}01`);
  if (first) return false;
  // The visit's own start, so a repeated write carries the same rows.
  const ops = staffOps(id, startedAt(id));
  const batches = Array.from({ length: Math.ceil(ops.length / BATCH) }, (_, i) =>
    ops.slice(i * BATCH, (i + 1) * BATCH),
  );
  // The first batch holds the order looked for above, so it goes last: a cut-off start begins again.
  for (const [i, batch] of [...batches.entries()].reverse())
    await mcp.call("transact", { ops: batch, idempotencyKey: `staff-${id}-${i}` }, anything);
  return true;
}
