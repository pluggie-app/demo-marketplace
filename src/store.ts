import { z } from "zod";
import { isConflict, McpError, type Mcp } from "./mcp.ts";

/** Typed reads and writes of Pluggie content entries. */

export const anything = z.unknown();

const entrySchema = z.object({ id: z.string(), data: z.record(z.string(), z.unknown()) });
const entriesSchema = z.object({
  entries: z.array(entrySchema),
  nextCursor: z.string().nullish(),
});

export type Row<T> = T & { id: string };

export interface Where {
  field: string;
  op: "eq" | "lt" | "lte" | "startsWith" | "in" | "exists";
  value: string | number | boolean | string[];
}
export type Filter = Where | { not: Filter } | { any: Filter[] };

const PAGE = 200;

/** Every matching entry, parsed with the collection's schema. */
export async function find<S extends z.ZodType<object>>(
  mcp: Mcp,
  collection: string,
  schema: S,
  where: readonly Filter[] = [],
  limit = 1000,
  orderBy?: { field: string; dir: "asc" | "desc" },
): Promise<Row<z.infer<S>>[]> {
  const out: Row<z.infer<S>>[] = [];
  let cursor: string | undefined;
  do {
    const page = await mcp.call(
      "query_entries",
      {
        collection,
        where,
        limit: Math.min(PAGE, limit - out.length),
        ...(cursor ? { cursor } : {}),
        ...(orderBy ? { orderBy } : {}),
      },
      entriesSchema,
    );
    for (const e of page.entries) out.push({ ...schema.parse(e.data), id: e.id });
    cursor = page.nextCursor ?? undefined;
  } while (cursor && out.length < limit);
  return out;
}

export async function findOne<S extends z.ZodType<object>>(
  mcp: Mcp,
  collection: string,
  schema: S,
  field: string,
  value: string,
): Promise<Row<z.infer<S>> | null> {
  return (await find(mcp, collection, schema, [{ field, op: "eq", value }], 1))[0] ?? null;
}

/** One entry by its id, or null when it is gone. */
export async function getOne<S extends z.ZodType<object>>(
  mcp: Mcp,
  collection: string,
  schema: S,
  id: string,
): Promise<Row<z.infer<S>> | null> {
  try {
    const entry = await mcp.call("get_entry", { collection, id }, entrySchema);
    return { ...schema.parse(entry.data), id: entry.id };
  } catch (err) {
    if (err instanceof McpError && /E_NOT_FOUND|E_INVALID/.test(err.detail)) return null;
    throw err;
  }
}

export async function create(
  mcp: Mcp,
  collection: string,
  data: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<string> {
  const made = await mcp.call(
    "create_entry",
    { collection, data, ...(idempotencyKey ? { idempotencyKey } : {}) },
    z.object({ id: z.string() }).loose(),
  );
  return made.id;
}

export async function update(
  mcp: Mcp,
  collection: string,
  id: string,
  data: Record<string, unknown>,
): Promise<void> {
  await mcp.call("update_entry", { collection, id, data }, anything);
}

export async function remove(mcp: Mcp, collection: string, id: string): Promise<void> {
  await mcp.call("delete_entry", { collection, id }, anything);
}

/** Writes the one entry a unique field names; two first writes at once end as one entry. */
export async function upsert(
  mcp: Mcp,
  collection: string,
  field: string,
  value: string,
  data: Record<string, unknown>,
): Promise<void> {
  const key = z.object({}).loose();
  const found = await findOne(mcp, collection, key, field, value);
  if (found) return update(mcp, collection, found.id, data);
  try {
    await create(mcp, collection, { [field]: value, ...data });
  } catch (err) {
    if (!isConflict(err)) throw err;
    const other = await findOne(mcp, collection, key, field, value);
    if (!other) throw err;
    await update(mcp, collection, other.id, data);
  }
}
