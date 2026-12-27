import { z } from "zod";
import { ShopError } from "./errors.ts";
import { isConflict, type Mcp } from "./mcp.ts";
import { listOrders } from "./orders.ts";
import { create, find, type Where } from "./store.ts";
import { inVisit } from "./staff.ts";
import { isDemo } from "./visitor.ts";

export const reviewInput = z.object({
  handle: z.string().min(1).max(200),
  rating: z.number().int("Choose a rating").min(1, "Choose a rating").max(5),
  title: z.string().trim().min(1, "Give it a title").max(100),
  body: z.string().trim().max(2000).default(""),
});
export type ReviewInput = z.infer<typeof reviewInput>;

const reviewSchema = z.object({
  handle: z.string(),
  customer: z.string(),
  name: z.string(),
  rating: z.number(),
  title: z.string(),
  body: z.string().nullish(),
  order_number: z.string().nullish(),
});

export interface Review {
  id: string;
  handle: string;
  customer: string;
  name: string;
  rating: number;
  title: string;
  body: string;
}

export async function listReviews(mcp: Mcp, handle?: string): Promise<Review[]> {
  const where: Where[] = handle ? [{ field: "handle", op: "eq", value: handle }] : [];
  const rows = await find(mcp, "reviews", reviewSchema, where);
  return rows.map((r) => ({
    id: r.id,
    handle: r.handle,
    customer: r.customer,
    name: r.name,
    rating: r.rating,
    title: r.title,
    body: r.body ?? "",
  }));
}

/** example.test is reserved for testing, so no real shopper has such an address. */
const isTest = (customer: string): boolean => customer.endsWith("@example.test");

/** What a demo visitor or a test run writes only its author can read. */
export function visibleTo(reviews: readonly Review[], viewer: string | undefined): Review[] {
  return reviews.filter(
    (r) =>
      r.customer === viewer ||
      (viewer !== undefined && isDemo(viewer) && inVisit(viewer, r.customer)) ||
      !(isDemo(r.customer) || isTest(r.customer)),
  );
}

/** Only somebody whose order holds the piece may review it, once. */
export async function addReview(
  mcp: Mcp,
  shopper: string,
  name: string,
  input: ReviewInput,
): Promise<Review> {
  const [orders, reviews] = await Promise.all([
    listOrders(mcp, shopper),
    listReviews(mcp, input.handle),
  ]);
  const bought = orders.find(
    (o) =>
      o.status !== "placed" &&
      o.status !== "cancelled" &&
      o.lines.some((l) => l.handle === input.handle),
  );
  if (!bought) throw new ShopError("forbidden", "Only people who bought this piece can review it.");
  const twice = new ShopError("conflict", "You have already reviewed this piece.");
  if (reviews.some((r) => r.customer === shopper)) throw twice;
  try {
    const id = await create(
      mcp,
      "reviews",
      { ...input, customer: shopper, name, order_number: bought.number },
      `review-${input.handle}-${shopper}`,
    );
    return { ...input, id, customer: shopper, name };
  } catch (err) {
    throw isConflict(err) ? twice : err;
  }
}

export interface Rating {
  average: number;
  count: number;
}

export function ratingSummary(reviews: readonly Review[]): Map<string, Rating> {
  const sums = new Map<string, { total: number; count: number }>();
  for (const r of reviews) {
    const s = sums.get(r.handle) ?? { total: 0, count: 0 };
    sums.set(r.handle, { total: s.total + r.rating, count: s.count + 1 });
  }
  return new Map(
    [...sums].map(([h, s]) => [
      h,
      { average: Math.round((s.total / s.count) * 10) / 10, count: s.count },
    ]),
  );
}
