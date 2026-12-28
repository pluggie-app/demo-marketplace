import { z } from "zod";
import { ShopError } from "./errors.ts";
import type { Mcp } from "./mcp.ts";
import { formatMoney } from "./model.ts";
import { payOut } from "./payouts.ts";
import { decideRefund, finishCutOff, reason, refund, SHIPPING_PART } from "./refunds.ts";
import { ROLE_NAMES, type Staff, type StaffRole } from "./staff.ts";
import { changeStock, stockInput } from "./stock.ts";
import { getOne } from "./store.ts";
import { isDemo } from "./visitor.ts";

/**
 * The buttons of the staff panel, each one an adapter over the operation the staff pages use.
 * The event does not say which role pressed it, so the button says it: Pluggie lets a role press only the
 * buttons it was given, and `refund` runs under support's limit while `refundAny` does not.
 */

export const panelEvent = z.object({
  event: z.literal("panel.action"),
  action: z.string(),
  collection: z.string(),
  /** What the event says is in the record is not trusted; it is read again. */
  record: z.object({ id: z.string().min(1) }),
  input: z.record(z.string(), z.unknown()).nullish(),
  reason: z.string().nullish(),
  person: z.object({ id: z.string().min(1), email: z.string().nullish() }),
});
export type PanelEvent = z.infer<typeof panelEvent>;

interface Press {
  mcp: Mcp;
  event: PanelEvent;
  /** The run's id: the same one when a press that was cut off is tried again. */
  run: string;
  now: number;
}

/** A field left blank arrives as nothing, null or an empty text. */
const optional = <S extends z.ZodType>(schema: S) =>
  z.preprocess((v) => (v === null || v === "" ? undefined : v), schema.optional());

/** Staff type dollars; the shop counts cents. */
const dollars = z
  .number("Write an amount")
  .positive("Write an amount above zero")
  .max(1_000_000, "That amount is too large")
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Use at most two decimals")
  .transform((n) => Math.round(n * 100));

const refundForm = z.object({
  amount: optional(dollars),
  part: optional(z.enum(["everything", "shipping"], "Choose what to refund")),
});
const stockForm = stockInput.omit({ key: true }).extend({ note: optional(stockInput.shape.note) });

/** Sample records stay in their visit, and their trail never names a real person. */
function actor(role: StaffRole, person: PanelEvent["person"], customer: string | null): Staff {
  if (customer !== null && isDemo(customer))
    return {
      visit: customer.split(".")[0] ?? customer,
      role,
      name: `Sample ${ROLE_NAMES[role].toLowerCase()}`,
    };
  return { visit: null, role, name: person.email || `Panel member ${person.id}` };
}

const owned = z.object({ number: z.string(), customer: z.string() });
async function load({ mcp, event }: Press, collection: "orders" | "refunds") {
  const row = await getOne(mcp, collection, owned, event.record.id);
  if (!row) throw new ShopError("not_found", "This record no longer exists.");
  return row;
}

const refundAs =
  (role: StaffRole) =>
  async (press: Press): Promise<string> => {
    const { mcp, event, run, now } = press;
    const form = refundForm.parse(event.input ?? {});
    const why = reason.parse(event.reason ?? "");
    const { number, customer } = await load(press, "orders");
    const staff = actor(role, event.person, customer);
    const cutOff = await finishCutOff(mcp, staff, number, run);
    if (cutOff)
      throw new ShopError(
        "conflict",
        `An earlier refund of ${formatMoney(cutOff.amount)} had stopped half way and is finished now. Reload the order before you refund more.`,
      );
    const part = form.part === "shipping" ? SHIPPING_PART : "all";
    const made = await refund(
      mcp,
      staff,
      number,
      { part, amount: form.amount, reason: why, key: run },
      now,
    );
    return made.status === "waiting"
      ? `${formatMoney(made.amount)} is above your limit, so a manager has to approve it.`
      : `${formatMoney(made.amount)} refunded on order ${number}.`;
  };

const decide =
  (approve: boolean) =>
  async (press: Press): Promise<string> => {
    const { mcp, event, now } = press;
    const why = approve ? undefined : reason.parse(event.reason ?? "");
    const { number, customer } = await load(press, "refunds");
    const staff = actor("manager", event.person, customer);
    const input = { approve, reason: why };
    const made = await decideRefund(mcp, staff, number, event.record.id, input, now);
    return approve
      ? `${formatMoney(made.amount)} refunded on order ${number}.`
      : `The refund of ${formatMoney(made.amount)} on order ${number} is declined.`;
  };

async function payout({ mcp, event, now }: Press): Promise<string> {
  const staff = actor("finance", event.person, null);
  const paid = await payOut(mcp, staff, event.record.id, now);
  return `${formatMoney(paid.amount)} recorded as paid to ${paid.seller}.`;
}

async function stock({ mcp, event, run, now }: Press): Promise<string> {
  const form = stockForm.parse(event.input ?? {});
  const staff = actor("manager", event.person, null);
  const input = { ...form, note: form.note ?? "", key: run };
  const done = await changeStock(mcp, staff, event.record.id, input, now);
  const way = done.change > 0 ? "added to" : "taken from";
  return `${Math.abs(done.change)} ${way} the stock of ${done.title} (${done.sku}).`;
}

/** Every button, by its collection and name in panel.yaml. */
export const PANEL_ACTIONS = new Map<string, (press: Press) => Promise<string>>([
  ["orders.refund", refundAs("support")],
  ["orders.refundAny", refundAs("manager")],
  ["refunds.approve", decide(true)],
  ["refunds.decline", decide(false)],
  ["vendors.payout", payout],
  ["vendors.stock", stock],
]);

/** Runs a button and says in one sentence what it did; a refusal is a ShopError. */
export async function runPanelAction(press: Press): Promise<string> {
  const { collection, action } = press.event;
  const button = PANEL_ACTIONS.get(`${collection}.${action}`);
  if (!button) throw new ShopError("not_found", "Loomhaven does not know this button.");
  try {
    return await button(press);
  } catch (err) {
    if (err instanceof z.ZodError)
      throw new ShopError("invalid", `${err.issues[0]?.message ?? "Check the form"}.`);
    throw err;
  }
}
