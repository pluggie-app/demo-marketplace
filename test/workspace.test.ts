import { afterEach, describe, expect, it, vi } from "vitest";
import { tidy } from "../src/data.ts";
import { createMcp } from "../src/mcp.ts";
import { remindAbandonedCarts } from "../src/shopper.ts";
import { PHOTO, openShop } from "./visit.ts";

afterEach(() => vi.unstubAllGlobals());
const DAY = 24 * 3_600_000;

describe("a maker's shop", () => {
  it("stays hidden from shoppers until it is approved", async () => {
    const { browser, maker, approve } = openShop();
    const m = await maker("Mo", "Salt and Fern");
    const path = `/products/${m.handle}`;
    expect((await browser().get(path)).status).toBe(404);
    expect((await browser().add(m.sku)).status).toBe(404);
    approve("salt-and-fern");
    expect((await browser().get(path)).body.variants).toMatchObject([
      { price: 5000, available: 3 },
    ]);
  });

  it("cannot be opened twice, under a taken name, or without an account", async () => {
    const { browser, maker } = openShop();
    const m = await maker("Mo", "Salt and Fern");
    const shop = { name: "Kiln & Kin", tagline: "x", about: "x", city: "x", craft: "Ceramics" };
    expect((await m.send("POST", "/workspace/shop", { ...shop, name: "Other" })).status).toBe(409);
    const b = browser();
    expect((await b.send("POST", "/workspace/shop", shop)).status).toBe(401);
    await b.signUp("Ada");
    const taken = await b.send("POST", "/workspace/shop", { ...shop, name: "salt AND fern" });
    expect(taken.status).toBe(409);
  });

  it("refuses a file that is not a photo", async () => {
    const m = await openShop().maker("Mo", "Salt and Fern");
    const piece = {
      title: "Trick",
      description: "x",
      kind: "Textiles",
      material: "x",
      price: 500,
      stock: 1,
      photo: { ...PHOTO, data: btoa("<svg onload=alert(1)>") },
    };
    expect((await m.send("POST", "/workspace/pieces", piece)).status).toBe(422);
  });
});

describe("one maker and another", () => {
  it("cannot read or change each other's pieces, stock or parcels", async () => {
    const { browser, maker, approve, pluggie } = openShop();
    const mo = await maker("Mo", "Salt and Fern");
    const eve = await maker("Eve", "Other Hands");
    approve("salt-and-fern");
    approve("other-hands");
    const ada = browser();
    await ada.signUp("Ada");
    await ada.add(mo.sku);
    await ada.add(eve.sku);
    const paid = (await ada.pay()).body;
    const theirs = paid.parcels.find((p: { vendor: string }) => p.vendor === "salt-and-fern");

    const piece = `/workspace/pieces/${mo.handle}`;
    const words = { title: "Mine now", description: "x", material: "x" };
    const rows = [{ sku: mo.sku, price: 100, stock: 0 }];
    expect((await eve.get(piece)).status).toBe(404);
    expect((await eve.send("PUT", piece, words)).status).toBe(404);
    expect((await eve.send("DELETE", piece)).status).toBe(404);
    expect((await eve.send("PUT", `${piece}/stock`, { rows })).status).toBe(404);
    const own = `/workspace/pieces/${eve.handle}/stock`;
    expect((await eve.send("PUT", own, { rows })).status).toBe(404);
    const sent = `/workspace/parcels/${theirs.id}/sent`;
    expect((await eve.send("POST", sent, { carrier: "Post" })).status).toBe(404);
    expect(pluggie.prices.get(mo.sku)).toBe(5000);
    expect(pluggie.free(mo.sku)).toBe(2);

    const bench = (await eve.get("/workspace")).body;
    expect(bench.products.map((p: { handle: string }) => p.handle)).toEqual([eve.handle]);
    expect(bench.parcels).toHaveLength(1);
    expect(bench.earnings).toMatchObject({ sales: 5000, fee: 400, earned: 4600, toPack: 1 });

    expect((await mo.send("POST", sent, { carrier: "Post", tracking: "T1" })).status).toBe(200);
    expect((await mo.send("POST", sent, { carrier: "Post" })).status).toBe(409);
    const order = (await ada.get(`/orders/${paid.number}`)).body;
    expect(order.status).toBe("paid");
    expect(order.parcels.map((p: { status: string }) => p.status).sort()).toEqual([
      "packing",
      "shipped",
    ]);
  });

  it("is closed to shoppers and guests", async () => {
    const { browser } = openShop();
    expect((await browser().get("/workspace")).status).toBe(401);
    const ada = browser();
    await ada.signUp("Ada");
    expect((await ada.get("/workspace")).status).toBe(403);
    await ada.send("POST", "/sign-out");
    await ada.send("POST", "/demo", { as: "shopper" });
    expect((await ada.get("/workspace")).status).toBe(403);
  });
});

describe("the demo", () => {
  it("gives each visitor rows of their own, on both sides of the counter", async () => {
    const { browser } = openShop();
    const [one, two] = [browser(), browser()];
    for (const b of [one, two]) await b.send("POST", "/demo", { as: "maker" });
    const [a, b] = [(await one.get("/workspace")).body, (await two.get("/workspace")).body];
    expect(a.parcels.length).toBeGreaterThan(2);
    const ids = new Set(a.parcels.map((p: { id: string }) => p.id));
    expect(b.parcels.some((p: { id: string }) => ids.has(p.id))).toBe(false);
    await one.send("POST", "/demo", { as: "shopper" });
    expect((await one.get("/orders")).body).toHaveLength(2);
    await one.add("harbour-mug-moss");
    const paid = (await one.pay()).body;
    await one.send("POST", "/demo", { as: "maker" });
    const bench = (await one.get("/workspace")).body;
    expect(bench.parcels.some((p: { number: string }) => p.number === paid.number)).toBe(true);
  });

  it("never uses up a maker's stock or reaches a real maker", async () => {
    const { browser, maker, approve, pluggie } = openShop();
    const mo = await maker("Mo", "Salt and Fern");
    approve("salt-and-fern");
    const demo = browser();
    await demo.send("POST", "/demo", { as: "shopper" });
    await demo.add(mo.sku, 3);
    expect((await demo.pay()).status).toBe(200);
    expect(pluggie.free(mo.sku)).toBe(3);
    expect((await mo.get("/workspace")).body.parcels).toEqual([]);
  });

  it("limits what a sample maker may change", async () => {
    const { browser } = openShop();
    const b = browser();
    await b.send("POST", "/demo", { as: "maker" });
    const piece = "/workspace/pieces/harbour-mug";
    const { variants } = (await b.get(piece)).body;
    const [v] = variants;
    const set = (price: number, stock: number) =>
      b.send("PUT", `${piece}/stock`, { rows: [{ sku: v.code, price, stock }] });
    expect((await set(100, 5)).status).toBe(422);
    expect((await set(v.price, 0)).status).toBe(422);
    expect((await set(v.price + 100, 5)).body.variants).toContainEqual({
      ...v,
      price: v.price + 100,
      available: 5,
    });
    expect((await b.send("DELETE", piece)).status).toBe(403);
    expect((await b.send("PUT", "/workspace/shop", { tagline: "x", about: "x", city: "x" })).status).toBe(403);
    expect((await b.send("DELETE", "/account")).status).toBe(403);
  });

  it("is put back by the hourly tidy, which leaves accounts alone", async () => {
    const { browser, pluggie } = openShop();
    const mcp = createMcp("https://pluggie.invalid", "t", pluggie.fetchFn);
    const maker = browser();
    await maker.send("POST", "/demo", { as: "maker" });
    const { variants } = (await maker.get("/workspace/pieces/harbour-mug")).body;
    const [v] = variants;
    const rows = [{ sku: v.code, price: v.price - 100, stock: 2 }];
    await maker.send("PUT", "/workspace/pieces/harbour-mug/stock", { rows });
    const guest = browser();
    await guest.add("harbour-mug-moss");
    const ada = browser();
    await ada.signUp("Ada");
    await ada.add("harbour-mug-moss");

    await tidy(mcp, Date.now());
    expect(pluggie.prices.get(v.code)).toBe(v.price);
    expect(pluggie.free(v.code)).toBe(v.available);
    expect(pluggie.rows("orders")).toHaveLength(6);
    await tidy(mcp, Date.now() + 2 * DAY);
    expect(pluggie.rows("orders")).toEqual([]);
    expect(pluggie.rows("parcels")).toEqual([]);
    expect(pluggie.rows("carts")).toHaveLength(2);
    await tidy(mcp, Date.now() + 9 * DAY);
    expect(pluggie.rows("carts")).toHaveLength(1);
    expect((await ada.get("/me")).body.cart).toHaveLength(1);
  });
});

it("reminds people with an account about a full cart, once", async () => {
  const { browser, pluggie } = openShop();
  const mcp = createMcp("https://pluggie.invalid", "t", pluggie.fetchFn);
  const ada = browser();
  await ada.signUp("Ada");
  for (const b of [ada, browser()]) await b.add("harbour-mug-moss");
  const later = Date.now() + 2 * 3_600_000;
  expect(await remindAbandonedCarts(mcp, Date.now())).toBe(0);
  expect(await remindAbandonedCarts(mcp, later)).toBe(1);
  expect(await remindAbandonedCarts(mcp, later)).toBe(0);
});
