import { afterEach, describe, expect, it, vi } from "vitest";
import { ADDRESS, openShop } from "./visit.ts";

afterEach(() => vi.unstubAllGlobals());
const MUG = "harbour-mug-moss";
const TOTE = "market-tote-indigo";

describe("cart", () => {
  it("belongs to a guest, and joins the account's own cart on signing in", async () => {
    const { browser, pluggie } = openShop();
    const first = browser();
    await first.signUp("Ada");
    await first.add(TOTE);
    const second = browser();
    await second.add(MUG, 2);
    await second.send("PUT", "/wishlist/hearth-throw", { on: true });
    const signedIn = await second.send("POST", "/sign-in", {
      email: "ada@example.test",
      password: "Ada-long-enough",
    });
    expect(signedIn.body.cart).toEqual([
      { sku: TOTE, qty: 1 },
      { sku: MUG, qty: 2 },
    ]);
    expect(signedIn.body.wishes).toEqual(["hearth-throw"]);
    expect(pluggie.rows("carts")).toHaveLength(1);
  });

  it("changes and removes lines, and refuses what is not on sale", async () => {
    const b = openShop().browser();
    await b.add(MUG);
    expect((await b.send("PUT", "/cart", { sku: MUG, qty: 3 })).body.lines[0].qty).toBe(3);
    expect((await b.send("PUT", "/cart", { sku: MUG, qty: 0 })).body).toMatchObject({
      lines: [],
      total: 0,
    });
    await b.add(TOTE);
    expect((await b.get("/cart")).body.lines[0].image).toBe("/art/market-tote/indigo.webp");
    expect((await b.add("no-such-thing")).status).toBe(404);
    expect((await b.add(MUG, 1000)).status).toBe(422);
  });
});

describe("checkout", () => {
  it("needs an account", async () => {
    const b = openShop().browser();
    await b.add(MUG);
    expect((await b.pay()).status).toBe(401);
  });

  it("takes one payment, one parcel for each maker, and the stock", async () => {
    const { browser, pluggie } = openShop();
    const b = browser();
    await b.signUp("Ada");
    await b.add(MUG, 2);
    await b.add(TOTE);
    const before = pluggie.free(MUG);
    const cart = (await b.get("/cart")).body;
    const paid = await b.pay();
    expect(paid.status).toBe(200);
    expect(paid.body).toMatchObject({ status: "paid", total: cart.total });
    expect(new Set(paid.body.parcels.map((p: { vendor: string }) => p.vendor)).size).toBe(2);
    expect(pluggie.free(MUG)).toBe(before - 2);
    expect([...pluggie.payments.values()].map((p) => p.amount)).toEqual([cart.total]);
    expect((await b.get("/me")).body.cart).toEqual([]);
    expect(pluggie.messages).toHaveLength(1);
  });

  it("places one order when the button is pressed twice", async () => {
    const { browser, pluggie } = openShop();
    const b = browser();
    await b.signUp("Ada");
    await b.add(MUG);
    const key = crypto.randomUUID();
    const first = await b.pay("fake:ok", key);
    const second = await b.pay("fake:ok", key);
    expect(second.body.number).toBe(first.body.number);
    expect(pluggie.rows("orders")).toHaveLength(1);
    expect(pluggie.payments.size).toBe(1);
  });

  it.each([
    ["fake:decline", /declined/],
    ["fake:3ds", /bank did not confirm/],
  ])("keeps the cart and the stock when %s fails", async (card, sentence) => {
    const { browser, pluggie } = openShop();
    const b = browser();
    await b.signUp("Ada");
    await b.add(MUG);
    const before = pluggie.free(MUG);
    const answer = await b.pay(card);
    expect(answer.status).toBe(402);
    expect(answer.body.error).toMatch(sentence);
    expect(pluggie.free(MUG)).toBe(before);
    expect((await b.get("/me")).body.cart).toEqual([{ sku: MUG, qty: 1 }]);
    expect((await b.pay()).status).toBe(200);
  });

  it("gives the money and the stock back when the order cannot be written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { browser, pluggie } = openShop();
    const b = browser();
    await b.signUp("Ada");
    await b.add(MUG);
    const before = pluggie.free(MUG);
    pluggie.broken.add("transact");
    const answer = await b.pay();
    expect(answer.status).toBe(503);
    expect(answer.body.error).not.toMatch(/E_|transact/);
    expect([...pluggie.payments.values()].every((p) => p.refunded)).toBe(true);
    expect(pluggie.free(MUG)).toBe(before);
    expect(pluggie.rows("orders")[0]?.data.status).toBe("cancelled");
  });

  it("refuses more than there is", async () => {
    const { browser, maker, approve } = openShop();
    const m = await maker("Mo", "Salt and Fern");
    approve("salt-and-fern");
    const b = browser();
    await b.signUp("Ada");
    await b.add(m.sku, 4);
    const answer = await b.pay();
    expect(answer.status).toBe(409);
    expect(answer.body.error).toMatch(/Only 3 of/);
  });
});

describe("orders", () => {
  it("are visible to the shopper who placed them and nobody else", async () => {
    const { browser } = openShop();
    const ada = browser();
    await ada.signUp("Ada");
    await ada.add(MUG);
    const { number, parcels } = (await ada.pay()).body;
    const eve = browser();
    await eve.signUp("Eve");
    expect((await eve.get(`/orders/${number}`)).status).toBe(404);
    expect((await eve.get("/orders")).body).toEqual([]);
    const arrived = `/orders/${number}/parcels/${parcels[0].id}/arrived`;
    expect((await eve.send("POST", arrived)).status).toBe(404);
    expect((await browser().get(`/orders/${number}`)).status).toBe(401);
    expect((await ada.get(`/orders/${number}`)).body.shipTo).toEqual(ADDRESS);
    expect((await ada.send("POST", arrived)).status).toBe(409);
  });
});

describe("addresses", () => {
  it("stay with their owner, and one is always the default", async () => {
    const { browser } = openShop();
    const ada = browser();
    await ada.signUp("Ada");
    const [first] = (await ada.send("POST", "/addresses", ADDRESS)).body;
    const both = (await ada.send("POST", "/addresses", { ...ADDRESS, address: "2 Example Street" }))
      .body;
    const second = both.find((a: { id: string }) => a.id !== first.id);
    const eve = browser();
    await eve.signUp("Eve");
    expect((await eve.send("DELETE", `/addresses/${first.id}`)).status).toBe(404);
    expect((await eve.send("POST", `/addresses/${second.id}/default`)).status).toBe(404);
    const left = (await ada.send("DELETE", `/addresses/${first.id}`)).body;
    expect(left).toMatchObject([{ id: second.id, isDefault: true }]);
  });
});

describe("reviews", () => {
  const review = { handle: "harbour-mug", rating: 5, title: "Good in the hand", body: "" };

  it("come only from people who bought the piece, once", async () => {
    const { browser } = openShop();
    const ada = browser();
    await ada.signUp("Ada");
    expect((await ada.send("POST", "/reviews", review)).status).toBe(403);
    await ada.add(MUG);
    await ada.pay();
    expect((await ada.send("POST", "/reviews", review)).status).toBe(200);
    expect((await ada.send("POST", "/reviews", review)).status).toBe(409);
    const seen = (await browser().get("/products/harbour-mug")).body;
    expect(seen.reviews).toMatchObject([{ title: review.title, name: "Ada", mine: false }]);
    expect(seen.reviews[0]).not.toHaveProperty("customer");
    expect(seen.rating).toEqual({ average: 5, count: 1 });
  });

  it("from a demo visit are seen by that visitor alone", async () => {
    const { browser } = openShop();
    const demo = browser();
    await demo.send("POST", "/demo", { as: "shopper" });
    expect((await demo.send("POST", "/reviews", review)).status).toBe(200);
    expect((await demo.get("/products/harbour-mug")).body.reviews).toHaveLength(1);
    expect((await browser().get("/products/harbour-mug")).body.reviews).toEqual([]);
  });
});
