/** Loomhaven: the demo marketplace's data. Pure, so a test can check it without a server. */

export const BRAND = "Loomhaven";
export const CURRENCY = "USD";
export const CHANNEL = "web";
export const LOCATION = "makers-hub";
export const PRICE_LIST = "web-usd";
export const PRODUCT_TYPE = "goods";
/** Flat shipping per order, in cents. */
export const SHIPPING_CENTS = 600;
/** The most of one variant a cart may hold. */
export const MAX_QTY = 20;
/** What Loomhaven keeps of a sale. */
export const FEE_PERCENT = 8;
/** The workshop "Try the demo as a maker" opens. */
export const DEMO_SHOP = "kiln-and-kin";

/** The fake card tokens the test processor understands. */
export const TEST_CARDS = ["fake:ok", "fake:decline", "fake:3ds"] as const;
export type TestCard = (typeof TEST_CARDS)[number];

export const CARRIERS = ["Post", "Courier", "Local delivery"] as const;
export const KINDS = ["Ceramics", "Textiles", "Lighting", "Stationery", "Jewelry"] as const;
export type Kind = (typeof KINDS)[number];

export interface VendorSeed {
  slug: string;
  name: string;
  tagline: string;
  about: string;
  city: string;
  craft: Kind;
}

export const VENDORS: readonly VendorSeed[] = [
  {
    slug: "kiln-and-kin",
    name: "Kiln & Kin",
    tagline: "Wheel-thrown stoneware for slow mornings",
    about:
      "A three-person pottery in a converted bakery. Every piece is thrown, trimmed and glazed by hand.",
    city: "Portland",
    craft: "Ceramics",
  },
  {
    slug: "threadwell",
    name: "Threadwell",
    tagline: "Linen and wool woven on antique looms",
    about:
      "Threadwell weaves small runs of throws, towels and tote bags from undyed regional fibre.",
    city: "Asheville",
    craft: "Textiles",
  },
  {
    slug: "ember-lane",
    name: "Ember Lane",
    tagline: "Candles and lamps with a warm glow",
    about: "Ember Lane pours soy candles and turns oak lamp bases in a workshop above a bookshop.",
    city: "Hudson",
    craft: "Lighting",
  },
  {
    slug: "inkleaf-press",
    name: "Inkleaf Press",
    tagline: "Letterpress paper goods, one sheet at a time",
    about: "A one-woman letterpress studio printing notebooks and cards on cotton paper.",
    city: "Madison",
    craft: "Stationery",
  },
  {
    slug: "saltmarsh-silver",
    name: "Saltmarsh Silver",
    tagline: "Recycled-silver jewellery shaped by the tide",
    about:
      "Saltmarsh casts rings and pendants from reclaimed silver, finished with sea-worn textures.",
    city: "Charleston",
    craft: "Jewelry",
  },
];

export interface ProductSeed {
  handle: string;
  vendor: string;
  kind: Kind;
  material: string;
  title: string;
  description: string;
  /** Option axes; one SKU per combination. */
  axes: readonly { name: string; values: readonly string[] }[];
  /** Price of the first variant in cents; each later value of the last axis adds `step`. */
  cents: number;
  step: number;
  stock: number;
}

export const PRODUCTS: readonly ProductSeed[] = [
  p(
    "harbour-mug",
    "kiln-and-kin",
    "Ceramics",
    "Stoneware",
    "Harbour mug",
    "A 350 ml mug with a thumb rest and a satin glaze.",
    [{ name: "glaze", values: ["oat", "slate", "moss"] }],
    2800,
    0,
  ),
  p(
    "tidepool-bowl",
    "kiln-and-kin",
    "Ceramics",
    "Stoneware",
    "Tidepool bowl",
    "A deep serving bowl, glazed inside like a rock pool.",
    [{ name: "size", values: ["small", "large"] }],
    4200,
    1800,
  ),
  p(
    "ridge-vase",
    "kiln-and-kin",
    "Ceramics",
    "Porcelain",
    "Ridge vase",
    "A ribbed bud vase that holds three stems.",
    [{ name: "glaze", values: ["bone", "ink"] }],
    3600,
    0,
  ),
  p(
    "hearth-throw",
    "threadwell",
    "Textiles",
    "Wool",
    "Hearth throw",
    "A heavy wool throw with a herringbone weave.",
    [{ name: "colour", values: ["oatmeal", "charcoal", "rust"] }],
    14800,
    0,
  ),
  p(
    "market-tote",
    "threadwell",
    "Textiles",
    "Linen",
    "Market tote",
    "A washed-linen tote with a reinforced base.",
    [{ name: "colour", values: ["natural", "indigo"] }],
    3900,
    0,
  ),
  p(
    "fieldday-towel",
    "threadwell",
    "Textiles",
    "Linen",
    "Field-day towel",
    "A quick-drying linen towel that softens with every wash.",
    [{ name: "size", values: ["hand", "bath"] }],
    2400,
    2200,
  ),
  p(
    "amber-candle",
    "ember-lane",
    "Lighting",
    "Soy wax",
    "Amber candle",
    "A hand-poured soy candle with notes of cedar and fig.",
    [{ name: "size", values: ["travel", "classic", "grand"] }],
    1800,
    1400,
  ),
  p(
    "oakstem-lamp",
    "ember-lane",
    "Lighting",
    "Oak",
    "Oak-stem lamp",
    "A turned oak table lamp with a linen shade.",
    [{ name: "finish", values: ["natural", "smoked"] }],
    11200,
    0,
  ),
  p(
    "dusk-taper",
    "ember-lane",
    "Lighting",
    "Beeswax",
    "Dusk tapers",
    "A pair of dipped beeswax tapers that burn for eight hours.",
    [{ name: "colour", values: ["honey", "ash"] }],
    2200,
    0,
  ),
  p(
    "fieldnotes-book",
    "inkleaf-press",
    "Stationery",
    "Cotton paper",
    "Field-notes notebook",
    "A stitched notebook with 96 pages of cotton paper.",
    [{ name: "cover", values: ["sage", "plum", "sand"] }],
    1900,
    0,
  ),
  p(
    "letterpress-cards",
    "inkleaf-press",
    "Stationery",
    "Cotton paper",
    "Letterpress card set",
    "Eight letterpress cards with matching envelopes.",
    [{ name: "design", values: ["botanical", "tides"] }],
    2600,
    0,
  ),
  p(
    "brass-pencil",
    "inkleaf-press",
    "Stationery",
    "Brass",
    "Brass pencil",
    "A solid-brass pencil that develops a patina.",
    [{ name: "length", values: ["short", "long"] }],
    3400,
    600,
  ),
  p(
    "tideline-ring",
    "saltmarsh-silver",
    "Jewelry",
    "Recycled silver",
    "Tideline ring",
    "A wide band with a hammered, sea-worn surface.",
    [{ name: "size", values: ["6", "7", "8", "9"] }],
    8400,
    0,
  ),
  p(
    "pebble-pendant",
    "saltmarsh-silver",
    "Jewelry",
    "Recycled silver",
    "Pebble pendant",
    "A smooth silver pebble on a 45 cm chain.",
    [{ name: "chain", values: ["45cm", "60cm"] }],
    6800,
    800,
  ),
  p(
    "sandbar-studs",
    "saltmarsh-silver",
    "Jewelry",
    "Recycled silver",
    "Sandbar studs",
    "Small textured studs with hypoallergenic posts.",
    [{ name: "finish", values: ["bright", "oxidised"] }],
    4800,
    0,
  ),
];

function p(
  handle: string,
  vendor: string,
  kind: Kind,
  material: string,
  title: string,
  description: string,
  axes: ProductSeed["axes"],
  cents: number,
  step: number,
): ProductSeed {
  return { handle, vendor, kind, material, title, description, axes, cents, step, stock: 25 };
}

export interface SkuSeed {
  code: string;
  options: Record<string, string>;
  cents: number;
}

/** One SKU per combination of option values, priced by position on the last axis. */
export function skusOf(product: ProductSeed): SkuSeed[] {
  let combos: Record<string, string>[] = [{}];
  for (const axis of product.axes) {
    combos = combos.flatMap((c) => axis.values.map((v) => ({ ...c, [axis.name]: v })));
  }
  const last = product.axes.at(-1);
  return combos.map((options) => ({
    code: [product.handle, ...Object.values(options)].join("-"),
    options,
    cents:
      product.cents + product.step * (last ? last.values.indexOf(options[last.name] ?? "") : 0),
  }));
}

/** How to look after a piece, by craft. */
export const CARE: Readonly<Record<Kind, string>> = {
  Ceramics: "Dishwasher and microwave safe. Avoid sudden changes of heat.",
  Textiles: "Wash cool on a gentle cycle and dry flat. Wool softens with use.",
  Lighting: "Trim wicks to 5 mm before lighting. Wipe wood with a dry cloth.",
  Stationery: "Keep flat and dry. Cotton paper takes fountain pen, pencil and ink.",
  Jewelry: "Store in the pouch. Polish with a soft cloth when the silver dulls.",
};

export interface CollectionSeed {
  slug: string;
  title: string;
  blurb: string;
  handles: readonly string[];
}

export const COLLECTIONS: readonly CollectionSeed[] = [
  {
    slug: "slow-mornings",
    title: "Slow mornings",
    blurb: "A mug with weight, a cloth that dries, a page to fill before the day starts.",
    handles: ["harbour-mug", "fieldday-towel", "tidepool-bowl", "fieldnotes-book"],
  },
  {
    slug: "after-dark",
    title: "After dark",
    blurb: "Low light and heavy wool for the hours when nobody needs you.",
    handles: ["amber-candle", "oakstem-lamp", "dusk-taper", "hearth-throw"],
  },
  {
    slug: "small-gifts",
    title: "Small gifts",
    blurb: "Pieces that fit in a coat pocket and outlast the wrapping.",
    handles: ["brass-pencil", "letterpress-cards", "sandbar-studs", "dusk-taper", "pebble-pendant"],
  },
];

export interface TemplateSeed {
  key: string;
  subject: string;
  text: string;
  title: string;
  body: string;
}

export const TEMPLATES: readonly TemplateSeed[] = [
  {
    key: "order-paid",
    subject: "Your Loomhaven order {{number}} is confirmed",
    text: "Thanks {{name}}. We received your payment of {{total}} for order {{number}}. The makers have been told.",
    title: "Order {{number}} confirmed",
    body: "Payment of {{total}} received. The makers are packing your order.",
  },
  {
    key: "order-shipped",
    subject: "Your Loomhaven order {{number}} is on its way",
    text: "Good news {{name}}: order {{number}} has shipped.",
    title: "Order {{number}} shipped",
    body: "A parcel left the workshop today.",
  },
  {
    key: "order-refunded",
    subject: "A refund for your Loomhaven order {{number}}",
    text: "Hello {{name}}. We refunded {{total}} for order {{number}}. It goes back to the card you paid with.",
    title: "Refund for order {{number}}",
    body: "{{total}} goes back to the card you paid with.",
  },
  {
    key: "order-cancelled",
    subject: "Your Loomhaven order {{number}} is cancelled",
    text: "Hello {{name}}. Order {{number}} was cancelled before it left the workshop, and we refunded {{total}}.",
    title: "Order {{number}} cancelled",
    body: "It had not left the workshop. {{total}} goes back to the card you paid with.",
  },
  {
    key: "cart-reminder",
    subject: "Your Loomhaven cart is waiting",
    text: "Hi {{name}}, you left something in your cart. The pieces are still there.",
    title: "Your cart is waiting",
    body: "Pick up where you left off.",
  },
];

export function formatMoney(cents: number, currency = CURRENCY): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}
