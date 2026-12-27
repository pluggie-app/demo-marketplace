import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogLine } from "../src/audit.ts";
import { openShop } from "./visit.ts";

let shop: ReturnType<typeof openShop>;
beforeEach(() => {
  shop = openShop();
});
afterEach(() => vi.unstubAllGlobals());

type Browser = ReturnType<ReturnType<typeof openShop>["browser"]>;
const enter = async (b: Browser, as: string) =>
  expect((await b.send("POST", "/demo", { as })).status).toBe(200);
const demo = async (as: string): Promise<Browser> => {
  const b = shop.browser();
  await enter(b, as);
  return b;
};
const trail = async (b: Browser): Promise<LogLine[]> => (await b.get("/staff/audit")).body.lines;

describe("the audit trail", () => {
  it("is for managers and finance only", async () => {
    expect((await (await demo("support")).get("/staff/audit")).status).toBe(403);
    for (const as of ["shopper", "maker"])
      expect((await (await demo(as)).get("/staff/audit")).status).toBe(401);
    expect((await shop.browser().get("/staff/audit")).status).toBe(401);
    expect((await (await demo("finance")).get("/staff/audit")).status).toBe(200);
  });

  it("puts a new action on top with who, before, after and why", async () => {
    const b = await demo("manager");
    const start = await trail(b);
    const { orders } = (await b.get("/staff/orders")).body;
    const order = orders.find((o: { status: string }) => o.status === "paid");
    const reason = "The parcel was wet";
    const key = crypto.randomUUID();
    const back = await b.send("POST", `/staff/orders/${order.number}/refunds`, {
      part: "shipping",
      amount: 300,
      reason,
      key,
    });
    expect(back.status).toBe(200);
    const now = await trail(b);
    expect(now).toHaveLength(start.length + 1);
    expect(now[0]).toMatchObject({
      action: "Refunded",
      area: "orders",
      subject: order.number,
      href: `/staff/orders/${order.number}`,
      role: "manager",
      reason,
    });
    expect(now[0]?.changes).toContainEqual({ name: "refunded", before: "$0.00", after: "$3.00" });
  });

  it("links every sample line to something that opens", async () => {
    const b = await demo("manager");
    const lines = await trail(b);
    expect(lines.length).toBeGreaterThan(3);
    for (const l of lines) expect((await b.get(l.href)).status, l.href).toBe(200);
  });

  it("never shows a demo role another visit's lines or real ones", async () => {
    const mine = await demo("manager");
    const before = (await trail(mine)).length;
    await demo("manager");
    shop.pluggie.add("staff_log", {
      action: "order.cancel",
      subject: "LH-REAL",
      customer: "user-1",
      actor: "Somebody real",
      role: "manager",
      reason: "",
      at: Date.now(),
    });
    const after = await trail(mine);
    expect(after).toHaveLength(before);
    expect(after.some((l) => l.subject === "LH-REAL")).toBe(false);
  });
});
