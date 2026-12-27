import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEEP_VISITS } from "../src/room.ts";
import { openShop } from "./visit.ts";

let shop: ReturnType<typeof openShop>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  shop = openShop();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Browser = ReturnType<ReturnType<typeof openShop>["browser"]>;
const enter = async (b: Browser) => {
  vi.setSystemTime(Date.now() + 1000);
  expect((await b.send("POST", "/demo", { as: "manager" })).status).toBe(200);
};
const visits = (): number =>
  new Set(shop.pluggie.rows("orders").map((o) => String(o.data.customer).split(".")[0])).size;

describe("a full project", () => {
  it("keeps the newest visits and never touches a real shopper", async () => {
    shop.pluggie.add("orders", { number: "LH-REAL", customer: "user-1" });
    for (let i = 0; i < KEEP_VISITS + 2; i++) await enter(shop.browser());
    await vi.waitFor(() => expect(visits()).toBe(KEEP_VISITS + 1));
    expect(shop.pluggie.rows("orders").some((o) => o.data.number === "LH-REAL")).toBe(true);
  });

  it("lets a visitor in when no row is free, and starts an erased visit afresh", async () => {
    const first = shop.browser();
    await enter(first);
    for (let i = 0; i < 4; i++) await enter(shop.browser());
    shop.pluggie.room.rows = 540;
    await enter(shop.browser());
    expect((await first.get("/staff/orders")).body.orders).toHaveLength(0);
    await enter(first);
    expect((await first.get("/staff/orders")).body.orders.length).toBeGreaterThan(20);
  });
});
