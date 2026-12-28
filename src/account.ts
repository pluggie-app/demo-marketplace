import { z } from "zod";
import { eraseOwned } from "./data.ts";
import { ShopError } from "./errors.ts";
import type { Identity } from "./identity.ts";
import { shopOf } from "./makers.ts";
import { McpError, type Mcp } from "./mcp.ts";
import { staffOf } from "./staff.ts";
import { find } from "./store.ts";
import type { Visitor } from "./visitor.ts";

const PRIVATE = ["carts", "wishlists", "addresses"] as const;
const KEPT = ["orders", "parcels", "refunds", "disputes", "reviews"] as const;

/** Removes a person's sign-in and what is private to them; their orders stay for the makers. */
export async function closeAccount(mcp: Mcp, identity: Identity, me: Visitor): Promise<void> {
  if (me.kind !== "user") throw new ShopError("forbidden", "The demo has no account to delete.");
  if (await shopOf(mcp, me))
    throw new ShopError("conflict", "You run a shop. Write to us to close it first.");
  await identity.remove(me.id);
  await eraseOwned(mcp, me.id, PRIVATE);
}

export const accountInput = z.object({ id: z.string().min(1).max(100), email: z.email() });
const person = z.object({ id: z.string(), email: z.string().nullish(), createdAt: z.string() });

/** What one account holds, read only; `email` guards against a mistyped id. */
export async function lookAtAccount(mcp: Mcp, input: z.infer<typeof accountInput>) {
  let found: z.infer<typeof person>;
  try {
    found = await mcp.call("auth_users_get", { id: input.id }, person);
  } catch (err) {
    if (err instanceof McpError && /not.?found/i.test(err.detail)) return { exists: false };
    throw err;
  }
  const visitor = { id: input.id, kind: "user" as const, name: "", email: "", exp: 0 };
  const count = async (collection: string): Promise<[string, number]> => [
    collection,
    (await find(mcp, collection, z.object({}), [{ field: "customer", op: "eq", value: input.id }]))
      .length,
  ];
  const [shop, staff, ...counts] = await Promise.all([
    shopOf(mcp, visitor),
    staffOf(mcp, visitor),
    ...[...PRIVATE, ...KEPT].map(count),
  ]);
  return {
    exists: true,
    emailMatches: found.email?.toLowerCase() === input.email.toLowerCase(),
    createdAt: found.createdAt,
    shop: shop?.slug ?? null,
    staff: staff?.role ?? null,
    rows: Object.fromEntries(counts),
  };
}
