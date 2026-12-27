import { z } from "zod";
import { logOp } from "./audit.ts";
import {
  DISPUTE_STATUSES,
  OUTCOME_KEYS,
  PROBLEM_KEYS,
  type DisputeRow,
  type DisputeStatus,
  type Outcome,
} from "./dispute-list.ts";
import { ShopError } from "./errors.ts";
import { isConflict, type Mcp } from "./mcp.ts";
import { getOrder, type Order, type OrderLine, type Parcel } from "./orders.ts";
import {
  giveBack,
  loadOrder,
  freeUpTo,
  reason,
  refundable,
  refundsOf,
  repeated,
  splitFor,
  type Refund,
} from "./refunds.ts";
import { allow, can, inScope, scopeFilter, type Staff } from "./staff.ts";
import { anything, find, findOne, type Filter, type Row } from "./store.ts";

/**
 * A dispute is about one maker's parcel in one order. The buyer, the maker and the staff write in the
 * same thread, and staff end it: with money back, with the pieces returned, or with neither.
 */

const HOUR = 3_600_000;
/** How long staff have to answer, and how long a buyer or maker has. */
const STAFF_TIME = 24 * HOUR;
const PARTY_TIME = 48 * HOUR;

const disputeSchema = z.object({
  ref: z.string(),
  number: z.string(),
  customer: z.string(),
  vendor: z.string(),
  problem: z.enum(PROBLEM_KEYS),
  status: z.enum(DISPUTE_STATUSES),
  owner: z.string().nullish(),
  due_at: z.number(),
  opened_by: z.string(),
  opened_at: z.number(),
  outcome: z.enum(OUTCOME_KEYS).or(z.literal("")).nullish(),
  /** The key of the refund that ends it, from the moment it is asked for. */
  refund: z.string().nullish(),
  closed_at: z.number().nullish(),
});
type DisputeData = Row<z.infer<typeof disputeSchema>>;

export type Side = "buyer" | "maker" | "staff";
const messageSchema = z.object({
  ref: z.string(),
  side: z.enum(["buyer", "maker", "staff"]),
  name: z.string(),
  text: z.string(),
  at: z.number(),
});
export type Message = Omit<z.infer<typeof messageSchema>, "ref">;

/** What the buyer and the maker see of a dispute. */
export interface Dispute {
  ref: string;
  number: string;
  vendor: string;
  problem: DisputeData["problem"];
  status: DisputeStatus;
  dueAt: number;
  openedAt: number;
  outcome: Outcome | null;
  closedAt: number | null;
  messages: Message[];
}

const toDispute = (d: DisputeData, messages: Message[]): Dispute => ({
  ref: d.ref,
  number: d.number,
  vendor: d.vendor,
  problem: d.problem,
  status: d.status,
  dueAt: d.due_at,
  openedAt: d.opened_at,
  // Before it is closed the outcome is only a proposal, for staff to see.
  outcome: d.status === "closed" ? d.outcome || null : null,
  closedAt: d.closed_at ?? null,
  messages,
});

async function withMessages(mcp: Mcp, rows: readonly DisputeData[]): Promise<Dispute[]> {
  if (rows.length === 0) return [];
  const all = await find(mcp, "dispute_messages", messageSchema, [
    { field: "ref", op: "in", value: rows.map((r) => r.ref) },
  ]);
  return rows
    .map((r) =>
      toDispute(
        r,
        all
          .filter((m) => m.ref === r.ref)
          .sort((a, b) => a.at - b.at)
          .map(({ side, name, text, at }) => ({ side, name, text, at })),
      ),
    )
    .sort((a, b) => b.openedAt - a.openedAt);
}

const rowsWhere = (mcp: Mcp, where: Filter[]): Promise<DisputeData[]> =>
  find(mcp, "disputes", disputeSchema, where);

/** The disputes about one order of this shopper. */
export async function orderDisputes(mcp: Mcp, shopper: string, number: string): Promise<Dispute[]> {
  const rows = await rowsWhere(mcp, [{ field: "number", op: "eq", value: number }]);
  return withMessages(
    mcp,
    rows.filter((r) => r.customer === shopper),
  );
}

/** The disputes about these parcels of one shop. */
export async function shopDisputes(
  mcp: Mcp,
  shop: string,
  parcels: readonly Parcel[],
): Promise<Dispute[]> {
  const mine = new Set(parcels.map((p) => p.number));
  if (mine.size === 0) return [];
  const visit: Filter[] = parcels[0]?.customer.startsWith("demo_")
    ? [{ field: "customer", op: "startsWith", value: parcels[0].customer.split(".")[0] ?? "" }]
    : [];
  const rows = await rowsWhere(mcp, [{ field: "vendor", op: "eq", value: shop }, ...visit]);
  return withMessages(
    mcp,
    rows.filter((r) => mine.has(r.number)),
  );
}

const words = z
  .string()
  .trim()
  .min(3, "Write a few words")
  .max(2000, "Keep a message under 2000 characters");
export const openInput = z.object({
  parcel: z.string().min(1).max(100),
  problem: z.enum(PROBLEM_KEYS, "Choose what is wrong"),
  text: words,
});
export const replyInput = z.object({ text: words });

const CHANGED = "Somebody else just changed this dispute. Look again before you go on.";
async function write(mcp: Mcp, ops: readonly Record<string, unknown>[], refusal = CHANGED) {
  try {
    await mcp.call("transact", { ops }, anything);
  } catch (err) {
    if (isConflict(err)) throw new ShopError("conflict", refusal);
    throw err;
  }
}

const messageOp = (d: { ref: string; customer: string }, m: Message) => ({
  op: "create",
  collection: "dispute_messages",
  data: { ref: d.ref, customer: d.customer, ...m },
});
const changeOp = (d: DisputeData, data: Record<string, unknown>) => ({
  op: "update_if",
  collection: "disputes",
  id: d.id,
  if: [{ not: { field: "status", op: "eq", value: "closed" } }],
  data,
});

/** The next free reference of a parcel; it is unique, so a parcel has one open dispute at most. */
async function openingOps(
  mcp: Mcp,
  order: Order,
  input: z.infer<typeof openInput>,
  by: { side: "buyer" | "staff"; name: string },
  now: number,
): Promise<{ ref: string; ops: Record<string, unknown>[] }> {
  const at = order.parcels.findIndex((p) => p.id === input.parcel);
  const parcel = order.parcels[at];
  if (!parcel) throw new ShopError("not_found", "That parcel is not in this order.");
  const before = (
    await rowsWhere(mcp, [{ field: "number", op: "eq", value: order.number }])
  ).filter((d) => d.vendor === parcel.vendor);
  if (before.some((d) => d.status !== "closed"))
    throw new ShopError("conflict", "A dispute about this parcel is already open.");
  if (parcel.subtotal - parcel.refunded <= 0)
    throw new ShopError("conflict", "This parcel is already refunded in full.");
  const ref = `D${order.number.slice(2)}-${at + 1}${before.length > 0 ? `-${before.length + 1}` : ""}`;
  const data = {
    ref,
    number: order.number,
    customer: order.customer,
    vendor: parcel.vendor,
    parcel: parcel.id,
    problem: input.problem,
    status: "open",
    owner: by.side === "staff" ? by.name : "",
    due_at: now + STAFF_TIME,
    opened_by: by.name,
    opened_at: now,
    outcome: "",
    refund: "",
  };
  return {
    ref,
    ops: [
      { op: "create", collection: "disputes", data },
      messageOp({ ref, customer: order.customer }, { ...by, text: input.text, at: now }),
    ],
  };
}
const TWICE = "A dispute about this parcel is already open.";

/** A buyer reports a problem with a parcel of their own order. */
export async function reportProblem(
  mcp: Mcp,
  shopper: string,
  number: string,
  input: z.infer<typeof openInput>,
  now = Date.now(),
): Promise<Dispute[]> {
  const order = await getOrder(mcp, shopper, number);
  if (order.status === "placed")
    throw new ShopError("conflict", "This order was never paid, so there is nothing to put right.");
  const by = { side: "buyer" as const, name: order.shipTo?.name ?? "Buyer" };
  const { ops } = await openingOps(mcp, order, input, by, now);
  await write(mcp, ops, TWICE);
  return orderDisputes(mcp, shopper, number);
}

/** A buyer's or a maker's answer; it hands the dispute back to staff. */
async function reply(mcp: Mcp, d: DisputeData, m: Message): Promise<void> {
  if (d.status === "closed") throw new ShopError("conflict", "This dispute is closed.");
  const answered = d.status === `waiting_${m.side}`;
  await write(mcp, [
    messageOp(d, m),
    changeOp(d, answered ? { status: "open", due_at: m.at + STAFF_TIME } : { status: d.status }),
  ]);
}

const GONE = "There is no such dispute.";
const byRef = (mcp: Mcp, ref: string) => findOne(mcp, "disputes", disputeSchema, "ref", ref);

export async function replyAsBuyer(
  mcp: Mcp,
  shopper: string,
  ref: string,
  input: z.infer<typeof replyInput>,
  now = Date.now(),
): Promise<Dispute[]> {
  const d = await byRef(mcp, ref);
  if (!d || d.customer !== shopper) throw new ShopError("not_found", GONE);
  const order = await getOrder(mcp, shopper, d.number);
  const name = order.shipTo?.name ?? "Buyer";
  await reply(mcp, d, { side: "buyer", name, text: input.text, at: now });
  return orderDisputes(mcp, shopper, d.number);
}

/** `parcels` are the ones this maker may see, so a sample workshop answers in its own visit only. */
export async function replyAsMaker(
  mcp: Mcp,
  shop: { slug: string; name: string },
  parcels: readonly Parcel[],
  ref: string,
  input: z.infer<typeof replyInput>,
  now = Date.now(),
): Promise<Dispute[]> {
  const d = await byRef(mcp, ref);
  if (!d || d.vendor !== shop.slug || !parcels.some((p) => p.number === d.number))
    throw new ShopError("not_found", GONE);
  await reply(mcp, d, { side: "maker", name: shop.name, text: input.text, at: now });
  return shopDisputes(mcp, shop.slug, parcels);
}

const makerOf = (lines: readonly OrderLine[], slug: string): string =>
  lines.find((l) => l.vendor === slug)?.vendorName || slug;

const toRow = (d: DisputeData, order: Order | undefined): DisputeRow => ({
  ref: d.ref,
  number: d.number,
  buyer: order?.shipTo?.name ?? "",
  maker: makerOf(order?.lines ?? [], d.vendor),
  problem: d.problem,
  status: d.status,
  owner: d.owner ?? "",
  openedAt: d.opened_at,
  dueAt: d.due_at,
  toApprove: d.status !== "closed" && Boolean(d.refund),
  outcome: d.outcome || null,
  closedAt: d.closed_at ?? null,
});

/** The queue; the caller passes the orders it already read. */
export async function disputeQueue(
  mcp: Mcp,
  staff: Staff,
  orders: Promise<readonly Order[]>,
): Promise<DisputeRow[]> {
  allow(staff, "disputes.read");
  const [rows, known] = await Promise.all([rowsWhere(mcp, [scopeFilter(staff)]), orders]);
  const byNumber = new Map(known.map((o) => [o.number, o]));
  return rows
    .filter((d) => inScope(staff, d.customer))
    .map((d) => toRow(d, byNumber.get(d.number)));
}

export async function disputesOfOrder(mcp: Mcp, staff: Staff, order: Order): Promise<DisputeRow[]> {
  if (!can(staff.role, "disputes.read")) return [];
  const rows = await rowsWhere(mcp, [{ field: "number", op: "eq", value: order.number }]);
  return rows.map((d) => toRow(d, order));
}

export interface DisputeFile {
  dispute: DisputeRow & { openedBy: string; messages: Message[] };
  parcel: Pick<
    Parcel,
    "id" | "status" | "lines" | "subtotal" | "refunded" | "carrier" | "tracking"
  >;
  /** What is left of the parcel to give back, in cents. */
  left: number;
  refund: Refund | null;
  /** Refunds up to this need no manager; null when this person never needs one. */
  freeUpTo: number | null;
  may: { decide: boolean };
}

async function loadDispute(mcp: Mcp, staff: Staff, ref: string) {
  const row = await byRef(mcp, ref);
  if (!row || !inScope(staff, row.customer)) throw new ShopError("not_found", GONE);
  const loaded = await loadOrder(mcp, staff, row.number);
  const parcel = loaded.order.parcels.find((p) => p.vendor === row.vendor);
  if (!parcel) throw new Error(`dispute ${ref} has no parcel`);
  return { row, loaded, parcel };
}

export async function disputeFile(mcp: Mcp, staff: Staff, ref: string): Promise<DisputeFile> {
  allow(staff, "disputes.read");
  const { row, loaded, parcel } = await loadDispute(mcp, staff, ref);
  const { order } = loaded;
  const [[full], refunds] = await Promise.all([
    withMessages(mcp, [row]),
    refundsOf(mcp, row.number),
  ]);
  const { id, status, lines, subtotal, refunded, carrier, tracking } = parcel;
  return {
    dispute: { ...toRow(row, order), openedBy: row.opened_by, messages: full?.messages ?? [] },
    parcel: { id, status, lines, subtotal, refunded, carrier, tracking },
    left: refundable(order)[parcel.id] ?? 0,
    refund: refunds.findLast((r) => r.dispute === ref) ?? null,
    freeUpTo: freeUpTo(staff, order),
    may: { decide: can(staff.role, "refunds.decide") },
  };
}

export async function openDispute(
  mcp: Mcp,
  staff: Staff,
  number: string,
  input: z.infer<typeof openInput>,
  now = Date.now(),
): Promise<string> {
  allow(staff, "disputes.work");
  const { order } = await loadOrder(mcp, staff, number);
  if (order.status === "placed")
    throw new ShopError("conflict", "This order was never paid, so there is nothing to put right.");
  const { ref, ops } = await openingOps(
    mcp,
    order,
    input,
    { side: "staff", name: staff.name },
    now,
  );
  const deed = {
    action: "dispute.open",
    subject: ref,
    customer: order.customer,
    after: { order: number, problem: input.problem },
    reason: input.text,
  } as const;
  await write(mcp, [...ops, logOp(staff, deed, now)], TWICE);
  return ref;
}

export const staffMessageInput = z.object({
  text: words,
  /** Whose answer staff now wait for, if anybody's. */
  waitFor: z.enum(["buyer", "maker", "nobody"]),
});

export async function writeAsStaff(
  mcp: Mcp,
  staff: Staff,
  ref: string,
  input: z.infer<typeof staffMessageInput>,
  now = Date.now(),
): Promise<void> {
  allow(staff, "disputes.work");
  const { row } = await loadDispute(mcp, staff, ref);
  if (row.status === "closed") throw new ShopError("conflict", "This dispute is closed.");
  const next =
    input.waitFor === "nobody"
      ? { status: "open", due_at: now + STAFF_TIME }
      : { status: `waiting_${input.waitFor}`, due_at: now + PARTY_TIME };
  const deed = {
    action: "dispute.message",
    subject: ref,
    customer: row.customer,
    before: { status: row.status },
    after: { status: next.status, message: input.text },
  } as const;
  await write(mcp, [
    messageOp(row, { side: "staff", name: staff.name, text: input.text, at: now }),
    changeOp(row, { ...next, owner: row.owner || staff.name }),
    logOp(staff, deed, now),
  ]);
}

export const ownerInput = z.object({ mine: z.boolean() });

/** Takes a dispute, also from a colleague, or puts one's own back in the queue. */
export async function ownDispute(
  mcp: Mcp,
  staff: Staff,
  ref: string,
  { mine }: z.infer<typeof ownerInput>,
  now = Date.now(),
): Promise<void> {
  allow(staff, "disputes.work");
  const { row } = await loadDispute(mcp, staff, ref);
  const owner = mine ? staff.name : "";
  if ((row.owner ?? "") === owner) return;
  if (!mine && row.owner !== staff.name)
    throw new ShopError("conflict", "Somebody else took this dispute.");
  const deed = {
    action: mine ? "dispute.take" : "dispute.release",
    subject: ref,
    customer: row.customer,
    before: { owner: row.owner ?? "" },
    after: { owner },
  } as const;
  await write(mcp, [changeOp(row, { owner }), logOp(staff, deed, now)]);
}

export const outcomeInput = z.object({
  outcome: z.enum(OUTCOME_KEYS, "Choose how it ends"),
  /** Cents; only for a part refund. */
  amount: z.int("Write an amount").min(1, "Write an amount above zero").optional(),
  reason,
  key: z.uuid(),
});

/** Ends a dispute. With money back it closes once the money has moved, after a manager if one is needed. */
export async function endDispute(
  mcp: Mcp,
  staff: Staff,
  ref: string,
  input: z.infer<typeof outcomeInput>,
  now = Date.now(),
): Promise<void> {
  allow(staff, "disputes.work");
  const { row, loaded, parcel } = await loadDispute(mcp, staff, ref);
  const done = await repeated(mcp, staff, row.number, input.key);
  if (done) return;
  if (row.status === "closed") throw new ShopError("conflict", "This dispute is already closed.");
  if (row.refund) throw new ShopError("conflict", "A refund for this dispute waits for a manager.");
  const free = {
    ...changeOp(row, {}),
    if: [
      { not: { field: "status", op: "eq", value: "closed" } },
      { field: "refund", op: "eq", value: row.refund ?? "" },
    ],
  };
  if (input.outcome === "none") {
    const deed = {
      action: "dispute.reject",
      subject: ref,
      customer: row.customer,
      before: { status: row.status },
      after: { status: "closed", outcome: "none" },
      reason: input.reason,
    } as const;
    const owner = row.owner || staff.name;
    await write(mcp, [
      { ...free, data: { status: "closed", outcome: "none", closed_at: now, owner } },
      messageOp(row, { side: "staff", name: staff.name, text: input.reason, at: now }),
      logOp(staff, deed, now),
    ]);
    return;
  }
  if (input.outcome === "part" && input.amount === undefined)
    throw new ShopError("invalid", "Write how much the buyer gets back.");
  const split = splitFor(loaded.order, {
    part: parcel.id,
    amount: input.outcome === "part" ? input.amount : undefined,
  });
  await giveBack(
    mcp,
    staff,
    loaded,
    {
      split,
      reason: input.reason,
      key: input.key,
      returns: input.outcome === "return",
      dispute: ref,
      claim: (key) => ({
        ...free,
        data: { refund: key, outcome: input.outcome, owner: row.owner || staff.name },
      }),
    },
    now,
  );
}
