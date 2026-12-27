import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Books } from "../src/finance.ts";
import type { Overview } from "../src/overview.ts";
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
const books = async (b: Browser, days: string): Promise<Books> =>
  (await b.get(`/staff/finance?days=${days}`)).body;
const overview = async (b: Browser): Promise<Overview> => (await b.get("/staff/overview")).body;

describe("the overview", () => {
  it("shows a role only what it may read", async () => {
    const manager = await overview(await demo("manager"));
    expect(manager.applications).toHaveLength(3);
    expect(manager.disputes?.open).toBeGreaterThan(0);
    const finance = await overview(await demo("finance"));
    expect(finance).toMatchObject({ disputes: null, applications: null, reports: null });
    expect(finance.refunds).toHaveLength(1);
    for (const as of ["shopper", "maker"])
      expect((await (await demo(as)).get("/staff/overview")).status).toBe(401);
    expect((await shop.browser().get("/staff/overview")).status).toBe(401);
  });

  it("ends its chart with today's sales and never counts real orders for a demo role", async () => {
    const o = await overview(await demo("manager"));
    expect(o.days).toHaveLength(14);
    expect(o.days.at(-1)).toMatchObject({ orders: o.today.orders, sales: o.today.sales });
    const before = o.today.orders;
    shop.pluggie.add("orders", {
      number: "LH-REAL",
      customer: "user-1",
      status: "paid",
      lines: [],
      total: 99_900,
      currency: "USD",
      placed_at: Date.now(),
    });
    expect((await overview(await demo("manager"))).today.orders).toBe(before);
  });
});

describe("finance", () => {
  it("is for managers and finance only", async () => {
    expect((await (await demo("support")).get("/staff/finance")).status).toBe(403);
    expect((await (await demo("maker")).get("/staff/finance")).status).toBe(401);
    expect((await (await demo("finance")).get("/staff/finance")).status).toBe(200);
  });

  it("matches the orders to the cent, also after a refund and a cancelled order", async () => {
    const b = await demo("manager");
    const start = await books(b, "all");
    expect(start.difference).toBe(0);
    const before = (await overview(b)).today.refunded;
    const { orders } = (await b.get("/staff/orders")).body;
    const [first, second] = orders.filter((o: { status: string }) => o.status === "paid");
    const reason = "Checked with the buyer";
    const back = await b.send("POST", `/staff/orders/${first.number}/refunds`, {
      part: "shipping",
      amount: 300,
      reason,
      key: crypto.randomUUID(),
    });
    expect(back.status).toBe(200);
    const stop = await b.send("POST", `/staff/orders/${second.number}/cancel`, {
      reason,
      key: crypto.randomUUID(),
    });
    expect(stop.status).toBe(200);
    const end = await books(b, "all");
    expect(end.difference).toBe(0);
    expect(end.returned - start.returned).toBe(300 + second.total);
    expect((await overview(b)).today.refunded - before).toBe(300 + second.total);
  });

  it("counts the same earnings as the maker's own workspace", async () => {
    const b = await demo("manager");
    const all = await books(b, "all");
    await enter(b, "maker");
    const { shop: own, earnings } = (await b.get("/workspace")).body;
    expect(earnings.earned).toBeGreaterThan(0);
    expect(all.makers.find((m) => m.slug === own.slug)?.earned).toBe(earnings.earned);
  });
});
