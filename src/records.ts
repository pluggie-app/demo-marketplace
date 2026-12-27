import type { z } from "zod";
import type { Mcp } from "./mcp.ts";
import { find, type Filter, type Row } from "./store.ts";

/**
 * Rulings and reports live in the table of staff notes, told apart by `record`:
 * a free Pluggie project holds 20 tables and the shop uses them all.
 */
export const RECORDS = "order_notes";

export interface StaffRecord {
  record: "ruling" | "report";
  /** One record for each reference, enforced by the table. */
  ref: string;
  customer: string;
  target: string;
  state: string;
  author: string;
  role: string;
  /** The table refuses an empty text, so a record with nothing to say says what it is. */
  text: string;
  details: object;
  at: number;
}

export const recordData = ({ target, text, ...r }: StaffRecord): Record<string, unknown> => ({
  ...r,
  number: target,
  text: text || r.record,
});

export const createRecord = (r: StaffRecord): Record<string, unknown> => ({
  op: "create",
  collection: RECORDS,
  data: recordData(r),
});

/** The write fails when somebody else moved the record on in between. */
export const moveRecord = (
  id: string,
  from: string,
  data: Record<string, unknown>,
): Record<string, unknown> => ({
  op: "update_if",
  collection: RECORDS,
  id,
  if: [{ field: "state", op: "eq", value: from }],
  data,
});

export const findRecords = <S extends z.ZodType<object>>(
  mcp: Mcp,
  record: StaffRecord["record"],
  schema: S,
  whose: Filter,
): Promise<Row<z.infer<S>>[]> =>
  find(mcp, RECORDS, schema, [whose, { field: "record", op: "eq", value: record }]);
