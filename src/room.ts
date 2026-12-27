import { z } from "zod";
import { DEMO_COLLECTIONS } from "./data.ts";
import { McpError, type Mcp } from "./mcp.ts";
import { anything, find } from "./store.ts";
import { DEMO, isDemo } from "./visitor.ts";

/**
 * A free Pluggie project holds 1,000 rows and a staff visit takes about 100,
 * so the oldest sample visits make room for the newest ones.
 */
export const KEEP_VISITS = 6;
const KEEP_WHEN_FULL = 4;
const BATCH = 25;
/** With the reads this stays well under the 50 calls one request may make. */
const MOST_BATCHES = 16;

const owned = z.object({ customer: z.string() });
/** A sample buyer's id is the visit's id with a suffix. */
const visitOf = (customer: string): string => customer.split(".")[0] ?? customer;

/** Erases whole sample visits, oldest first, and never anything of a real account. */
export async function makeRoom(mcp: Mcp, keep = KEEP_VISITS): Promise<number> {
  const rows = (
    await Promise.all(
      DEMO_COLLECTIONS.map(async (collection) =>
        (
          await find(
            mcp,
            collection,
            owned,
            [{ field: "customer", op: "startsWith", value: DEMO }],
            1000,
          )
        ).map((r) => ({ collection, id: r.id, visit: visitOf(r.customer) })),
      ),
    )
  )
    .flat()
    .filter((r) => isDemo(r.visit));
  // The id starts with the time of the visit.
  const visits = [...new Set(rows.map((r) => r.visit))].sort();
  const old = visits.slice(0, Math.max(0, visits.length - keep));
  const doomed = old
    .flatMap((visit) => rows.filter((r) => r.visit === visit))
    .slice(0, MOST_BATCHES * BATCH);
  for (let from = 0; from < doomed.length; from += BATCH)
    await mcp.call(
      "transact",
      {
        ops: doomed
          .slice(from, from + BATCH)
          .map(({ collection, id }) => ({ op: "delete", collection, id })),
      },
      anything,
    );
  return doomed.length;
}

const isFull = (err: unknown): boolean =>
  err instanceof McpError && err.detail.includes("E_CAP_REACHED");

/** Runs work that is safe to repeat; when the project is full, makes room and runs it once more. */
export async function withRoom<T>(mcp: Mcp, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (!isFull(err)) throw err;
    await makeRoom(mcp, KEEP_WHEN_FULL);
    return work();
  }
}
