import { z } from "zod";
import type { Mcp } from "./mcp.ts";
import { MAX_QTY } from "./model.ts";
import { create, find, findOne, remove, update, upsert } from "./store.ts";
import { ShopError } from "./errors.ts";
import { isDemo, isGuest } from "./visitor.ts";

/** What belongs to one shopper: cart, wishlist and addresses. Every record is keyed by the shopper's id. */

export const lineSchema = z.object({
  sku: z.string().min(1).max(100),
  qty: z.number().int().min(1).max(MAX_QTY),
});
export type Line = z.infer<typeof lineSchema>;
export const linesSchema = z.array(lineSchema).max(50);

const cartSchema = z.object({
  customer: z.string(),
  lines: linesSchema,
  saved_at: z.number().nullish(),
  reminded_at: z.number().nullish(),
});

export async function getCart(mcp: Mcp, shopper: string): Promise<Line[]> {
  return (await findOne(mcp, "carts", cartSchema, "customer", shopper))?.lines ?? [];
}

export async function saveCart(mcp: Mcp, shopper: string, lines: readonly Line[]): Promise<void> {
  await upsert(mcp, "carts", "customer", shopper, {
    lines,
    saved_at: Date.now(),
    reminded_at: null,
  });
}

/** Two carts as one: the same item adds up, up to the most one order may hold. */
export function mergeLines(a: readonly Line[], b: readonly Line[]): Line[] {
  const out = new Map(a.map((l) => [l.sku, l.qty]));
  for (const l of b) out.set(l.sku, Math.min(MAX_QTY, (out.get(l.sku) ?? 0) + l.qty));
  return [...out].map(([sku, qty]) => ({ sku, qty }));
}

export async function addToCart(mcp: Mcp, shopper: string, line: Line): Promise<Line[]> {
  const lines = mergeLines(await getCart(mcp, shopper), [line]);
  await saveCart(mcp, shopper, lines);
  return lines;
}

const wishlistSchema = z.object({ customer: z.string(), handles: z.array(z.string()) });

export async function getWishlist(mcp: Mcp, shopper: string): Promise<string[]> {
  return (await findOne(mcp, "wishlists", wishlistSchema, "customer", shopper))?.handles ?? [];
}

/** Sets the wish rather than toggling it, so a repeated request changes nothing. */
export async function setWish(
  mcp: Mcp,
  shopper: string,
  handle: string,
  on: boolean,
): Promise<string[]> {
  const rest = (await getWishlist(mcp, shopper)).filter((h) => h !== handle);
  const handles = on ? [handle, ...rest].slice(0, 200) : rest;
  await upsert(mcp, "wishlists", "customer", shopper, { handles });
  return handles;
}

export const shipToSchema = z.object({
  name: z.string().trim().min(1, "Add a name").max(100),
  address: z.string().trim().min(1, "Add a street address").max(200),
  city: z.string().trim().min(1, "Add a town or city").max(100),
  postcode: z.string().trim().min(1, "Add a postcode").max(20),
});
export type ShipTo = z.infer<typeof shipToSchema>;

const addressSchema = shipToSchema.extend({
  customer: z.string(),
  is_default: z.boolean().nullish(),
});
export interface Address extends ShipTo {
  id: string;
  isDefault: boolean;
}

export async function listAddresses(mcp: Mcp, shopper: string): Promise<Address[]> {
  const rows = await find(mcp, "addresses", addressSchema, [
    { field: "customer", op: "eq", value: shopper },
  ]);
  return rows
    .map((a) => ({
      id: a.id,
      name: a.name,
      address: a.address,
      city: a.city,
      postcode: a.postcode,
      isDefault: a.is_default === true,
    }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

const MAX_ADDRESSES = 10;

export async function addAddress(mcp: Mcp, shopper: string, input: ShipTo): Promise<Address[]> {
  const have = await listAddresses(mcp, shopper);
  const same = have.some(
    (a) =>
      a.address === input.address && a.postcode === input.postcode && a.name === input.name,
  );
  if (same) return have;
  if (have.length >= MAX_ADDRESSES)
    throw new ShopError("conflict", `You can keep ${MAX_ADDRESSES} addresses. Remove one first.`);
  await create(mcp, "addresses", {
    ...input,
    customer: shopper,
    is_default: have.length === 0,
  });
  return listAddresses(mcp, shopper);
}

async function ownAddress(mcp: Mcp, shopper: string, id: string): Promise<Address[]> {
  const have = await listAddresses(mcp, shopper);
  if (!have.some((a) => a.id === id))
    throw new ShopError("not_found", "That address is no longer in your account.");
  return have;
}

export async function removeAddress(mcp: Mcp, shopper: string, id: string): Promise<Address[]> {
  await ownAddress(mcp, shopper, id);
  await remove(mcp, "addresses", id);
  const left = await listAddresses(mcp, shopper);
  const first = left[0];
  if (first && !left.some((a) => a.isDefault)) {
    await update(mcp, "addresses", first.id, { is_default: true });
    first.isDefault = true;
  }
  return left;
}

export async function makeDefault(mcp: Mcp, shopper: string, id: string): Promise<Address[]> {
  for (const a of await ownAddress(mcp, shopper, id))
    if (a.isDefault !== (a.id === id))
      await update(mcp, "addresses", a.id, { is_default: a.id === id });
  return listAddresses(mcp, shopper);
}

/** Signing in keeps what the visitor had put aside: the cart and wishlist join the account's own. */
export async function adopt(mcp: Mcp, from: string, to: string): Promise<void> {
  if (from === to) return;
  const [cart, wishes, mine, myWishes] = await Promise.all([
    findOne(mcp, "carts", cartSchema, "customer", from),
    findOne(mcp, "wishlists", wishlistSchema, "customer", from),
    getCart(mcp, to),
    getWishlist(mcp, to),
  ]);
  if (cart) {
    if (cart.lines.length > 0) await saveCart(mcp, to, mergeLines(mine, cart.lines));
    await remove(mcp, "carts", cart.id);
  }
  if (wishes) {
    if (wishes.handles.length > 0)
      await upsert(mcp, "wishlists", "customer", to, {
        handles: [...new Set([...wishes.handles, ...myWishes])],
      });
    await remove(mcp, "wishlists", wishes.id);
  }
}

const HOUR = 3_600_000;
/** Each reminder takes two calls, and a free Worker may make 50 in one run. */
const MAX_REMINDERS = 20;

/** Hourly job: remind people with an account whose cart sat for an hour, once per change to the cart. */
export async function remindAbandonedCarts(mcp: Mcp, now: number): Promise<number> {
  const carts = await find(mcp, "carts", cartSchema, [
    { field: "saved_at", op: "lt", value: now - HOUR },
  ]);
  const waiting = carts.filter(
    (c) => c.lines.length > 0 && !c.reminded_at && !isDemo(c.customer) && !isGuest(c.customer),
  );
  let sent = 0;
  for (const c of waiting.slice(0, MAX_REMINDERS)) {
    await mcp.call(
      "notify_send",
      {
        template: "cart-reminder",
        to: { userId: c.customer },
        variables: { name: "there" },
        channels: ["in_app"],
        idempotencyKey: `cart-reminder-${c.id}-${c.saved_at ?? 0}`,
      },
      z.unknown(),
    );
    await update(mcp, "carts", c.id, { reminded_at: now });
    sent++;
  }
  return sent;
}
