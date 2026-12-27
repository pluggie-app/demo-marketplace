import { addNote, deskOrders, noteInput, orderFile } from "../../src/desk.ts";
import {
  cancelInput,
  cancelOrder,
  decideRefund,
  decisionInput,
  refund,
  refundInput,
} from "../../src/refunds.ts";
import { requireStaff, type Staff } from "../../src/staff.ts";
import { param, type Ask, type Endpoint } from "./ask.ts";
import { json, readBody } from "./http.ts";

/** The staff area's API. The role comes from the signed cookie or the staff list, never from the page. */

type StaffHandler = (ask: Ask, staff: Staff) => Promise<Response>;
const staffOnly = (method: string, path: string, handler: StaffHandler): Endpoint => [
  method,
  `/staff${path}`,
  async (ask) => handler(ask, await requireStaff(ask.mcp, ask.visitor)),
];

/** Every change answers with the order as it is now, so the page never guesses. */
const file = async (ask: Ask, staff: Staff): Promise<Response> =>
  json(await orderFile(ask.mcp, staff, param(ask, "number")));

export const STAFF_ROUTES: readonly Endpoint[] = [
  staffOnly("GET", "/orders", async (ask, staff) =>
    json({ orders: await deskOrders(ask.mcp, staff) }),
  ),
  staffOnly("GET", "/orders/:number", file),
  staffOnly("POST", "/orders/:number/notes", async (ask, staff) => {
    const input = await readBody(ask.request, noteInput);
    return json(await addNote(ask.mcp, staff, param(ask, "number"), input));
  }),
  staffOnly("POST", "/orders/:number/refunds", async (ask, staff) => {
    const input = await readBody(ask.request, refundInput);
    await refund(ask.mcp, staff, param(ask, "number"), input);
    return file(ask, staff);
  }),
  staffOnly("POST", "/orders/:number/cancel", async (ask, staff) => {
    const input = await readBody(ask.request, cancelInput);
    await cancelOrder(ask.mcp, staff, param(ask, "number"), input);
    return file(ask, staff);
  }),
  staffOnly("POST", "/orders/:number/refunds/:id/decision", async (ask, staff) => {
    const input = await readBody(ask.request, decisionInput);
    await decideRefund(ask.mcp, staff, param(ask, "number"), param(ask, "id"), input);
    return file(ask, staff);
  }),
];
