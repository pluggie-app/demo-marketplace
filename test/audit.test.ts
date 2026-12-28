import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIONS, type LogLine } from "../src/audit.ts";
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
    for (const as of ["manager", "finance"]) {
      const b = await demo(as);
      const lines = await trail(b);
      expect(lines.length).toBeGreaterThan(3);
      for (const l of lines)
        if (l.href) expect((await b.get(l.href)).status, `${as} ${l.href}`).toBe(200);
      expect(lines.some((l) => l.href === "")).toBe(as === "finance");
    }
  });

  it("holds a line with its area and reason for every kind of staff action", async () => {
    const b = await demo("manager");
    const seeded = new Set((await trail(b)).map((l) => l.id));
    const key = () => crypto.randomUUID();
    const post = async (path: string, body: object) => {
      const answer = await b.send("POST", `/staff${path}`, body);
      expect(answer.status, path).toBe(200);
      return answer.body;
    };
    const { disputes } = (await b.get("/staff/disputes")).body;
    const taken = new Set(disputes.map((d: { number: string }) => d.number));
    const free = (await b.get("/staff/orders")).body.orders.filter(
      (o: { number: string; status: string; total: number }) =>
        o.status === "paid" && !taken.has(o.number),
    );
    const large = free.filter((o: { total: number }) => o.total > 13_000);
    const [yes, no] = large.map((o: { number: string }) => `/orders/${o.number}`);
    const [first, second] = free
      .filter((o: { total: number }) => o.total <= 13_000)
      .map((o: { number: string }) => `/orders/${o.number}`);

    await post(`${first}/notes`, { text: "Called the buyer" });
    await post(`${first}/refunds`, { part: "shipping", reason: "why make", key: key() });
    await post(`${first}/cancel`, { reason: "why cancel", key: key() });
    await enter(b, "support");
    for (const order of [yes, no])
      await post(`${order}/refunds`, { part: "all", reason: "why ask", key: key() });
    await enter(b, "manager");
    for (const [order, approve] of [
      [yes, true],
      [no, false],
    ]) {
      const { refunds } = (await b.get(`/staff${order}`)).body;
      const waits = refunds.find((r: { status: string }) => r.status === "waiting");
      await post(`${order}/refunds/${waits.id}/decision`, { approve, reason: "why decide" });
    }

    const { order } = (await b.get(`/staff${second}`)).body;
    const parcel = order.parcels[0].id;
    const { ref } = await post(`${second}/disputes`, { parcel, problem: "late", text: "why open" });
    await post(`/disputes/${ref}/owner`, { mine: false });
    await post(`/disputes/${ref}/owner`, { mine: true });
    await post(`/disputes/${ref}/messages`, { text: "Hello", waitFor: "buyer" });
    await post(`/disputes/${ref}/outcome`, { outcome: "none", reason: "why reject", key: key() });

    for (const move of ["approve", "suspend", "restore"])
      await post("/makers/moss-and-mortar", { move, reason: `why ${move}` });
    await post("/makers/northlight-weavers", { move: "decline", reason: "why decline" });
    const { reports } = (await b.get("/staff/reports")).body;
    await post(`/reports/${reports[0].id}`, { hide: true, reason: "why hide" });
    await post(`/reports/${reports[1].id}`, { hide: false, reason: "why keep" });

    const lines = (await trail(b)).filter((l) => !seeded.has(l.id));
    // These two exist only as buttons of the panel; panel-actions.test.ts covers their lines.
    const { "payout.record": _paid, "stock.change": _stock, ...onPages } = ACTIONS;
    expect(new Set(lines.map((l) => l.action))).toEqual(new Set(Object.values(onPages)));
    const silent = ["Wrote a note", "Took a dispute", "Gave a dispute back", "Wrote in a dispute"];
    for (const l of lines) {
      if (!silent.includes(l.action)) expect(l.reason, l.action).toMatch(/^why /);
      expect(l.changes.length, l.action).toBeGreaterThan(0);
      expect((await b.get(l.href)).status, l.href).toBe(200);
    }
    const areaOf = (action: string) => lines.find((l) => l.action === action)?.area;
    expect(areaOf("Approved a refund")).toBe("orders");
    expect(areaOf("Took a dispute")).toBe("disputes");
    expect(areaOf("Suspended a maker")).toBe("makers");
    expect(areaOf("Hid what was reported")).toBe("reports");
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
