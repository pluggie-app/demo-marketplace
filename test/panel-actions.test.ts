import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answer } from "../functions/staff-action.ts";
import { panelKey } from "../src/staff-function.ts";
import { ENV, openShop, ORIGIN } from "./visit.ts";

/** Every press goes the whole way: the Function, the Worker, the shop's own operations. */

let shop: ReturnType<typeof openShop>;
beforeEach(() => {
  shop = openShop();
});
afterEach(() => vi.unstubAllGlobals());

const PERSON = { id: "p1", email: "sam@example.test" };
interface Button {
  input?: Record<string, unknown>;
  reason?: string;
  run?: string;
}
async function press(button: string, id: string, { run, ...rest }: Button = {}) {
  const [collection, action] = button.split(".");
  const send: typeof fetch = (url, init) =>
    shop.raw(new URL(String(url)).pathname, init as RequestInit);
  const res = await answer(
    new Request("https://functions.test/", {
      method: "POST",
      headers: {
        "x-pluggie-event": "panel.action",
        "x-pluggie-delivery-id": run ?? crypto.randomUUID(),
      },
      body: JSON.stringify({
        event: "panel.action",
        action,
        collection,
        // A record that lies: nothing in it may be believed.
        record: { id, data: { total: 1, refunded: 0, customer: "somebody" } },
        person: PERSON,
        revision: "1",
        ...rest,
      }),
    }),
    {
      STAFF_ACTION_URL: `${ORIGIN}/panel/action`,
      STAFF_ACTION_KEY: await panelKey(ENV.JOB_SECRET),
    },
    send,
  );
  const body = (await res.json()) as { message?: string; error?: string };
  return { status: res.status, said: body.message ?? body.error ?? "" };
}

const one = (collection: string, fits: (d: Record<string, unknown>) => boolean) => {
  const row = shop.pluggie.rows(collection).find((r) => fits(r.data));
  if (!row) throw new Error(`no such row in ${collection}`);
  return row;
};
const moved = () => [...shop.pluggie.payments.values()].reduce((n, p) => n + p.refunded, 0);
const log = () => shop.pluggie.rows("staff_log").at(-1)?.data;
const reason = "Arrived cracked";
const LINES: [string, number][] = [
  ["harbour-mug-moss", 2],
  ["hearth-throw-rust", 1],
];

/** A real person's order of more than $100, from two makers. */
async function realOrder() {
  const b = shop.browser();
  await b.signUp("Ada");
  for (const [sku, qty] of LINES) expect((await b.add(sku, qty)).status).toBe(200);
  await b.pay();
  return one("orders", (o) => !String(o.customer).startsWith("demo_"));
}

describe("who may call it", () => {
  it("refuses a call that is not from the panel, and a wrong key", async () => {
    const plain = await answer(new Request("https://functions.test/", { method: "POST" }), {});
    expect(plain.status).toBe(403);
    for (const key of ["", "wrong", ENV.JOB_SECRET]) {
      const headers = { "x-panel-key": key, "x-panel-run": crypto.randomUUID() };
      const res = await shop.raw("/panel/action", { method: "POST", headers, body: "{}" });
      expect(res.status).toBe(404);
    }
  });

  it("knows only its own buttons", async () => {
    const order = await realOrder();
    expect((await press("orders.pay", order.id)).status).toBe(404);
    expect((await press("staff.refund", order.id)).status).toBe(404);
  });

  it("says that it did not finish when the shop cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const headers = { "x-pluggie-event": "panel.action", "x-pluggie-delivery-id": "r" };
    const res = await answer(
      new Request("https://functions.test/", { method: "POST", headers, body: "{}" }),
      { STAFF_ACTION_URL: "https://x.test/", STAFF_ACTION_KEY: "k" },
      () => Promise.reject(new Error("gone")),
    );
    expect(res.status).toBe(500);
  });
});

describe("refunds", () => {
  it("gives back what was typed, in dollars, and shares it between the makers to the cent", async () => {
    const order = await realOrder();
    const done = await press("orders.refund", order.id, { input: { amount: 10.01 }, reason });
    expect(done).toEqual({ status: 200, said: `$10.01 refunded on order ${order.data.number}.` });
    expect(order.data.refunded).toBe(1001);
    expect(moved()).toBe(1001);
    const row = one("refunds", () => true).data;
    const parts = Object.values(row.split as Record<string, number>);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1001);
    expect(row.done_on).toMatch(/^\d{4}-/);
    expect(log()).toMatchObject({ actor: PERSON.email, role: "support", action: "refund.make" });
  });

  it("refuses more than is left, a third decimal and a missing reason", async () => {
    const order = await realOrder();
    const say = async (input: object, why = reason) =>
      (await press("orders.refundAny", order.id, { input: { ...input }, reason: why })).status;
    expect(await say({ amount: 99_999 })).toBeGreaterThanOrEqual(400);
    expect(await say({ amount: 1.005 })).toBe(422);
    expect(await say({ amount: -1 })).toBe(422);
    expect(await say({ amount: 1 }, "")).toBe(422);
    expect(moved()).toBe(0);
    expect(order.data.refunded ?? 0).toBe(0);
  });

  it("stops support at $100 for the whole order; a manager's button is not stopped", async () => {
    const order = await realOrder();
    const total = Number(order.data.total);
    expect(total).toBeGreaterThan(10_000);
    await press("orders.refund", order.id, { input: { amount: 60 }, reason });
    const second = await press("orders.refund", order.id, { input: { amount: 41 }, reason });
    expect(second.said).toMatch(/manager has to approve/);
    expect(moved()).toBe(6000);
    expect(order.data.refund_asked_at).toBeTypeOf("number");
    const waiting = one("refunds", (r) => r.status === "waiting");
    expect((await press("refunds.approve", waiting.id)).status).toBe(200);
    expect(moved()).toBe(10_100);
    expect((await press("refunds.approve", waiting.id)).status).toBe(409);
    await press("orders.refundAny", order.id, { reason });
    expect(moved()).toBe(total);
  });

  it("declines with a reason only", async () => {
    const order = await realOrder();
    await press("orders.refund", order.id, { reason });
    const waiting = one("refunds", (r) => r.status === "waiting");
    expect((await press("refunds.decline", waiting.id)).status).toBe(422);
    expect((await press("refunds.decline", waiting.id, { reason })).status).toBe(200);
    expect(waiting.data.status).toBe("declined");
    expect(moved()).toBe(0);
  });

  it("does a run once, and finishes a refund that stopped half way before a new one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const order = await realOrder();
    const run = crypto.randomUUID();
    const button = { input: { amount: 5 }, reason, run };
    shop.pluggie.broken.add("payments_refunds_create");
    expect((await press("orders.refund", order.id, button)).status).toBe(500);
    shop.pluggie.broken.clear();
    const other = await press("orders.refund", order.id, { input: { amount: 7 }, reason });
    expect(other).toMatchObject({ status: 409, said: expect.stringMatching(/finished now/) });
    expect(moved()).toBe(500);
    expect((await press("orders.refund", order.id, button)).status).toBe(200);
    expect(moved()).toBe(500);
    expect(order.data.refunded).toBe(500);
  });

  it("keeps a sample order's trail in its visit, without the person's address", async () => {
    await shop.browser().send("POST", "/demo", { as: "support" });
    const order = one(
      "orders",
      (o) => o.status === "paid" && !o.refunded && Number(o.total) > 1000,
    );
    await press("orders.refund", order.id, { input: { amount: 5 }, reason });
    expect(log()).toMatchObject({ actor: "Sample support agent", customer: order.data.customer });
    expect(JSON.stringify(shop.pluggie.rows("refunds"))).not.toContain(PERSON.email);
  });
});

describe("seller payouts", () => {
  it("records what arrived once, and nothing before", async () => {
    await realOrder();
    const parcel = one("parcels", (p) => !String(p.customer).startsWith("demo_"));
    const seller = one("vendors", (v) => v.slug === parcel.data.vendor);
    expect((await press("vendors.payout", seller.id)).status).toBe(409);
    parcel.data.status = "delivered";
    const paid = await press("vendors.payout", seller.id);
    expect(paid.status).toBe(200);
    const due = seller.data.paid_out;
    expect(due).toBeGreaterThan(0);
    expect(due).toBeLessThan(Number(parcel.data.subtotal));
    expect(log()).toMatchObject({ role: "finance", action: "payout.record" });
    expect((await press("vendors.payout", seller.id)).status).toBe(409);
    expect(seller.data.paid_out).toBe(due);
  });

  it("counts no sample sale, and stays out of the shop's public data", async () => {
    await shop.browser().send("POST", "/demo", { as: "finance" });
    const seller = one("vendors", () => true);
    expect((await press("vendors.payout", seller.id)).status).toBe(409);
    seller.data.paid_out = 4242;
    const seen = JSON.stringify((await shop.browser().get("/catalogue")).body);
    expect(seen).not.toContain("paid_out");
  });
});

describe("stock", () => {
  const input = { sku: "harbour-mug-moss", change: 2, cause: "received" };
  const seller = () => one("vendors", (v) => v.slug === "kiln-and-kin");

  it("changes the shelf once for a run, and says so on the seller and in the trail", async () => {
    const before = shop.pluggie.free(input.sku);
    const run = crypto.randomUUID();
    expect((await press("vendors.stock", seller().id, { input, run })).status).toBe(200);
    expect((await press("vendors.stock", seller().id, { input, run })).status).toBe(200);
    expect(shop.pluggie.free(input.sku)).toBe(before + 2);
    expect(seller().data.stock_changed_on).toMatch(/^\d{4}-/);
    expect(shop.pluggie.rows("staff_log")).toHaveLength(1);
    expect(log()).toMatchObject({ role: "manager", after: { [input.sku]: "+2 (received)" } });
  });

  it("refuses another seller's piece, an unknown code, and more than is there", async () => {
    const other = one("vendors", (v) => v.slug !== "kiln-and-kin");
    const say = async (id: string, more: object) =>
      (await press("vendors.stock", id, { input: { ...input, ...more } })).status;
    expect(await say(other.id, {})).toBe(404);
    expect(await say(seller().id, { sku: "nothing" })).toBe(404);
    expect(await say(seller().id, { change: -999 })).toBe(409);
    expect(await say(seller().id, { change: 0 })).toBe(422);
    expect(await say(seller().id, { change: 1.5 })).toBe(422);
    expect(await say(seller().id, { cause: "magic" })).toBe(422);
    expect(shop.pluggie.rows("staff_log")).toHaveLength(0);
  });
});
