import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_PERMISSIONS, can, STAFF_ROLES } from "../src/staff.ts";
import { openShop } from "./visit.ts";

let shop: ReturnType<typeof openShop>;
beforeEach(() => {
  shop = openShop();
});
afterEach(() => vi.unstubAllGlobals());

type Browser = ReturnType<ReturnType<typeof openShop>["browser"]>;
type Part = "shopper" | "maker" | "support" | "manager" | "finance";
const key = (): string => crypto.randomUUID();
const enter = async (b: Browser, as: Part) => {
  const answer = await b.send("POST", "/demo", { as });
  expect(answer.status).toBe(200);
  return answer.body;
};
const staff = async (as: Part) => {
  const b = shop.browser();
  await enter(b, as);
  return b;
};
/** The first order of the list that fits. */
const pick = async (b: Browser, fits: (o: { status: string; total: number; makers: string[] }) => boolean) => {
  const { orders } = (await b.get("/staff/orders")).body;
  return `/staff/orders/${orders.find(fits).number}`;
};
const small = (o: { status: string; total: number }) => o.status === "paid" && o.total < 10_000;
const big = (o: { status: string; total: number }) => o.status === "paid" && o.total > 10_000;
const paid = () => [...shop.pluggie.payments.values()].reduce((n, p) => n + p.refunded, 0);

describe("who may enter", () => {
  it("refuses everybody without a staff role", async () => {
    const stranger = shop.browser();
    expect((await stranger.get("/staff/orders")).status).toBe(401);
    for (const as of ["shopper", "maker"] as const)
      expect((await (await staff(as)).get("/staff/orders")).status).toBe(401);
    const person = shop.browser();
    await person.signUp("Ada");
    expect((await person.get("/staff/orders")).status).toBe(403);
    expect((await person.get("/me")).body.staff).toBeNull();
  });

  it("cannot be reached by signing up with a role", async () => {
    const b = shop.browser();
    await b.send("POST", "/sign-up", {
      name: "Eve",
      email: "eve@example.test",
      password: "Eve-long-enough",
      role: "manager",
      kind: "demo-manager",
    });
    expect((await b.get("/staff/orders")).status).toBe(403);
    expect(shop.pluggie.rows("staff")).toEqual([]);
  });

  it("lets a row in the staff list in, and shows that person real orders only", async () => {
    await staff("manager");
    const buyer = shop.browser();
    await buyer.signUp("Buyer");
    await buyer.add("harbour-mug-oat");
    const { number } = (await buyer.pay()).body;
    const person = shop.browser();
    const me = await person.signUp("Mona");
    expect(me.status).toBe(200);
    const id = shop.pluggie.userId("mona@example.test");
    shop.pluggie.add("staff", { user: id, name: "Mona", role: "manager" });
    expect((await person.get("/me")).body.staff.role).toBe("manager");
    const { orders } = (await person.get("/staff/orders")).body;
    expect(orders.map((o: { number: string }) => o.number)).toEqual([number]);
  });

  it("does not let demo staff shop or keep a workshop", async () => {
    const b = await staff("support");
    expect((await b.add("harbour-mug-oat")).status).toBe(403);
    expect((await b.get("/workspace")).status).toBe(403);
    expect((await b.get("/orders")).status).toBe(403);
  });
});

describe("what each role may do", () => {
  it("follows one table on the server", async () => {
    const reason = "The buyer asked for it";
    const calls = [
      ["orders.read", "GET", "", undefined],
      ["orders.note", "POST", "/notes", { text: "Rang the buyer" }],
      ["orders.refund", "POST", "/refunds", { part: "shipping", reason }],
      ["orders.cancel", "POST", "/cancel", { reason }],
    ] as const;
    for (const role of STAFF_ROLES) {
      const b = await staff(role);
      const order = await pick(b, small);
      expect((await b.get("/me")).body.staff.may).toEqual(
        ALL_PERMISSIONS.filter((p) => can(role, p)),
      );
      for (const [permission, method, path, body] of calls) {
        const sent = body && "reason" in body ? { ...body, key: key() } : body;
        const { status } = await b.send(method, order + path, sent);
        expect([role, permission, status]).toEqual([role, permission, can(role, permission) ? 200 : 403]);
      }
      const { orders } = (await b.get("/staff/orders")).body;
      let waiting = "";
      let number = "";
      for (const o of orders) {
        const { refunds } = (await b.get(`/staff/orders/${o.number}`)).body;
        const found = refunds.find((r: { status: string }) => r.status === "waiting");
        if (found) [waiting, number] = [found.id, o.number];
      }
      const { status } = await b.send("POST", `/staff/orders/${number}/refunds/${waiting}/decision`, {
        approve: true,
      });
      expect([role, status]).toEqual([role, can(role, "refunds.decide") ? 200 : 403]);
    }
  });
});

describe("one visit's sample data", () => {
  it("is private to that visit, and real orders stay out of it", async () => {
    const buyer = shop.browser();
    await buyer.signUp("Buyer");
    await buyer.add("harbour-mug-oat");
    const real = (await buyer.pay()).body.number;
    const [one, two] = [await staff("manager"), await staff("manager")];
    const theirs = await pick(two, small);
    for (const path of [`/staff/orders/${real}`, theirs]) {
      expect((await one.get(path)).status).toBe(404);
      const body = { reason: "Trying my luck", key: key() };
      expect((await one.send("POST", `${path}/cancel`, body)).status).toBe(404);
      expect((await one.send("POST", `${path}/refunds`, { ...body, part: "all" })).status).toBe(404);
      expect((await one.send("POST", `${path}/notes`, { text: "Hello" })).status).toBe(404);
    }
    const numbers = (await one.get("/staff/orders")).body.orders.map((o: { number: string }) => o.number);
    expect(numbers).not.toContain(real);
    expect(paid()).toBe(0);
  });

  it("is written once, whichever roles the visitor tries", async () => {
    const b = await staff("support");
    const before = shop.pluggie.rows("orders").length;
    await enter(b, "manager");
    await enter(b, "shopper");
    await enter(b, "finance");
    expect(shop.pluggie.rows("orders")).toHaveLength(before);
    expect(before).toBeGreaterThan(25);
  });
});

describe("refunds", () => {
  it("gives part of the money back once, however often it is sent", async () => {
    const b = await staff("support");
    const order = await pick(b, small);
    const { order: o } = (await b.get(order)).body;
    const body = { part: o.parcels[0].id, amount: 500, reason: "One piece was chipped", key: key() };
    for (let i = 0; i < 2; i++) {
      const { status, body: after } = await b.send("POST", `${order}/refunds`, body);
      expect(status).toBe(200);
      expect(after.payment.refunded).toBe(500);
      expect(after.refunds).toHaveLength(1);
    }
    expect(paid()).toBe(500);
  });

  it("never gives back more than was paid", async () => {
    const b = await staff("manager");
    const order = await pick(b, small);
    const { order: o } = (await b.get(order)).body;
    const ask = (part: string, amount?: number) =>
      b.send("POST", `${order}/refunds`, { part, ...(amount ? { amount } : {}), reason: "Checking the limit", key: key() });
    expect((await ask(o.parcels[0].id, o.parcels[0].subtotal + 1)).status).toBe(422);
    expect((await ask("all")).status).toBe(200);
    expect((await ask("all")).status).toBe(409);
    expect(paid()).toBe(o.total);
  });

  it("asks for a reason", async () => {
    const b = await staff("manager");
    const order = await pick(b, small);
    expect((await b.send("POST", `${order}/refunds`, { part: "all", reason: " ", key: key() })).status).toBe(422);
  });

  it("above support's limit waits for a manager, also when split into small ones", async () => {
    const b = await staff("support");
    const order = await pick(b, big);
    const { order: o } = (await b.get(order)).body;
    const large = o.parcels.find((p: { subtotal: number }) => p.subtotal > 10_000);
    const ask = (amount: number) =>
      b.send("POST", `${order}/refunds`, { part: large.id, amount, reason: "Arrived damaged", key: key() });
    expect((await ask(9_000)).body.payment.refunded).toBe(9_000);
    const waits = (await ask(1_500)).body;
    expect(waits.payment.refunded).toBe(9_000);
    const { id } = waits.refunds.find((r: { status: string }) => r.status === "waiting");
    expect(paid()).toBe(9_000);

    await enter(b, "manager");
    const decided = await b.send("POST", `${order}/refunds/${id}/decision`, { approve: true });
    expect(decided.body.payment.refunded).toBe(10_500);
    expect(paid()).toBe(10_500);
    const again = await b.send("POST", `${order}/refunds/${id}/decision`, { approve: true });
    expect(again.status).toBe(409);
    expect(paid()).toBe(10_500);
  });

  it("shows on the buyer's order and in the maker's earnings", async () => {
    const b = await staff("shopper");
    await b.add("harbour-mug-oat", 2);
    const { number } = (await b.pay()).body;
    await enter(b, "maker");
    const before = (await b.get("/workspace")).body.earnings;
    await enter(b, "support");
    const { order } = (await b.get(`/staff/orders/${number}`)).body;
    await b.send("POST", `/staff/orders/${number}/notes`, { text: "Secret staff note" });
    const body = { part: order.parcels[0].id, amount: 2800, reason: "One mug was chipped", key: key() };
    expect((await b.send("POST", `/staff/orders/${number}/refunds`, body)).status).toBe(200);

    await enter(b, "shopper");
    const seen = (await b.get(`/orders/${number}`)).body;
    expect(seen.refunded).toBe(2800);
    expect(JSON.stringify(seen)).not.toContain("Secret staff note");
    await enter(b, "maker");
    const work = (await b.get("/workspace")).body;
    expect(work.earnings.refunded - before.refunded).toBe(2800);
    expect(JSON.stringify(work)).not.toContain("Secret staff note");
  });
});

describe("cancelling", () => {
  it("stops an unsent order, returns the pieces and gives everything back", async () => {
    const buyer = shop.browser();
    await buyer.signUp("Buyer");
    const free = shop.pluggie.free("harbour-mug-oat");
    await buyer.add("harbour-mug-oat", 2);
    const { number, total } = (await buyer.pay()).body;
    expect(shop.pluggie.free("harbour-mug-oat")).toBe(free - 2);
    const person = shop.browser();
    await person.signUp("Mona");
    shop.pluggie.add("staff", { user: shop.pluggie.userId("mona@example.test"), name: "Mona", role: "manager" });
    const body = { reason: "Bought by mistake", key: key() };
    for (let i = 0; i < 2; i++)
      expect((await person.send("POST", `/staff/orders/${number}/cancel`, body)).body.order.status).toBe("cancelled");
    expect(paid()).toBe(total);
    expect(shop.pluggie.free("harbour-mug-oat")).toBe(free);
    expect((await buyer.get(`/orders/${number}`)).body.status).toBe("cancelled");
  });

  it("refuses once a parcel has left", async () => {
    const b = await staff("manager");
    const order = await pick(b, (o) => o.status === "shipped");
    const { status } = await b.send("POST", `${order}/cancel`, { reason: "Too late", key: key() });
    expect(status).toBe(409);
    expect(paid()).toBe(0);
  });

  it("stops the maker from sending the parcel", async () => {
    const b = await staff("maker");
    const { parcels } = (await b.get("/workspace")).body;
    const parcel = parcels.find((p: { status: string }) => p.status === "packing");
    await enter(b, "manager");
    const body = { reason: "Buyer changed their mind", key: key() };
    expect((await b.send("POST", `/staff/orders/${parcel.number}/cancel`, body)).status).toBe(200);
    await enter(b, "maker");
    const sent = await b.send("POST", `/workspace/parcels/${parcel.id}/sent`, { carrier: "Post", tracking: "ABC123" });
    expect(sent.status).toBe(409);
  });
});
