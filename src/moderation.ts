import { z } from "zod";
import { logOp, type Action } from "./audit.ts";
import {
  listProducts,
  listVendors,
  productOf,
  type Catalogue,
  type Vendor,
} from "./catalogue.ts";
import type { Product } from "./browse.ts";
import { PACKING_TIME, scopedOrders } from "./desk.ts";
import type { DisputeRow } from "./dispute-list.ts";
import { disputeQueue } from "./disputes.ts";
import { ShopError } from "./errors.ts";
import { earnings, type Earnings } from "./makers.ts";
import { isConflict, type Mcp } from "./mcp.ts";
import {
  REPORT_REASON_KEYS,
  type MakerRow,
  type MakerState,
  type ReportRow,
} from "./moderation-list.ts";
import type { Order, Parcel } from "./orders.ts";
import type { Review } from "./reviews.ts";
import {
  isApplication,
  reviewKey,
  ruleOp,
  rulingOn,
  rulingScope,
  rulingsOf,
  vendorOf,
  type Ruling,
} from "./rulings.ts";
import { createRecord, findRecords, moveRecord, type StaffRecord } from "./records.ts";
import { allow, can, inScope, scopeFilter, type Staff } from "./staff.ts";
import { anything, type Row } from "./store.ts";
import type { Visitor } from "./visitor.ts";

/** Staff decide who may sell and what stays up. */

const reason = z
  .string()
  .trim()
  .min(3, "Say why, in a few words")
  .max(300, "Keep the reason under 300 characters");

const CHANGED = "Somebody else just decided this. Look again before you go on.";
async function write(mcp: Mcp, ops: readonly Record<string, unknown>[]): Promise<void> {
  try {
    await mcp.call("transact", { ops }, anything);
  } catch (err) {
    if (isConflict(err)) throw new ShopError("conflict", CHANGED);
    throw err;
  }
}

const reportDetails = z.object({
  kind: z.enum(["piece", "review"]),
  handle: z.string(),
  title: z.string(),
  words: z.string(),
  maker: z.string(),
  reason: z.enum(REPORT_REASON_KEYS),
  text: z.string(),
  decidedBy: z.string().optional(),
  decidedAt: z.number().optional(),
  decision: z.string().optional(),
});
export type ReportDetails = z.infer<typeof reportDetails>;

const reportSchema = z.object({
  customer: z.string(),
  number: z.string(),
  author: z.string(),
  at: z.number(),
  state: z.enum(["open", "hidden", "kept"]),
  details: reportDetails,
});
type ReportData = Row<z.infer<typeof reportSchema>>;

const toReport = (r: ReportData): ReportRow => ({
  ...r.details,
  id: r.id,
  target: r.number,
  by: r.author,
  at: r.at,
  status: r.state,
  decidedBy: r.details.decidedBy ?? "",
  decidedAt: r.details.decidedAt ?? null,
  decision: r.details.decision ?? "",
});

const scopedReports = async (mcp: Mcp, staff: Staff): Promise<ReportData[]> =>
  (await findRecords(mcp, "report", reportSchema, scopeFilter(staff))).filter((r) =>
    inScope(staff, r.customer),
  );

export const newReport = (
  whose: { id: string; name: string },
  target: string,
  details: ReportDetails,
  at: number,
): StaffRecord => ({
  record: "report",
  ref: `${whose.id}:${details.kind}:${target}`,
  customer: whose.id,
  target,
  state: "open",
  author: whose.name,
  role: "shopper",
  text: details.text,
  details,
  at,
});

const stateOf = (vendor: Vendor, r: Ruling | undefined): MakerState => {
  if (r?.state === "suspended" || r?.state === "declined") return r.state;
  if (r?.application && r.state === "review") return "review";
  return vendor.status === "review" ? "review" : "open";
};

interface Desk {
  vendors: Vendor[];
  rulings: Ruling[];
  orders: Order[];
  disputes: DisputeRow[];
  reports: ReportData[];
}

/** A demo role works on the sample shops only; an account's shop is never in its list. */
async function load(
  mcp: Mcp,
  staff: Staff,
  orders: Promise<Order[]> = scopedOrders(mcp, staff),
): Promise<Desk> {
  const [all, rulings, disputes, reports] = await Promise.all([
    listVendors(mcp),
    rulingsOf(mcp, rulingScope(staff)),
    disputeQueue(mcp, staff, orders),
    scopedReports(mcp, staff),
  ]);
  const vendors =
    staff.visit === null
      ? all
      : [
          ...all.filter((v) => v.status === "sample"),
          ...rulings.filter(isApplication).map(vendorOf),
        ];
  return { vendors, rulings, orders: await orders, disputes, reports };
}

const parcelsOf = (orders: readonly Order[], slug: string): Parcel[] =>
  orders
    .filter((o) => o.status !== "placed")
    .flatMap((o) => o.parcels)
    .filter((p) => p.vendor === slug);

function toRow(d: Desk, v: Vendor, now: number): MakerRow {
  const ruling = rulingOn(d.rulings, "maker", v.slug);
  const parcels = parcelsOf(d.orders, v.slug);
  const sums = earnings(parcels);
  const disputes = d.disputes.filter((x) => x.maker === v.name);
  const state = stateOf(v, ruling);
  return {
    slug: v.slug,
    name: v.name,
    craft: v.craft,
    city: v.city,
    state,
    reason: state === "suspended" || state === "declined" ? (ruling?.reason ?? "") : "",
    since: ruling?.at ?? null,
    parcels: sums.parcels,
    sales: sums.sales,
    refunded: sums.refunded,
    late: parcels.filter((p) => p.status === "packing" && now - p.placedAt > PACKING_TIME).length,
    disputes: disputes.length,
    openDisputes: disputes.filter((x) => x.status !== "closed").length,
    reports: d.reports.filter((r) => r.details.maker === v.name && r.state === "open").length,
  };
}

export async function makerDesk(mcp: Mcp, staff: Staff, now = Date.now()): Promise<MakerRow[]> {
  allow(staff, "makers.read");
  const desk = await load(mcp, staff);
  return desk.vendors.map((v) => toRow(desk, v, now)).sort((a, b) => b.sales - a.sales);
}

/** What the overview counts, from one load. */
export async function makersAndReports(
  mcp: Mcp,
  staff: Staff,
  orders: Promise<Order[]>,
  now: number,
): Promise<{ makers: MakerRow[]; disputes: DisputeRow[]; openReports: number }> {
  allow(staff, "makers.read");
  allow(staff, "disputes.read");
  const desk = await load(mcp, staff, orders);
  return {
    makers: desk.vendors.map((v) => toRow(desk, v, now)),
    disputes: desk.disputes,
    openReports: desk.reports.filter((r) => r.state === "open").length,
  };
}

export interface MakerFile {
  maker: MakerRow;
  tagline: string;
  about: string;
  applicant: string;
  earnings: Earnings;
  pieces: { title: string; price: number; handle: string; image: string; hidden: string }[];
  orders: { number: string; buyer: string; placedAt: number; parcel: Parcel }[];
  disputes: DisputeRow[];
  reports: ReportRow[];
  may: { decide: boolean };
}

export async function makerFile(
  mcp: Mcp,
  staff: Staff,
  slug: string,
  now = Date.now(),
): Promise<MakerFile> {
  allow(staff, "makers.read");
  const [desk, products] = await Promise.all([load(mcp, staff), listProducts(mcp)]);
  const vendor = desk.vendors.find((v) => v.slug === slug);
  if (!vendor) throw new ShopError("not_found", "There is no such maker.");
  const ruling = rulingOn(desk.rulings, "maker", slug);
  return {
    maker: toRow(desk, vendor, now),
    tagline: vendor.tagline,
    about: vendor.about,
    applicant: ruling?.application?.applicant ?? "",
    earnings: earnings(parcelsOf(desk.orders, slug)),
    pieces: ruling?.application
      ? ruling.application.pieces.map((p) => ({ ...p, handle: "", image: "", hidden: "" }))
      : products
          .filter((p) => p.vendor === vendor.name)
          .map((p) => ({
            title: p.title,
            price: p.priceFrom,
            handle: p.handle,
            image: p.image,
            hidden: hiddenWhy(desk.rulings, p),
          })),
    orders: desk.orders
      .filter((o) => o.status !== "placed")
      .flatMap((o) =>
        o.parcels
          .filter((p) => p.vendor === slug)
          .map((parcel) => ({
            number: o.number,
            buyer: o.shipTo?.name ?? "",
            placedAt: o.placedAt,
            parcel,
          })),
      ),
    disputes: desk.disputes.filter((d) => d.maker === vendor.name),
    reports: desk.reports.filter((r) => r.details.maker === vendor.name).map(toReport),
    may: { decide: can(staff.role, "makers.decide") },
  };
}

const hiddenWhy = (rulings: readonly Ruling[], p: Pick<Product, "handle">): string => {
  const r = rulingOn(rulings, "piece", p.handle);
  return r?.state === "hidden" ? r.reason || "Hidden by staff" : "";
};

const MOVES = {
  approve: { from: ["review", "declined"], to: "open", action: "maker.approve" },
  decline: { from: ["review"], to: "declined", action: "maker.decline" },
  suspend: { from: ["open"], to: "suspended", action: "maker.suspend" },
  restore: { from: ["suspended"], to: "open", action: "maker.restore" },
} as const satisfies Record<string, { from: MakerState[]; to: MakerState; action: Action }>;

export const makerInput = z.object({
  move: z.enum(["approve", "decline", "suspend", "restore"]),
  reason,
});

/** Approves, declines, suspends or restores a shop. */
export async function decideMaker(
  mcp: Mcp,
  staff: Staff,
  slug: string,
  input: z.infer<typeof makerInput>,
  now = Date.now(),
): Promise<void> {
  allow(staff, "makers.decide");
  const scope = rulingScope(staff);
  const [all, rulings] = await Promise.all([listVendors(mcp), rulingsOf(mcp, scope)]);
  const ruling = rulingOn(rulings, "maker", slug);
  const vendor =
    ruling && isApplication(ruling)
      ? vendorOf(ruling)
      : all.find((v) => v.slug === slug && (staff.visit === null || v.status === "sample"));
  if (!vendor) throw new ShopError("not_found", "There is no such maker.");
  const { from, to, action } = MOVES[input.move];
  const state = stateOf(vendor, ruling);
  if (!(from as readonly MakerState[]).includes(state)) throw new ShopError("conflict", CHANGED);
  await write(mcp, [
    ruleOp(staff, "maker", slug, ruling, { state: to, reason: input.reason, at: now }),
    ...(vendor.status === "review" && to === "open"
      ? [
          {
            op: "update_if",
            collection: "vendors",
            id: vendor.id,
            if: [{ field: "status", op: "eq", value: "review" }],
            data: { status: "open" },
          },
        ]
      : []),
    logOp(
      staff,
      {
        action,
        subject: slug,
        customer: scope,
        before: { state },
        after: { state: to },
        reason: input.reason,
      },
      now,
    ),
  ]);
}

export async function reportDesk(mcp: Mcp, staff: Staff): Promise<ReportRow[]> {
  allow(staff, "reports.decide");
  return (await scopedReports(mcp, staff)).map(toReport).sort((a, b) => b.at - a.at);
}

export const reportDecisionInput = z.object({ hide: z.boolean(), reason });

/** Hides or keeps what was reported; every report about the same thing gets the same answer. */
export async function decideReport(
  mcp: Mcp,
  staff: Staff,
  id: string,
  input: z.infer<typeof reportDecisionInput>,
  now = Date.now(),
): Promise<void> {
  allow(staff, "reports.decide");
  const scope = rulingScope(staff);
  const [reports, rulings] = await Promise.all([
    scopedReports(mcp, staff),
    rulingsOf(mcp, scope),
  ]);
  const report = reports.find((r) => r.id === id);
  if (!report) throw new ShopError("not_found", "There is no such report.");
  const status = input.hide ? "hidden" : "kept";
  const {
    number: target,
    details: { kind, title },
  } = report;
  if (report.state === status) throw new ShopError("conflict", CHANGED);
  const same = reports
    .filter((r) => r.details.kind === kind && r.number === target && r.state !== status)
    .slice(0, 20);
  await write(mcp, [
    ruleOp(staff, kind, target, rulingOn(rulings, kind, target), {
      state: status,
      reason: input.reason,
      at: now,
    }),
    ...same.map((r) =>
      moveRecord(r.id, r.state, {
        state: status,
        details: {
          ...r.details,
          decidedBy: staff.name,
          decidedAt: now,
          decision: input.reason,
        } satisfies ReportDetails,
      }),
    ),
    logOp(
      staff,
      {
        action: input.hide ? "report.hide" : "report.keep",
        subject: kind === "piece" ? title : `Review of ${title}`,
        customer: scope,
        before: { state: report.state },
        after: { state: status },
        reason: input.reason,
      },
      now,
    ),
  ]);
}

export const reportInput = z.object({
  kind: z.enum(["piece", "review"]),
  target: z.string().min(1).max(200),
  reason: z.enum(REPORT_REASON_KEYS, "Choose what is wrong"),
  text: z.string().trim().max(500, "Keep it under 500 characters"),
});

/** Anybody signed in may report a piece or a review, once each. */
export async function report(
  mcp: Mcp,
  visitor: Visitor,
  shop: { catalogue: Catalogue; reviews: readonly Review[] },
  input: z.infer<typeof reportInput>,
  now = Date.now(),
): Promise<void> {
  const review =
    input.kind === "review" ? shop.reviews.find((r) => r.id === input.target) : undefined;
  if (input.kind === "review" && !review)
    throw new ShopError("not_found", "That review is no longer there.");
  const piece = productOf(shop.catalogue, review?.handle ?? input.target);
  const target = review ? reviewKey(review) : piece.handle;
  const details: ReportDetails = {
    kind: input.kind,
    handle: piece.handle,
    title: piece.title,
    words: review ? `${review.title}. ${review.body}` : piece.description,
    maker: piece.vendor,
    reason: input.reason,
    text: input.text,
  };
  try {
    await mcp.call(
      "transact",
      { ops: [createRecord(newReport(visitor, target, details, now))] },
      anything,
    );
  } catch (err) {
    throw isConflict(err)
      ? new ShopError("conflict", "You have already reported this. Staff will look at it.")
      : err;
  }
}

/** What the maker reads about staff's decisions on their own shop and pieces. */
export interface Standing {
  state: MakerState;
  reason: string;
  /** Why a piece is hidden, by handle. */
  hidden: Record<string, string>;
}
export async function standingOf(
  mcp: Mcp,
  scopes: readonly string[],
  shop: Vendor,
  pieces: readonly Pick<Product, "handle">[],
): Promise<Standing> {
  const rulings = (await Promise.all(scopes.map((s) => rulingsOf(mcp, s)))).flat();
  const own = rulings.filter((r) => r.kind === "maker" && r.target === shop.slug);
  const state = own.map((r) => stateOf(shop, r)).find((s) => s !== "open") ?? stateOf(shop, undefined);
  return {
    state,
    reason: own.find((r) => r.state === state)?.reason ?? "",
    hidden: Object.fromEntries(
      pieces.map((p) => [p.handle, hiddenWhy(rulings, p)] as const).filter(([, why]) => why),
    ),
  };
}
