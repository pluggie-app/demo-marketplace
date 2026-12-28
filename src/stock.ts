import { z } from "zod";
import { logOp } from "./audit.ts";
import { listProducts } from "./catalogue.ts";
import { ShopError } from "./errors.ts";
import { McpError, type Mcp } from "./mcp.ts";
import { LOCATION } from "./model.ts";
import { EVERYBODY } from "./rulings.ts";
import { allow, type Staff } from "./staff.ts";
import { anything, getOne } from "./store.ts";

/** Changes how many pieces of one seller's product are on the shelf. */

export const STOCK_CAUSES = [
  "received",
  "returned",
  "found",
  "damaged",
  "lost",
  "correction",
] as const;

export const stockInput = z.object({
  sku: z.string("Write the stock code").trim().min(1, "Write the stock code").max(200),
  change: z
    .int("Write a whole number")
    .min(-1000, "At most 1,000 at a time")
    .max(1000, "At most 1,000 at a time")
    .refine((n) => n !== 0, "Write how many to add, or a minus for how many to take away"),
  cause: z.enum(STOCK_CAUSES, "Choose why the stock changed"),
  note: z.string().trim().max(300).default(""),
  key: z.uuid(),
});

export interface StockChange {
  title: string;
  sku: string;
  change: number;
}

export async function changeStock(
  mcp: Mcp,
  staff: Staff,
  sellerId: string,
  input: z.infer<typeof stockInput>,
  now = Date.now(),
): Promise<StockChange> {
  allow(staff, "stock.change");
  if (staff.visit !== null)
    throw new ShopError(
      "forbidden",
      "The shelves are shared, so a sample role cannot change them.",
    );
  const [seller, products] = await Promise.all([
    getOne(mcp, "vendors", z.object({ slug: z.string(), name: z.string() }), sellerId),
    listProducts(mcp),
  ]);
  if (!seller) throw new ShopError("not_found", "There is no such seller.");
  const product = products.find(
    (p) => p.vendor === seller.name && p.skus.some((s) => s.code === input.sku),
  );
  if (!product)
    throw new ShopError("not_found", `${seller.name} sells nothing with the code ${input.sku}.`);
  try {
    await mcp.call(
      "catalog_stock_adjust",
      {
        sku: input.sku,
        location: LOCATION,
        delta: input.change,
        code: input.cause,
        reason: input.note,
        key: `staff-${input.key}`,
      },
      anything,
    );
  } catch (err) {
    if (err instanceof McpError && /insufficient|E_CONFLICT/i.test(err.detail))
      throw new ShopError("conflict", "There are not that many free pieces to take away.");
    throw err;
  }
  // After the shelf, not before: until this is written, a cut-off change is finished under the same key.
  await mcp.call(
    "transact",
    {
      idempotencyKey: `stock-${input.key}`,
      ops: [
        {
          op: "update",
          collection: "vendors",
          id: seller.id,
          data: { stock_changed_on: new Date(now).toISOString() },
        },
        logOp(
          staff,
          {
            action: "stock.change",
            subject: seller.slug,
            customer: EVERYBODY,
            after: {
              [input.sku]: `${input.change > 0 ? "+" : ""}${input.change} (${input.cause})`,
            },
            reason: input.note,
          },
          now,
        ),
      ],
    },
    anything,
  );
  return { title: product.title, sku: input.sku, change: input.change };
}
