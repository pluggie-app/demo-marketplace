import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DisputeRow } from "../src/dispute-list.ts";
import { openShop } from "./visit.ts";

let shop: ReturnType<typeof openShop>;
beforeEach(() => {
  shop = openShop();
});
afterEach(() => vi.unstubAllGlobals());

type Browser = ReturnType<ReturnType<typeof openShop>["browser"]>;
const key = (): string => crypto.randomUUID();
const enter = async (b: Browser, as: string) =>
  expect((await b.send("POST", "/demo", { as })).status).toBe(200);
const demo = async (as: string) => {
  const b = shop.browser();
  await enter(b, as);
  return b;
};
const queueOf = async (b: Browser): Promise<DisputeRow[]> =>
  (await b.get("/staff/disputes")).body.disputes;
const refunded = () => [...shop.pluggie.payments.values()].reduce((n, p) => n + p.refunded, 0);

/** A demo visitor's own order from the sample workshop, with a dispute the buyer opened. */
async function disputed(b: Browser, qty: number) {
  await enter(b, "shopper");
  await b.add("harbour-mug-oat", qty);
  const { number } = (await b.pay()).body;
  const { parcels } = (await b.get(`/orders/${number}`)).body;
  const report = { parcel: parcels[0].id, problem: "damaged", text: "A mug is chipped" };
  const opened = await b.send("POST", `/orders/${number}/disputes`, report);
  expect(opened.status).toBe(200);
  return {
    number,
    report,
    total: parcels[0].subtotal,
    at: `/staff/disputes/${opened.body[0].ref}`,
    ref: opened.body[0].ref,
  };
}

describe("who may work on a dispute", () => {
  it("refuses finance, shoppers and strangers, on every address", async () => {
    const b = await demo("support");
    const [first] = await queueOf(b);
    const at = `/staff/disputes/${first?.ref}`;
    const tries: [string, string, object?][] = [
      ["GET", "/staff/disputes"],
      ["GET", at],
      [
        "POST",
        `/staff/orders/${first?.number}/disputes`,
        { parcel: "x", problem: "late", text: "Too late" },
      ],
      ["POST", `${at}/messages`, { text: "Hello there", waitFor: "buyer" }],
      ["POST", `${at}/owner`, { mine: true }],
      ["POST", `${at}/outcome`, { outcome: "none", reason: "No reason", key: key() }],
    ];
    const before = JSON.stringify([
      shop.pluggie.rows("disputes"),
      shop.pluggie.rows("dispute_messages"),
    ]);
    for (const [as, status] of [
      ["finance", 403],
      ["shopper", 401],
      ["maker", 401],
    ] as const) {
      await enter(b, as);
      for (const [method, path, body] of tries)
        expect([
          as,
          path,
          (await (method === "GET" ? b.get(path) : b.send(method, path, body))).status,
        ]).toEqual([as, path, status]);
    }
    for (const [method, path, body] of tries) {
      const stranger = shop.browser();
      expect(
        (await (method === "GET" ? stranger.get(path) : stranger.send(method, path, body))).status,
      ).toBe(401);
    }
    expect(
      JSON.stringify([shop.pluggie.rows("disputes"), shop.pluggie.rows("dispute_messages")]),
    ).toBe(before);
  });

  it("keeps each visit's disputes to itself, and real ones away from the demo", async () => {
    const real = shop.browser();
    await real.signUp("Rita");
    await real.add("harbour-mug-oat");
    const { number } = (await real.pay()).body;
    const { parcels } = (await real.get(`/orders/${number}`)).body;
    const [{ ref }] = (
      await real.send("POST", `/orders/${number}/disputes`, {
        parcel: parcels[0].id,
        problem: "late",
        text: "Where is it?",
      })
    ).body;

    const one = await demo("manager");
    const other = await demo("manager");
    const theirs = (await queueOf(other))[0]?.ref;
    for (const hidden of [ref, theirs]) {
      expect((await queueOf(one)).map((d) => d.ref)).not.toContain(hidden);
      expect((await one.get(`/staff/disputes/${hidden}`)).status).toBe(404);
      const write = { text: "Let me in", waitFor: "nobody" };
      expect((await one.send("POST", `/staff/disputes/${hidden}/messages`, write)).status).toBe(
        404,
      );
      const end = { outcome: "refund", reason: "Let me in", key: key() };
      expect((await one.send("POST", `/staff/disputes/${hidden}/outcome`, end)).status).toBe(404);
    }
    await enter(one, "maker");
    expect(JSON.stringify((await one.get("/workspace")).body.disputes)).not.toContain(ref);
    expect(
      (await one.send("POST", `/workspace/disputes/${ref}/messages`, { text: "Let me in" })).status,
    ).toBe(404);
    await enter(one, "shopper");
    expect(
      (await one.send("POST", `/disputes/${ref}/messages`, { text: "Let me in" })).status,
    ).toBe(404);
    expect(
      (
        await one.send("POST", `/orders/${number}/disputes`, {
          parcel: parcels[0].id,
          problem: "late",
          text: "Mine now",
        })
      ).status,
    ).toBe(404);
    expect(refunded()).toBe(0);
  });
});

describe("a dispute from start to end", () => {
  it("is one thread for the buyer, the maker and the staff", async () => {
    const b = shop.browser();
    const { number, report, at, ref } = await disputed(b, 1);
    expect((await b.send("POST", `/orders/${number}/disputes`, report)).status).toBe(409);

    await enter(b, "support");
    expect((await b.send("POST", `${at}/owner`, { mine: true })).body.dispute.owner).toBe(
      "Sample support agent",
    );
    const asked = await b.send("POST", `${at}/messages`, {
      text: "Can you repair it?",
      waitFor: "maker",
    });
    expect(asked.body.dispute.status).toBe("waiting_maker");

    await enter(b, "maker");
    const mine = (await b.get("/workspace")).body.disputes.find(
      (d: { ref: string }) => d.ref === ref,
    );
    expect(mine.messages.map((m: { text: string }) => m.text)).toEqual([
      "A mug is chipped",
      "Can you repair it?",
    ]);
    expect(
      (await b.send("POST", `/workspace/disputes/${ref}/messages`, { text: "Sadly not" })).status,
    ).toBe(200);

    await enter(b, "support");
    const file = (await b.get(at)).body;
    expect(file.dispute.status).toBe("open");
    const none = { outcome: "none", reason: "Settled between you", key: key() };
    expect((await b.send("POST", `${at}/outcome`, none)).body.dispute.status).toBe("closed");
    expect(refunded()).toBe(0);

    await enter(b, "shopper");
    const [seen] = (await b.get(`/orders/${number}`)).body.disputes;
    expect(seen).toMatchObject({ status: "closed", outcome: "none" });
    expect(seen.messages.at(-1).text).toBe("Settled between you");
    expect((await b.send("POST", `/disputes/${ref}/messages`, { text: "But wait" })).status).toBe(
      409,
    );
  });

  it("pays a part back once, however often it is sent", async () => {
    const b = shop.browser();
    const { at, number } = await disputed(b, 2);
    await enter(b, "support");
    const end = { outcome: "part", amount: 1000, reason: "Keeps the mug", key: key() };
    expect(
      (await b.send("POST", `${at}/outcome`, { ...end, amount: 9_999_999 })).status,
    ).toBeGreaterThanOrEqual(400);
    expect((await b.send("POST", `${at}/outcome`, end)).body.dispute).toMatchObject({
      status: "closed",
      outcome: "part",
    });
    expect((await b.send("POST", `${at}/outcome`, end)).status).toBe(200);
    expect((await b.send("POST", `${at}/outcome`, { ...end, key: key() })).status).toBe(409);
    expect(refunded()).toBe(1000);
    await enter(b, "shopper");
    expect((await b.get(`/orders/${number}`)).body.refunded).toBe(1000);
  });

  it("puts returned pieces back on the sample maker's shelf, not on the shared one", async () => {
    const b = shop.browser();
    const { at } = await disputed(b, 2);
    const stock = JSON.stringify((await b.get("/products/harbour-mug")).body.variants);
    await enter(b, "support");
    const end = { outcome: "return", reason: "Send it back please", key: key() };
    expect((await b.send("POST", `${at}/outcome`, end)).body.dispute.status).toBe("closed");
    await enter(b, "maker");
    expect((await b.get("/workspace")).body.returned["harbour-mug"]).toBe(2);
    expect(JSON.stringify((await b.get("/products/harbour-mug")).body.variants)).toBe(stock);
  });

  it("above support's limit waits for a manager; a no opens it again, a yes closes it", async () => {
    const b = shop.browser();
    const { at, number, total } = await disputed(b, 5);
    expect(total).toBeGreaterThan(10_000);
    const end = () =>
      b.send("POST", `${at}/outcome`, { outcome: "refund", reason: "All broken", key: key() });
    await enter(b, "support");
    const waits = (await end()).body;
    expect(waits.dispute).toMatchObject({ toApprove: true, status: "open" });
    expect((await end()).status).toBe(409);
    const decide = async (id: string, body: object) =>
      b.send("POST", `/staff/orders/${number}/refunds/${id}/decision`, body);
    expect((await decide(waits.refund.id, { approve: true })).status).toBe(403);
    expect(refunded()).toBe(0);

    await enter(b, "manager");
    expect(
      (await decide(waits.refund.id, { approve: false, reason: "Ask for a photo" })).status,
    ).toBe(200);
    expect((await b.get(at)).body.dispute).toMatchObject({
      toApprove: false,
      status: "open",
      outcome: null,
    });

    await enter(b, "support");
    const second = (await end()).body;
    await enter(b, "manager");
    expect((await decide(second.refund.id, { approve: true })).status).toBe(200);
    expect((await b.get(at)).body.dispute).toMatchObject({ status: "closed", outcome: "refund" });
    expect(refunded()).toBe(total);
  });

  it("can be opened by staff from an order, and every step is written down", async () => {
    const b = await demo("support");
    const { orders } = (await b.get("/staff/orders")).body;
    const taken = new Set((await queueOf(b)).map((d) => d.number));
    const order = orders.find(
      (o: { number: string; status: string }) => o.status === "paid" && !taken.has(o.number),
    );
    const file = (await b.get(`/staff/orders/${order.number}`)).body;
    const opened = await b.send("POST", `/staff/orders/${order.number}/disputes`, {
      parcel: file.order.parcels[0].id,
      problem: "late",
      text: "The buyer called us",
    });
    expect(opened.status).toBe(200);
    expect((await b.get(`/staff/orders/${order.number}`)).body.disputes).toHaveLength(1);
    const log = shop.pluggie.rows("staff_log").filter((l) => l.data.subject === opened.body.ref);
    expect(log.map((l) => l.data.action)).toEqual(["dispute.open"]);
  });

  it("works for real accounts, and returned pieces go back on sale", async () => {
    const buyer = shop.browser();
    await buyer.signUp("Rita");
    const stock = () => shop.pluggie.free("harbour-mug-oat");
    await buyer.add("harbour-mug-oat", 2);
    const { number } = (await buyer.pay()).body;
    const { parcels } = (await buyer.get(`/orders/${number}`)).body;
    const [{ ref }] = (
      await buyer.send("POST", `/orders/${number}/disputes`, {
        parcel: parcels[0].id,
        problem: "different",
        text: "Wrong green",
      })
    ).body;
    const person = shop.browser();
    await person.signUp("Mona");
    shop.pluggie.add("staff", {
      user: shop.pluggie.userId("mona@example.test"),
      name: "Mona",
      role: "manager",
    });
    const before = stock();
    const end = { outcome: "return", reason: "Send it back", key: key() };
    expect(
      (await person.send("POST", `/staff/disputes/${ref}/outcome`, end)).body.dispute.status,
    ).toBe("closed");
    await Promise.all(shop.later);
    expect(stock()).toBe(before + 2);
  });
});
