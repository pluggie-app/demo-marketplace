import { z } from "zod";
import { logOp } from "./audit.ts";
import { scopedOrders } from "./desk.ts";
import { ShopError } from "./errors.ts";
import { booksOf } from "./finance.ts";
import { isConflict, type Mcp } from "./mcp.ts";
import { formatMoney } from "./model.ts";
import { EVERYBODY } from "./rulings.ts";
import { allow, type Staff } from "./staff.ts";
import { anything, getOne } from "./store.ts";

/** Records what a seller was paid. Moving the money is done at the bank; Pluggie offers no transfer here. */

const sellerSchema = z.object({
  slug: z.string(),
  name: z.string(),
  paid_out: z.number().nullish(),
});

export interface Payout {
  seller: string;
  amount: number;
  /** All that was ever paid to this seller. */
  total: number;
}

/** Pays out what a seller earned on parcels that arrived, less what was paid before. */
export async function payOut(
  mcp: Mcp,
  staff: Staff,
  sellerId: string,
  now = Date.now(),
): Promise<Payout> {
  allow(staff, "payouts.make");
  if (staff.visit !== null)
    throw new ShopError("forbidden", "Sample money cannot be paid out to a seller.");
  const [seller, orders] = await Promise.all([
    getOne(mcp, "vendors", sellerSchema, sellerId),
    scopedOrders(mcp, staff),
  ]);
  if (!seller) throw new ShopError("not_found", "There is no such seller.");
  const arrived =
    booksOf(orders, "all", now).makers.find((m) => m.slug === seller.slug)?.arrived ?? 0;
  const before = seller.paid_out ?? 0;
  const amount = arrived - before;
  if (amount < 0)
    throw new ShopError(
      "conflict",
      `${seller.name} was paid ${formatMoney(-amount)} more than it has earned since, because of refunds. Nothing is due.`,
    );
  if (amount === 0) throw new ShopError("conflict", `Nothing is due to ${seller.name} now.`);
  const same =
    typeof seller.paid_out === "number"
      ? { field: "paid_out", op: "eq", value: seller.paid_out }
      : { not: { field: "paid_out", op: "exists", value: true } };
  try {
    await mcp.call(
      "transact",
      {
        ops: [
          {
            op: "update_if",
            collection: "vendors",
            id: seller.id,
            if: [same],
            data: { paid_out: arrived, paid_out_on: new Date(now).toISOString() },
          },
          logOp(
            staff,
            {
              action: "payout.record",
              subject: seller.slug,
              customer: EVERYBODY,
              before: { paid_out: before },
              after: { paid_out: arrived },
            },
            now,
          ),
        ],
      },
      anything,
    );
  } catch (err) {
    if (isConflict(err))
      throw new ShopError("conflict", "Somebody else just paid this seller. Look again first.");
    throw err;
  }
  return { seller: seller.name, amount, total: arrived };
}
