import { z } from "zod";
import { pictureOf } from "./art.ts";
import type { Product } from "./browse.ts";
import { ShopError } from "./errors.ts";
import type { Mcp } from "./mcp.ts";
import { CHANNEL, CURRENCY } from "./model.ts";
import type { Line } from "./shopper.ts";
import { find } from "./store.ts";

const productSchema = z.object({
  handle: z.string(),
  title: z.object({ en: z.string() }).loose(),
  description: z.object({ en: z.string() }).partial().loose(),
  attributes: z
    .object({
      vendor: z.string(),
      kind: z.string(),
      material: z.string(),
      image: z.string(),
      price_from: z.number(),
    })
    .loose(),
  options: z.array(z.object({ name: z.string(), values: z.array(z.string()) })),
  skus: z.array(z.object({ code: z.string(), options: z.record(z.string(), z.string()) }).loose()),
});

function toProduct(raw: z.infer<typeof productSchema>): Product {
  return {
    handle: raw.handle,
    title: raw.title.en,
    description: raw.description.en ?? "",
    vendor: raw.attributes.vendor,
    kind: raw.attributes.kind,
    material: raw.attributes.material,
    image: raw.attributes.image,
    priceFrom: raw.attributes.price_from,
    options: raw.options,
    skus: raw.skus.map((s) => ({ code: s.code, options: s.options })),
  };
}

const productsSchema = z.object({
  items: z.array(productSchema.loose()),
  nextCursor: z.string().nullable(),
});

export async function listProducts(mcp: Mcp): Promise<Product[]> {
  const out: Product[] = [];
  let cursor: string | undefined;
  do {
    const page = await mcp.call(
      "catalog_products_list",
      { status: "active", channel: CHANNEL, limit: 100, ...(cursor ? { cursor } : {}) },
      productsSchema,
    );
    for (const p of page.items) out.push(toProduct(productSchema.parse(p)));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return out;
}

export const VENDOR_STATUSES = ["sample", "review", "open"] as const;
const vendorSchema = z.object({
  name: z.string(),
  slug: z.string(),
  tagline: z.string().nullish(),
  about: z.string().nullish(),
  city: z.string().nullish(),
  craft: z.string().nullish(),
  status: z.enum(VENDOR_STATUSES).nullish(),
});

/** A maker's shop. The catalogue names it by `name`; every address and record uses `slug`. */
export interface Vendor {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  about: string;
  city: string;
  craft: string;
  status: (typeof VENDOR_STATUSES)[number];
}

export async function listVendors(mcp: Mcp): Promise<Vendor[]> {
  return (await find(mcp, "vendors", vendorSchema)).map((v) => ({
    id: v.id,
    name: v.name,
    slug: v.slug,
    tagline: v.tagline ?? "",
    about: v.about ?? "",
    city: v.city ?? "",
    craft: v.craft ?? "",
    status: v.status ?? "sample",
  }));
}

/** The products and shops everybody may see: a shop in review stays hidden. */
export interface Catalogue {
  products: Product[];
  vendors: Vendor[];
}

export async function loadCatalogue(mcp: Mcp): Promise<Catalogue> {
  const [products, all] = await Promise.all([listProducts(mcp), listVendors(mcp)]);
  const vendors = all.filter((v) => v.status !== "review");
  const names = new Set(vendors.map((v) => v.name));
  return { products: products.filter((p) => names.has(p.vendor)), vendors };
}

export interface SkuInfo {
  title: string;
  options: Record<string, string>;
  handle: string;
  image: string;
  /** The maker's slug. */
  vendor: string;
  vendorName: string;
}

/** What a stock code stands for; a code missing here is not on sale. */
export function skuIndex({ products, vendors }: Catalogue): Map<string, SkuInfo> {
  const slugs = new Map(vendors.map((v) => [v.name, v.slug]));
  const out = new Map<string, SkuInfo>();
  for (const p of products) {
    const vendor = slugs.get(p.vendor);
    if (!vendor) continue;
    for (const s of p.skus)
      out.set(s.code, {
        title: p.title,
        options: s.options,
        handle: p.handle,
        image: pictureOf(p, s.options),
        vendor,
        vendorName: p.vendor,
      });
  }
  return out;
}

const resolveSchema = z.object({
  items: z.array(z.object({ sku: z.string(), amount: z.number() }).loose()),
});

export async function unitPrices(mcp: Mcp, skus: readonly string[]): Promise<Map<string, number>> {
  if (skus.length === 0) return new Map();
  const out = await mcp.call(
    "catalog_prices_resolve",
    { skus, channel: CHANNEL, currency: CURRENCY },
    resolveSchema,
  );
  return new Map(out.items.map((i) => [i.sku, i.amount]));
}

const availabilitySchema = z.object({
  items: z.array(z.object({ sku: z.string(), available: z.number().nullable() }).loose()),
});

export async function stockOf(mcp: Mcp, skus: readonly string[]): Promise<Map<string, number>> {
  if (skus.length === 0) return new Map();
  const out = await mcp.call(
    "catalog_stock_availability",
    { skus, channel: CHANNEL },
    availabilitySchema,
  );
  return new Map(out.items.map((i) => [i.sku, Math.max(0, i.available ?? 0)]));
}

export interface PricedLine extends Line, SkuInfo {
  unit: number;
  total: number;
}

export interface Quote {
  lines: (PricedLine & { available: number })[];
  /** Codes left out because their product is no longer on sale. */
  gone: string[];
  subtotal: number;
}

/** Prices the lines from the price list now; a cart never stores a price. */
export async function quote(mcp: Mcp, catalogue: Catalogue, lines: readonly Line[]): Promise<Quote> {
  const index = skuIndex(catalogue);
  const known = lines.filter((l) => index.has(l.sku));
  const skus = known.map((l) => l.sku);
  const [prices, stock] = await Promise.all([unitPrices(mcp, skus), stockOf(mcp, skus)]);
  const priced: Quote["lines"] = [];
  const gone = lines.filter((l) => !index.has(l.sku)).map((l) => l.sku);
  for (const l of known) {
    const info = index.get(l.sku);
    const unit = prices.get(l.sku);
    if (!info || unit === undefined) {
      gone.push(l.sku);
      continue;
    }
    priced.push({ ...l, ...info, unit, total: unit * l.qty, available: stock.get(l.sku) ?? 0 });
  }
  return { lines: priced, gone, subtotal: priced.reduce((sum, l) => sum + l.total, 0) };
}

export interface Variant {
  code: string;
  options: Record<string, string>;
  price: number;
  available: number;
}

export async function productVariants(mcp: Mcp, product: Product): Promise<Variant[]> {
  const skus = product.skus.map((s) => s.code);
  const [prices, stock] = await Promise.all([unitPrices(mcp, skus), stockOf(mcp, skus)]);
  return product.skus.map((s) => {
    const price = prices.get(s.code);
    if (price === undefined) throw new Error(`no price for ${s.code}`);
    return { ...s, price, available: stock.get(s.code) ?? 0 };
  });
}

export function productOf(catalogue: Catalogue, handle: string): Product {
  const found = catalogue.products.find((p) => p.handle === handle);
  if (!found) throw new ShopError("not_found", "That piece is no longer on sale.");
  return found;
}
