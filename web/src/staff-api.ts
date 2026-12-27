import { addNote, deskOrders, noteInput, orderFile, scopedOrders } from "../../src/desk.ts";
import {
  disputeFile,
  disputeQueue,
  endDispute,
  openDispute,
  openInput,
  outcomeInput,
  ownDispute,
  ownerInput,
  staffMessageInput,
  writeAsStaff,
} from "../../src/disputes.ts";
import { trail } from "../../src/audit.ts";
import { books, periodInput } from "../../src/finance.ts";
import { overview } from "../../src/overview.ts";
import {
  cancelInput,
  cancelOrder,
  decideRefund,
  decisionInput,
  refund,
  refundInput,
} from "../../src/refunds.ts";
import {
  decideMaker,
  decideReport,
  makerDesk,
  makerFile,
  makerInput,
  reportDecisionInput,
  reportDesk,
} from "../../src/moderation.ts";
import { allow, requireStaff, type Staff } from "../../src/staff.ts";
import { param, type Ask, type Endpoint } from "./ask.ts";
import { json, readBody } from "./http.ts";
import { publicData } from "./public-data.ts";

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

const disputeNow = async (ask: Ask, staff: Staff): Promise<Response> =>
  json(await disputeFile(ask.mcp, staff, param(ask, "ref")));

const maker = async (ask: Ask, staff: Staff): Promise<Response> =>
  json(await makerFile(ask.mcp, staff, param(ask, "slug")));

const reports = async (ask: Ask, staff: Staff): Promise<Response> =>
  json({ reports: await reportDesk(ask.mcp, staff) });

export const STAFF_ROUTES: readonly Endpoint[] = [
  staffOnly("GET", "/overview", async (ask, staff) => json(await overview(ask.mcp, staff))),
  staffOnly("GET", "/audit", async (ask, staff) => json({ lines: await trail(ask.mcp, staff) })),
  staffOnly("GET", "/finance", async (ask, staff) => {
    const period = periodInput.parse(new URL(ask.request.url).searchParams.get("days"));
    return json(await books(ask.mcp, staff, period));
  }),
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
  staffOnly("POST", "/orders/:number/disputes", async (ask, staff) => {
    const input = await readBody(ask.request, openInput);
    return json({ ref: await openDispute(ask.mcp, staff, param(ask, "number"), input) });
  }),
  staffOnly("GET", "/disputes", async (ask, staff) => {
    allow(staff, "disputes.read");
    return json({
      disputes: await disputeQueue(ask.mcp, staff, scopedOrders(ask.mcp, staff)),
    });
  }),
  staffOnly("GET", "/makers", async (ask, staff) =>
    json({ makers: await makerDesk(ask.mcp, staff) }),
  ),
  staffOnly("GET", "/makers/:slug", maker),
  staffOnly("POST", "/makers/:slug", async (ask, staff) => {
    await decideMaker(ask.mcp, staff, param(ask, "slug"), await readBody(ask.request, makerInput));
    publicData.forget();
    return maker(ask, staff);
  }),
  staffOnly("GET", "/reports", reports),
  staffOnly("POST", "/reports/:id", async (ask, staff) => {
    const input = await readBody(ask.request, reportDecisionInput);
    await decideReport(ask.mcp, staff, param(ask, "id"), input);
    publicData.forget();
    return reports(ask, staff);
  }),
  staffOnly("GET", "/disputes/:ref", disputeNow),
  staffOnly("POST", "/disputes/:ref/messages", async (ask, staff) => {
    const input = await readBody(ask.request, staffMessageInput);
    await writeAsStaff(ask.mcp, staff, param(ask, "ref"), input);
    return disputeNow(ask, staff);
  }),
  staffOnly("POST", "/disputes/:ref/owner", async (ask, staff) => {
    await ownDispute(ask.mcp, staff, param(ask, "ref"), await readBody(ask.request, ownerInput));
    return disputeNow(ask, staff);
  }),
  staffOnly("POST", "/disputes/:ref/outcome", async (ask, staff) => {
    await endDispute(ask.mcp, staff, param(ask, "ref"), await readBody(ask.request, outcomeInput));
    return disputeNow(ask, staff);
  }),
];
