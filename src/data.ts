import { z } from "zod";
import { artOf } from "./art.ts";
import { listVendors, stockOf, unitPrices } from "./catalogue.ts";
import { ADDED_FIELDS, defineCollection, NEW_COLLECTIONS } from "./collections.ts";
import { startDemo } from "./demo.ts";
import { isConflict, McpError, type Mcp } from "./mcp.ts";
import {
  BRAND,
  CHANNEL,
  LOCATION,
  PRICE_LIST,
  PRODUCT_TYPE,
  PRODUCTS,
  skusOf,
  TEMPLATES,
  VENDORS,
  type ProductSeed,
} from "./model.ts";
import { dateOf } from "./orders.ts";
import { PAGES } from "./pages.ts";
import { anything, find, findOne, update } from "./store.ts";
import { makeRoom } from "./room.ts";
import { isOldVisit, newDemoId } from "./visitor.ts";

/** The shop's own data, written in small steps that are safe to repeat. */

const loose = z.object({}).loose();

const listTables = (mcp: Mcp) =>
  mcp.call("list_collections", {}, z.array(z.object({ name: z.string(), fieldCount: z.number() })));

async function collections(mcp: Mcp): Promise<string> {
  const done: string[] = [];
  const have = await listTables(mcp);
  // Sending a table's fields again drops those added since, so only a missing one is made.
  for (const c of NEW_COLLECTIONS) {
    if (have.some((t) => t.name === c.name)) continue;
    await defineCollection(mcp, c);
    done.push(c.name);
  }
  // One field per call: a field that is there already refuses the whole call.
  for (const { addFields, ...c } of ADDED_FIELDS)
    for (const field of addFields) {
      const name = `${c.name}.${field.name}`;
      try {
        await defineCollection(mcp, { ...c, addFields: [field] });
        done.push(`${name} (added)`);
      } catch (err) {
        if (!isConflict(err)) throw err;
        done.push(name);
      }
    }
  return done.join(", ");
}

async function vendors(mcp: Mcp): Promise<string> {
  const have = new Map((await listVendors(mcp)).map((v) => [v.slug, v.id]));
  for (const v of VENDORS) {
    const data = { ...v, status: "sample" };
    const id = have.get(v.slug);
    if (id) await update(mcp, "vendors", id, data);
    else await mcp.call("create_entry", { collection: "vendors", data }, anything);
  }
  return `${VENDORS.length} sample workshops`;
}

async function pages(mcp: Mcp): Promise<string> {
  const have = new Map(
    (await find(mcp, "pages", z.object({ slug: z.string() }).loose())).map((p) => [p.slug, p.id]),
  );
  for (const p of PAGES) {
    const data = {
      title: p.title,
      body: p.body,
      layout: "article",
      seo: { title: `${p.title} · ${BRAND}`, description: p.description },
    };
    const id = have.get(p.slug);
    if (id) await update(mcp, "pages", id, data);
    else
      await mcp.call(
        "create_entry",
        {
          collection: "pages",
          data: { ...data, slug: p.slug, status: "published" },
          allowExplicitWorkflowState: true,
        },
        anything,
      );
  }
  return `${PAGES.length} pages`;
}

function vendorName(p: ProductSeed): string {
  const vendor = VENDORS.find((v) => v.slug === p.vendor);
  if (!vendor) throw new Error(`product ${p.handle} names unknown vendor ${p.vendor}`);
  return vendor.name;
}

function attributesOf(p: ProductSeed) {
  const skus = skusOf(p);
  const first = skus[0];
  if (!first) throw new Error(`product ${p.handle} has no variant`);
  return {
    vendor: vendorName(p),
    kind: p.kind,
    material: p.material,
    image: artOf(p.handle, first.options),
    price_from: Math.min(...skus.map((s) => s.cents)),
  };
}

const text = (p: ProductSeed) => ({ title: { en: p.title }, description: { en: p.description } });

/** A free Worker may make 50 calls per request, which is enough for two new pieces. */
const NEW_PIECES = 2;

async function products(mcp: Mcp): Promise<string> {
  const made: string[] = [];
  for (const p of PRODUCTS) {
    const attributes = attributesOf(p);
    try {
      await mcp.call(
        "catalog_products_update",
        { ref: p.handle, ...text(p), attributes },
        anything,
      );
    } catch (err) {
      if (!(err instanceof McpError) || !/E_NOT_FOUND|not found/i.test(err.detail)) throw err;
      if (made.length === NEW_PIECES) return `${made.join(", ")} made; run this step again`;
      await createProduct(mcp, p, attributes);
      made.push(p.handle);
    }
  }
  return `${PRODUCTS.length} pieces, ${made.length} of them new`;
}

async function createProduct(mcp: Mcp, p: ProductSeed, attributes: object): Promise<void> {
  const skus = skusOf(p);
  await mcp.call(
    "catalog_products_create",
    {
      handle: p.handle,
      type: PRODUCT_TYPE,
      ...text(p),
      attributes,
      options: p.axes.map((a) => ({ name: a.name, values: [...a.values] })),
      media: [],
      skus: skus.map((s) => ({ code: s.code, options: s.options, attributes: {}, media: [] })),
    },
    anything,
  );
  await setPrices(
    mcp,
    skus.map((s) => ({ sku: s.code, amount: s.cents })),
  );
  for (const s of skus)
    await mcp.call(
      "catalog_stock_adjust",
      {
        sku: s.code,
        location: LOCATION,
        delta: p.stock,
        reason: "received",
        key: `seed-${s.code}`,
      },
      anything,
    );
  await mcp.call("catalog_products_publish", { ref: p.handle, channels: [CHANNEL] }, anything);
}

async function setPrices(mcp: Mcp, rows: readonly { sku: string; amount: number }[]) {
  await mcp.call(
    "catalog_prices_set",
    { key: PRICE_LIST, entries: rows.map((r) => ({ ...r, compareAt: null, tiers: [] })) },
    anything,
  );
}

const formList = z.array(z.object({ id: z.string(), slug: z.string() }).loose());
const CONTACT = {
  steps: [
    {
      id: "main",
      fields: [
        { type: "text", id: "name", label: "Your name", required: true },
        { type: "email", id: "email", label: "Email", required: true },
        { type: "textarea", id: "message", label: "Message", required: true, maxLength: 2000 },
      ],
    },
  ],
};

async function contactForm(mcp: Mcp): Promise<string> {
  if ((await mcp.call("list_forms", {}, formList)).some((f) => f.slug === "contact"))
    return "already there";
  const saved = await mcp.call(
    "save_form",
    { name: "Write to us", slug: "contact", definition: CONTACT },
    z.object({ id: z.string() }).loose(),
  );
  await mcp.call("set_form_status", { id: saved.id, status: "live" }, anything);
  return "live";
}

async function templates(mcp: Mcp): Promise<string> {
  for (const t of TEMPLATES)
    try {
      await mcp.call(
        "notify_templates_create",
        {
          key: t.key,
          category: "orders",
          transactional: true,
          variables: Object.fromEntries(
            ["number", "name", "total"].map((v) => [v, { type: "string", required: false }]),
          ),
          content: {
            email: { subject: t.subject, text: t.text },
            in_app: { title: t.title, body: t.body },
          },
        },
        anything,
      );
    } catch (err) {
      if (!isConflict(err)) throw err;
    }
  return `${TEMPLATES.length} messages`;
}

/** Hourly jobs at Pluggie that call the Worker, with the key in a header so it stays out of addresses. */
export async function jobs(mcp: Mcp, origin: string, key: string): Promise<string> {
  const list = [
    ["tidy-demo", "Erases old demo visits and refills the sample workshops.", "20 * * * *"],
    ["abandoned-carts", "Reminds shoppers about a cart left for an hour.", "0 * * * *"],
  ] as const;
  for (const [name, description, cron] of list) {
    const job = {
      name,
      triggers: [{ kind: "cron", cron, timezone: "UTC", input: {} }],
      action: {
        kind: "webhook",
        url: `${origin}/jobs/${name}`,
        method: "POST",
        headers: { "x-job-key": key },
      },
    };
    try {
      await mcp.call("jobs_create", { ...job, description }, anything);
    } catch (err) {
      if (!isConflict(err)) throw err;
      await mcp.call("jobs_update", job, anything);
    }
  }
  return list.map(([name]) => name).join(", ");
}

export const DEMO_COLLECTIONS = [
  "parcels",
  "orders",
  "carts",
  "wishlists",
  "addresses",
  "reviews",
  "refunds",
  "order_notes",
  "staff_log",
  "disputes",
  "dispute_messages",
] as const;
const BATCH = 25;
/** A run stays under the 50 calls one request may make. */
const TIDY_BATCHES = 10;

/** Erases what a visitor kept, one batch for each collection. */
export async function eraseOwned(
  mcp: Mcp,
  customer: string,
  from: readonly string[],
): Promise<number> {
  let count = 0;
  for (const collection of from)
    count += await erase(
      mcp,
      collection,
      await find(mcp, collection, loose, [{ field: "customer", op: "eq", value: customer }], BATCH),
    );
  return count;
}

async function erase(mcp: Mcp, collection: string, rows: readonly { id: string }[]) {
  if (rows.length > 0)
    await mcp.call(
      "transact",
      { ops: rows.map((r) => ({ op: "delete", collection, id: r.id })) },
      anything,
    );
  return rows.length;
}

const ownedRow = z.object({ customer: z.string() });

/** Erases old demo visits and guest carts, then puts the sample workshops' prices and stock back. */
export async function tidy(mcp: Mcp, now = Date.now()): Promise<string> {
  const visits = [
    ...DEMO_COLLECTIONS.map((collection) => [collection, "demo_"] as const),
    ["carts", "guest_"] as const,
    ["wishlists", "guest_"] as const,
  ];
  const old: { op: "delete"; collection: string; id: string }[] = [];
  for (const [collection, prefix] of visits) {
    const rows = await find(
      mcp,
      collection,
      ownedRow,
      [{ field: "customer", op: "startsWith", value: prefix }],
      100,
      // The id starts with the time of the visit, so the oldest come first.
      { field: "customer", dir: "asc" },
    );
    for (const r of rows)
      if (isOldVisit(r.customer, now)) old.push({ op: "delete", collection, id: r.id });
  }
  const erased = Math.min(old.length, TIDY_BATCHES * BATCH);
  for (let from = 0; from < erased; from += BATCH)
    await mcp.call("transact", { ops: old.slice(from, from + BATCH) }, anything);
  const seeds = PRODUCTS.flatMap((p) => skusOf(p).map((s) => ({ ...s, stock: p.stock })));
  const codes = seeds.map((s) => s.code);
  const [prices, stock] = await Promise.all([unitPrices(mcp, codes), stockOf(mcp, codes)]);
  const wrong = seeds.filter((s) => prices.get(s.code) !== s.cents);
  if (wrong.length > 0) {
    await setPrices(
      mcp,
      wrong.map((s) => ({ sku: s.code, amount: s.cents })),
    );
    const changed = PRODUCTS.filter((p) =>
      skusOf(p).some((s) => wrong.some((w) => w.code === s.code)),
    );
    for (const p of changed)
      await mcp.call(
        "catalog_products_update",
        { ref: p.handle, attributes: { price_from: attributesOf(p).price_from } },
        anything,
      );
  }
  const off = seeds
    .map((s) => ({ code: s.code, delta: s.stock - (stock.get(s.code) ?? 0) }))
    .filter((s) => s.delta !== 0)
    .slice(0, 10);
  for (const s of off)
    await mcp.call(
      "catalog_stock_adjust",
      {
        sku: s.code,
        location: LOCATION,
        delta: s.delta,
        reason: "correction",
        key: `tidy-${s.code}-${now}`,
      },
      anything,
    );
  return `${erased} old rows erased, ${wrong.length} prices and ${off.length} stock counts put back`;
}

/** Reviews the first version of this demo wrote under made-up names. */
async function invented(mcp: Mcp): Promise<string> {
  const authors = ["dana", "imran", "marta", "leo", "priya"].map((n) => `${n}@example.test`);
  const rows = await find(mcp, "reviews", z.object({ customer: z.string() }), [
    { field: "customer", op: "in", value: authors },
  ]);
  return `${await erase(mcp, "reviews", rows.slice(0, BATCH))} erased`;
}

/** Starts one demo visit, so a refusal shows its real reason here; `tidy` erases the rows a day later. */
async function tryDemo(mcp: Mcp): Promise<string> {
  await startDemo(mcp, newDemoId());
  return "a demo visit starts";
}

const signInSettings = z.object({
  methods: z.object({ password: z.boolean() }),
  allowSignUp: z.boolean(),
  requireEmailVerification: z.boolean(),
  minimumAge: z.number().nullish(),
});

/** Reads whether a stranger can open an account here without a mail; changes nothing. */
async function accounts(mcp: Mcp): Promise<string> {
  const s = await mcp.call("auth_settings_get", {}, signInSettings);
  const blocked = [
    !s.methods.password && "passwords are off",
    !s.allowSignUp && "sign-up is closed",
    s.requireEmailVerification && "sign-up waits for a mail",
    s.minimumAge != null && "sign-up asks for a birth date",
  ].filter((b) => b !== false);
  return blocked.length > 0 ? `blocked: ${blocked.join(", ")}` : "sign-up works without a mail";
}

/** Gives rows written before the date fields existed their date. */
async function dates(mcp: Mcp): Promise<string> {
  const from = { orders: "placed", parcels: "placed", refunds: "done" } as const;
  const ops: Record<string, unknown>[] = [];
  for (const [collection, name] of Object.entries(from)) {
    const missing = [{ not: { field: `${name}_on`, op: "exists", value: true } }] as const;
    for (const row of await find(mcp, collection, loose, missing)) {
      const at = z.number().nullish().parse(row[`${name}_at`]);
      if (at)
        ops.push({
          op: "update",
          collection,
          id: row.id,
          data: { [`${name}_on`]: dateOf(at) },
        });
    }
  }
  for (let i = 0; i < ops.length; i += 25)
    await mcp.call("transact", { ops: ops.slice(i, i + 25) }, anything);
  return `${ops.length} dates written`;
}

const origins = z.object({
  allowedOrigins: z.array(z.string()),
  turnedOff: z.array(z.string()),
});

/** Lets a sign-in that leaves for another site, such as Google, come back to the shop. */
export async function allowReturn(mcp: Mcp, origin: string): Promise<z.infer<typeof origins>> {
  const have = await mcp.call("auth_settings_get", {}, origins);
  if (have.allowedOrigins.includes(origin)) return have;
  const allowedOrigins = [...have.allowedOrigins, origin];
  return mcp.call("auth_settings_set", { allowedOrigins }, origins);
}

export const STEPS = {
  accounts,
  collections,
  dates,
  vendors,
  pages,
  products,
  contactForm,
  templates,
  invented,
  tidy: (mcp: Mcp) => tidy(mcp),
  demo: tryDemo,
  tables: listTables,
  room: makeRoom,
} as const;
export type Step = keyof typeof STEPS;
export const isStep = (name: string): name is Step => Object.hasOwn(STEPS, name);

export async function readPage(
  mcp: Mcp,
  slug: string,
): Promise<{ title: string; body: string; description: string } | null> {
  const page = await findOne(
    mcp,
    "pages",
    z.object({
      title: z.string(),
      body: z.string().nullish(),
      status: z.string().nullish(),
      seo: z.object({ description: z.string().nullish() }).nullish(),
    }),
    "slug",
    slug,
  );
  if (!page || page.status !== "published") return null;
  return { title: page.title, body: page.body ?? "", description: page.seo?.description ?? "" };
}
