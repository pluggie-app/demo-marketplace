import { z } from "zod";
import type { Product } from "./browse.ts";
import {
  listProducts,
  listVendors,
  productVariants,
  stockOf,
  type Variant,
  type Vendor,
} from "./catalogue.ts";
import { ShopError } from "./errors.ts";
import { isConflict, McpError, type Mcp } from "./mcp.ts";
import {
  CARRIERS,
  CHANNEL,
  CURRENCY,
  DEMO_SHOP,
  FEE_PERCENT,
  KINDS,
  LOCATION,
  PRICE_LIST,
  PRODUCT_TYPE,
  PRODUCTS,
  skusOf,
} from "./model.ts";
import { announce, parcelSchema, toParcel, type Parcel } from "./orders.ts";
import { visitRefunds } from "./refunds.ts";
import { anything, create, find, findOne, update } from "./store.ts";
import { inVisit } from "./staff.ts";
import { RECORDS } from "./records.ts";
import { EVERYBODY, rulingOn, rulingsOf } from "./rulings.ts";
import { isDemo, isMakerDemo, type Visitor } from "./visitor.ts";

/** A maker's workspace. Every read and write starts from the shop the server says is theirs. */

const membershipSchema = z.object({ user: z.string(), vendor: z.string() });

/** The shop this visitor runs, or null when they run none. */
export async function shopOf(mcp: Mcp, visitor: Visitor): Promise<Vendor | null> {
  if (visitor.kind !== "user" && !isMakerDemo(visitor)) return null;
  const [slug, vendors] = await Promise.all([
    isMakerDemo(visitor)
      ? DEMO_SHOP
      : findOne(mcp, "makers", membershipSchema, "user", visitor.id).then((m) => m?.vendor),
    listVendors(mcp),
  ]);
  return vendors.find((v) => v.slug === slug) ?? null;
}

export async function requireShop(mcp: Mcp, visitor: Visitor): Promise<Vendor> {
  const shop = await shopOf(mcp, visitor);
  if (!shop) throw new ShopError("forbidden", "This page is for makers. Open a shop to use it.");
  return shop;
}

function refuseInDemo(visitor: Visitor): void {
  if (isMakerDemo(visitor))
    throw new ShopError(
      "forbidden",
      "The sample workshop keeps its own words and pieces. Open your own shop to change them.",
    );
}

const line = (max: number, message: string) => z.string().trim().min(1, message).max(max);

export const openShopInput = z.object({
  name: line(60, "Name your shop"),
  tagline: line(120, "Say what you make in one line"),
  about: line(1200, "Tell people about your work"),
  city: line(80, "Add your town or city"),
  craft: z.enum(KINDS, "Choose a craft"),
});
export type OpenShopInput = z.infer<typeof openShopInput>;

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Opens a shop for a signed-in person. It stays out of the public shop until Loomhaven has looked at it. */
export async function openShop(mcp: Mcp, visitor: Visitor, input: OpenShopInput): Promise<Vendor> {
  if (visitor.kind !== "user")
    throw new ShopError("sign_in", "Create an account first, then open your shop.");
  const [mine, vendors] = await Promise.all([shopOf(mcp, visitor), listVendors(mcp)]);
  if (mine) throw new ShopError("conflict", `You already run ${mine.name}.`);
  const slug = slugify(input.name);
  if (slug.length < 2) throw new ShopError("invalid", "Use letters or numbers in the name.");
  if (vendors.some((v) => v.slug === slug || v.name.toLowerCase() === input.name.toLowerCase()))
    throw new ShopError("conflict", "Another shop already uses that name.");
  const id = await create(mcp, "vendors", { ...input, slug, status: "review" });
  await create(mcp, "makers", { user: visitor.id, vendor: slug });
  return { ...input, id, slug, status: "review" };
}

export const shopDetailsInput = openShopInput.pick({ tagline: true, about: true, city: true });

export async function saveShopDetails(
  mcp: Mcp,
  visitor: Visitor,
  input: z.infer<typeof shopDetailsInput>,
): Promise<Vendor> {
  const shop = await requireShop(mcp, visitor);
  refuseInDemo(visitor);
  await update(mcp, "vendors", shop.id, input);
  // A declined shop that changed its details asks for a second look.
  const ruling = rulingOn(await rulingsOf(mcp, EVERYBODY), "maker", shop.slug);
  if (ruling?.state === "declined") await update(mcp, RECORDS, ruling.id, { state: "review" });
  return { ...shop, ...input };
}

export interface ShopProduct extends Product {
  available: number;
}

export async function shopProducts(mcp: Mcp, shop: Vendor): Promise<ShopProduct[]> {
  const own = (await listProducts(mcp)).filter((p) => p.vendor === shop.name);
  const stock = await stockOf(
    mcp,
    own.flatMap((p) => p.skus.map((s) => s.code)),
  );
  return own.map((p) => ({
    ...p,
    available: p.skus.reduce((sum, s) => sum + (stock.get(s.code) ?? 0), 0),
  }));
}

async function ownProduct(mcp: Mcp, shop: Vendor, handle: string): Promise<Product> {
  const found = (await listProducts(mcp)).find((p) => p.handle === handle);
  if (!found || found.vendor !== shop.name)
    throw new ShopError("not_found", "That piece is not in your shop.");
  return found;
}

export async function shopProduct(
  mcp: Mcp,
  visitor: Visitor,
  handle: string,
): Promise<{ shop: Vendor; product: Product; variants: Variant[] }> {
  const shop = await requireShop(mcp, visitor);
  const product = await ownProduct(mcp, shop, handle);
  return { shop, product, variants: await productVariants(mcp, product) };
}

const MAX_PHOTO_BASE64 = 2_000_000;
export const photoSchema = z.object({
  type: z.enum(["image/webp", "image/jpeg", "image/png"], "Use a JPEG, PNG or WebP photo"),
  data: z.base64("That photo could not be read").max(MAX_PHOTO_BASE64, "That photo is too large"),
});
const cents = z.number("Add a price").int().min(100, "The lowest price is $1").max(1_000_000);
const count = z.number("Add how many you have").int().min(0).max(9999);

export const newProductInput = z.object({
  title: line(100, "Name the piece"),
  description: line(2000, "Describe the piece"),
  kind: z.enum(KINDS, "Choose a craft"),
  material: line(60, "Say what it is made of"),
  price: cents,
  stock: count,
  option: z
    .object({
      name: line(30, "Name the choice"),
      values: z.array(line(30, "Name every choice")).min(2, "Add at least two choices").max(8),
    })
    .nullable()
    .default(null),
  photo: photoSchema,
});
export type NewProductInput = z.infer<typeof newProductInput>;

/** The first bytes of the file must agree with the type it claims. */
function checkPhoto(photo: z.infer<typeof photoSchema>): void {
  const head = atob(photo.data.slice(0, 16));
  const real =
    head.startsWith("\u0089PNG") ||
    head.startsWith("\u00ff\u00d8\u00ff") ||
    (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP");
  if (!real) throw new ShopError("invalid", "That file is not a photo.");
}

export async function addProduct(
  mcp: Mcp,
  visitor: Visitor,
  input: NewProductInput,
  suffix = crypto.randomUUID().slice(0, 4),
): Promise<string> {
  const shop = await requireShop(mcp, visitor);
  refuseInDemo(visitor);
  checkPhoto(input.photo);
  const handle = `${slugify(input.title) || "piece"}-${suffix}`;
  const optionName = input.option ? slugify(input.option.name) : "edition";
  const values = [...new Set((input.option?.values ?? ["standard"]).map(slugify))].filter(Boolean);
  if (!optionName || values.length !== (input.option?.values.length ?? 1))
    throw new ShopError("invalid", "Give every choice its own name, in letters or numbers.");
  const asset = await mcp.call(
    "media_upload",
    {
      filename: `${handle}.${input.photo.type.slice(6)}`,
      contentType: input.photo.type,
      visibility: "public",
      tags: ["loomhaven", shop.slug],
      alt: input.title,
      dataBase64: input.photo.data,
    },
    z.object({ id: z.string(), url: z.url() }).loose(),
  );
  const skus = values.map((v) => ({ code: `${handle}-${v}`, options: { [optionName]: v } }));
  await mcp.call(
    "catalog_products_create",
    {
      handle,
      type: PRODUCT_TYPE,
      title: { en: input.title },
      description: { en: input.description },
      attributes: {
        vendor: shop.name,
        kind: input.kind,
        material: input.material,
        image: asset.url,
        price_from: input.price,
      },
      options: [{ name: optionName, values }],
      media: [{ assetId: asset.id, alt: input.title }],
      skus: skus.map((s) => ({ ...s, attributes: {}, media: [] })),
    },
    anything,
  );
  await setPrices(
    mcp,
    skus.map((s) => ({ sku: s.code, price: input.price })),
  );
  await Promise.all(
    skus.map((s) =>
      mcp.call(
        "catalog_stock_adjust",
        {
          sku: s.code,
          location: LOCATION,
          delta: input.stock,
          reason: "received",
          key: `new-${s.code}`,
        },
        anything,
      ),
    ),
  );
  await mcp.call("catalog_products_publish", { ref: handle, channels: [CHANNEL] }, anything);
  return handle;
}

async function setPrices(mcp: Mcp, rows: readonly { sku: string; price: number }[]) {
  await mcp.call(
    "catalog_prices_set",
    {
      key: PRICE_LIST,
      entries: rows.map((r) => ({ sku: r.sku, amount: r.price, compareAt: null, tiers: [] })),
    },
    anything,
  );
}

export const editProductInput = newProductInput.pick({
  title: true,
  description: true,
  material: true,
});

export async function saveProduct(
  mcp: Mcp,
  visitor: Visitor,
  handle: string,
  input: z.infer<typeof editProductInput>,
): Promise<void> {
  const shop = await requireShop(mcp, visitor);
  refuseInDemo(visitor);
  await ownProduct(mcp, shop, handle);
  await mcp.call(
    "catalog_products_update",
    {
      ref: handle,
      title: { en: input.title },
      description: { en: input.description },
      attributes: { material: input.material },
    },
    anything,
  );
}

export async function retireProduct(mcp: Mcp, visitor: Visitor, handle: string): Promise<void> {
  const shop = await requireShop(mcp, visitor);
  refuseInDemo(visitor);
  await ownProduct(mcp, shop, handle);
  await mcp.call("catalog_products_archive", { ref: handle }, anything);
}

export const stockInput = z.object({
  rows: z
    .array(z.object({ sku: z.string().min(1).max(200), price: cents, stock: count }))
    .min(1)
    .max(50),
});

/** The sample workshop is shared, so a demo visitor may only move its numbers within sensible limits. */
function checkDemoLimits(rows: z.infer<typeof stockInput>["rows"]): void {
  const seeded = new Map(PRODUCTS.flatMap(skusOf).map((s) => [s.code, s.cents]));
  for (const r of rows) {
    const usual = seeded.get(r.sku);
    if (usual === undefined) throw new ShopError("not_found", "That piece is not in your shop.");
    if (r.price < usual * 0.8 || r.price > usual * 1.2)
      throw new ShopError("invalid", "In the demo, keep a price within 20% of the usual one.");
    if (r.stock < 1 || r.stock > 99)
      throw new ShopError("invalid", "In the demo, keep between 1 and 99 in stock.");
  }
}

/** Sets the price and the counted stock of a piece's variants, and the "from" price the shop shows. */
export async function saveStock(
  mcp: Mcp,
  visitor: Visitor,
  handle: string,
  input: z.infer<typeof stockInput>,
): Promise<Variant[]> {
  const shop = await requireShop(mcp, visitor);
  const product = await ownProduct(mcp, shop, handle);
  const codes = new Set(product.skus.map((s) => s.code));
  if (input.rows.some((r) => !codes.has(r.sku)))
    throw new ShopError("not_found", "That variant is not part of this piece.");
  if (isMakerDemo(visitor)) checkDemoLimits(input.rows);
  const before = await productVariants(mcp, product);
  await setPrices(mcp, input.rows);
  try {
    for (const r of input.rows) {
      const now = before.find((v) => v.code === r.sku);
      if (now && now.available !== r.stock)
        await mcp.call(
          "catalog_stock_adjust",
          {
            sku: r.sku,
            location: LOCATION,
            delta: r.stock - now.available,
            reason: "correction",
            key: crypto.randomUUID(),
          },
          anything,
        );
    }
  } catch (err) {
    if (err instanceof McpError && err.detail.includes("E_INSUFFICIENT_STOCK"))
      throw new ShopError("conflict", "Somebody is buying one right now. Try again in a moment.");
    throw err;
  }
  const after = new Map(before.map((v) => [v.code, v.price]));
  for (const r of input.rows) after.set(r.sku, r.price);
  const from = Math.min(...after.values());
  if (from !== product.priceFrom)
    await mcp.call(
      "catalog_products_update",
      { ref: handle, attributes: { price_from: from } },
      anything,
    );
  return productVariants(mcp, product);
}

/** The shop's parcels. The sample workshop shows a demo visitor only what they ordered themselves. */
export async function shopParcels(mcp: Mcp, visitor: Visitor, shop: Vendor): Promise<Parcel[]> {
  const demo = isMakerDemo(visitor);
  const rows = await find(mcp, "parcels", parcelSchema, [
    { field: "vendor", op: "eq", value: shop.slug },
    demo
      ? { field: "customer", op: "startsWith", value: visitor.id }
      : { not: { field: "customer", op: "startsWith", value: "demo_" } },
  ]);
  return rows
    .map(toParcel)
    .filter((p) => (demo ? inVisit(visitor.id, p.customer) : !isDemo(p.customer)))
    .sort((a, b) => b.placedAt - a.placedAt);
}

/** Pieces sent back to a sample workshop. The shared shelves stay as they are, so they are counted apart. */
export async function returnedPieces(
  mcp: Mcp,
  visitor: Visitor,
  parcels: readonly Parcel[],
): Promise<Record<string, number>> {
  if (!isMakerDemo(visitor)) return {};
  const refunds = (await visitRefunds(mcp, visitor.id)).filter(
    (r) => r.returns && r.status === "done",
  );
  const back: Record<string, number> = {};
  for (const p of parcels)
    if (refunds.some((r) => r.number === p.number && (r.cancels || r.split[p.id])))
      for (const l of p.lines) back[l.handle] = (back[l.handle] ?? 0) + l.qty;
  return back;
}

export const shipInput = z.object({
  carrier: z.enum(CARRIERS, "Choose how it travels"),
  tracking: z.string().trim().max(60).default(""),
});

async function ownParcel(mcp: Mcp, visitor: Visitor, id: string): Promise<Parcel> {
  const shop = await requireShop(mcp, visitor);
  const parcel = (await shopParcels(mcp, visitor, shop)).find((p) => p.id === id);
  if (!parcel) throw new ShopError("not_found", "That parcel is not one of yours.");
  return parcel;
}

export async function shipParcel(
  mcp: Mcp,
  visitor: Visitor,
  id: string,
  input: z.infer<typeof shipInput>,
  now = Date.now(),
): Promise<Parcel> {
  const parcel = await ownParcel(mcp, visitor, id);
  if (parcel.status === "cancelled")
    throw new ShopError("conflict", "This order was cancelled. Do not send it.");
  try {
    await mcp.call(
      "update_entry_if",
      {
        collection: "parcels",
        id,
        if: [
          { field: "status", op: "eq", value: "packing" },
          { not: { field: "cancelled_at", op: "exists", value: true } },
        ],
        data: { status: "shipped", ...input, shipped_at: now },
      },
      anything,
    );
  } catch (err) {
    if (parcel.status !== "packing" || isConflict(err))
      throw new ShopError("conflict", "This parcel was already sent or cancelled.");
    throw err;
  }
  await announce(
    mcp,
    {
      number: parcel.number,
      customer: parcel.customer,
      total: parcel.subtotal,
      currency: CURRENCY,
    },
    parcel.shipTo.name,
    "order-shipped",
    "marketplace.order.shipped",
    id,
  );
  return { ...parcel, status: "shipped", ...input, shippedAt: now };
}

export interface Earnings {
  sales: number;
  /** Given back to buyers; the shop pays no fee on it. */
  refunded: number;
  fee: number;
  earned: number;
  parcels: number;
  toPack: number;
  pieces: { title: string; qty: number; total: number }[];
}

export function earnings(all: readonly Parcel[]): Earnings {
  const sales = all.reduce((sum, p) => sum + p.subtotal, 0);
  const refunded = all.reduce((sum, p) => sum + p.refunded, 0);
  const fee = Math.round(((sales - refunded) * FEE_PERCENT) / 100);
  const parcels = all.filter((p) => p.status !== "cancelled");
  const pieces = new Map<string, { title: string; qty: number; total: number }>();
  for (const l of parcels.flatMap((p) => p.lines)) {
    const have = pieces.get(l.title) ?? { title: l.title, qty: 0, total: 0 };
    pieces.set(l.title, { ...have, qty: have.qty + l.qty, total: have.total + l.total });
  }
  return {
    sales,
    refunded,
    fee,
    earned: sales - refunded - fee,
    parcels: parcels.length,
    toPack: parcels.filter((p) => p.status === "packing").length,
    pieces: [...pieces.values()].sort((a, b) => b.total - a.total),
  };
}
