import { z } from "zod";
import type { Catalogue, Vendor } from "./catalogue.ts";
import type { Mcp } from "./mcp.ts";
import type { Review } from "./reviews.ts";
import type { Staff } from "./staff.ts";
import { createRecord, findRecords, moveRecord } from "./records.ts";
import type { Row } from "./store.ts";

/** What staff decided about shops, pieces and reviews, and how it changes what people see. */

export const RULING_KINDS = ["maker", "piece", "review"] as const;
export type RulingKind = (typeof RULING_KINDS)[number];
export const RULING_STATES = [
  "review",
  "open",
  "declined",
  "suspended",
  "hidden",
  "kept",
] as const;
export type RulingState = (typeof RULING_STATES)[number];

/** Decisions of real staff count for everybody; those of a demo visit only inside that visit. */
export const EVERYBODY = "loomhaven";
export const rulingScope = (staff: Staff): string => staff.visit ?? EVERYBODY;

/** A sample application carries the shop it is about; a real one has its row in `vendors`. */
const applicationSchema = z.object({
  name: z.string(),
  tagline: z.string(),
  about: z.string(),
  city: z.string(),
  craft: z.string(),
  applicant: z.string(),
  pieces: z.array(z.object({ title: z.string(), price: z.number() })),
});
export type Application = z.infer<typeof applicationSchema>;

const rulingSchema = z
  .object({
    number: z.string(),
    state: z.enum(RULING_STATES),
    text: z.string(),
    details: z.object({ kind: z.enum(RULING_KINDS), application: applicationSchema.optional() }),
    at: z.number(),
  })
  .transform((r) => ({
    ...r.details,
    target: r.number,
    state: r.state,
    reason: r.text,
    at: r.at,
  }));
export type Ruling = Row<z.infer<typeof rulingSchema>>;

export const rulingsOf = (mcp: Mcp, scope: string): Promise<Ruling[]> =>
  findRecords(mcp, "ruling", rulingSchema, { field: "customer", op: "eq", value: scope });

export const rulingOn = (
  rulings: readonly Ruling[],
  kind: RulingKind,
  target: string,
): Ruling | undefined => rulings.find((r) => r.kind === kind && r.target === target);

/** A shopper reviews a piece once, so both together name the review. */
export const reviewKey = (r: Pick<Review, "handle" | "customer">): string =>
  `${r.handle}:${r.customer}`;

export const rulingRef = (scope: string, kind: RulingKind, target: string): string =>
  `${scope}:${kind}:${target}`;

/** The write that rules on something. It fails when somebody else ruled in between. */
export function ruleOp(
  staff: Staff,
  kind: RulingKind,
  target: string,
  before: Ruling | undefined,
  { state, reason, at }: { state: RulingState; reason: string; at: number },
): Record<string, unknown> {
  const after = { state, text: reason, author: staff.name, role: staff.role, at };
  const scope = rulingScope(staff);
  return before
    ? moveRecord(before.id, before.state, after)
    : createRecord({
        record: "ruling",
        ref: rulingRef(scope, kind, target),
        customer: scope,
        target,
        details: { kind },
        ...after,
      });
}

export const vendorOf = (r: Ruling & { application: Application }): Vendor => ({
  id: r.id,
  slug: r.target,
  name: r.application.name,
  tagline: r.application.tagline,
  about: r.application.about,
  city: r.application.city,
  craft: r.application.craft,
  status: "sample",
});
export const isApplication = (r: Ruling): r is Ruling & { application: Application } =>
  r.kind === "maker" && !!r.application;

/** The shop as people see it once the rulings count. */
export function ruled<T extends { catalogue: Catalogue; reviews: Review[] }>(
  shop: T,
  rulings: readonly Ruling[],
): T {
  if (rulings.length === 0) return shop;
  const stateOf = (kind: RulingKind, target: string) => rulingOn(rulings, kind, target)?.state;
  const vendors = [
    ...shop.catalogue.vendors.filter((v) => stateOf("maker", v.slug) !== "suspended"),
    ...rulings
      .filter(isApplication)
      .filter((r) => r.state === "open")
      .map(vendorOf),
  ];
  const names = new Set(vendors.map((v) => v.name));
  return {
    ...shop,
    catalogue: {
      vendors,
      products: shop.catalogue.products.filter(
        (p) => names.has(p.vendor) && stateOf("piece", p.handle) !== "hidden",
      ),
    },
    reviews: shop.reviews.filter((r) => stateOf("review", reviewKey(r)) !== "hidden"),
  };
}
