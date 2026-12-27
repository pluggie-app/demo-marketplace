import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MakerRow, ReportRow } from "../src/moderation-list.ts";
import { openShop } from "./visit.ts";

let shop: ReturnType<typeof openShop>;
beforeEach(() => {
  shop = openShop();
});
afterEach(() => vi.unstubAllGlobals());

type Browser = ReturnType<ReturnType<typeof openShop>["browser"]>;
const enter = async (b: Browser, as: string) =>
  expect((await b.send("POST", "/demo", { as })).status).toBe(200);
const demo = async (as: string) => {
  const b = shop.browser();
  await enter(b, as);
  return b;
};
const makersOf = async (b: Browser): Promise<MakerRow[]> =>
  (await b.get("/staff/makers")).body.makers;
const reportsOf = async (b: Browser): Promise<ReportRow[]> =>
  (await b.get("/staff/reports")).body.reports;
const decide = (b: Browser, slug: string, move: string) =>
  b.send("POST", `/staff/makers/${slug}`, { move, reason: "Checked by hand" });
const names = async (b: Browser): Promise<string[]> =>
  (await b.get("/catalogue")).body.vendors.map((v: { name: string }) => v.name);
const handles = async (b: Browser): Promise<string[]> =>
  (await b.get("/catalogue")).body.products.map((p: { handle: string }) => p.handle);

describe("who may moderate", () => {
  it("lets support read makers but not decide, and refuses everybody else", async () => {
    const b = await demo("support");
    const [report] = await reportsOf(b);
    expect((await makersOf(b)).length).toBeGreaterThan(5);
    expect((await b.get("/staff/makers/moss-and-mortar")).body.may.decide).toBe(false);
    const before = JSON.stringify(shop.pluggie.rows("order_notes"));
    for (const move of ["approve", "decline", "suspend", "restore"])
      expect((await decide(b, "moss-and-mortar", move)).status).toBe(403);
    const hide = { hide: true, reason: "Not allowed" };
    for (const [as, status] of [
      ["finance", 403],
      ["shopper", 401],
      ["maker", 401],
    ] as const) {
      await enter(b, as);
      expect((await b.get("/staff/makers")).status).toBe(status);
      expect((await b.get("/staff/makers/kiln-and-kin")).status).toBe(status);
      expect((await decide(b, "kiln-and-kin", "suspend")).status).toBe(status);
      expect((await b.get("/staff/reports")).status).toBe(status);
      expect((await b.send("POST", `/staff/reports/${report?.id}`, hide)).status).toBe(status);
    }
    expect(JSON.stringify(shop.pluggie.rows("order_notes"))).toBe(
      before,
    );
  });

  it("keeps a real maker away from the demo, and one visit away from another", async () => {
    const rita = await shop.maker("Rita", "Rita Works");
    const one = await demo("manager");
    const other = await demo("manager");
    expect((await makersOf(one)).map((m) => m.name)).not.toContain("Rita Works");
    expect((await one.get("/staff/makers/rita-works")).status).toBe(404);
    expect((await decide(one, "rita-works", "approve")).status).toBe(404);

    expect((await decide(one, "kiln-and-kin", "suspend")).status).toBe(200);
    expect((await decide(one, "moss-and-mortar", "approve")).status).toBe(200);
    expect(await names(one)).not.toContain("Kiln & Kin");
    expect(await names(one)).toContain("Moss & Mortar");
    for (const b of [other, rita, shop.browser()]) {
      expect(await names(b)).toContain("Kiln & Kin");
      expect(await names(b)).not.toContain("Moss & Mortar");
    }
    const theirs = (await reportsOf(other))[0]?.id;
    const hide = { hide: true, reason: "Not mine" };
    expect((await one.send("POST", `/staff/reports/${theirs}`, hide)).status).toBe(404);
  });
});

describe("what a decision does", () => {
  it("takes a suspended shop off the market, tells its maker, and brings it back", async () => {
    const b = await demo("manager");
    expect((await decide(b, "kiln-and-kin", "suspend")).status).toBe(200);
    expect((await decide(b, "kiln-and-kin", "suspend")).status).toBe(409);
    expect((await b.get("/products/harbour-mug")).status).toBe(404);
    await enter(b, "maker");
    expect((await b.get("/workspace")).body.standing).toMatchObject({
      state: "suspended",
      reason: "Checked by hand",
    });
    await enter(b, "manager");
    expect((await decide(b, "kiln-and-kin", "restore")).status).toBe(200);
    expect((await b.get("/products/harbour-mug")).status).toBe(200);
    expect(
      shop.pluggie
        .rows("staff_log")
        .map((r) => r.data)
        .filter((r) => r.subject === "kiln-and-kin")
        .map((r) => [r.action, r.before, r.after, r.reason]),
    ).toEqual([
      ["maker.suspend", { state: "open" }, { state: "suspended" }, "Checked by hand"],
      ["maker.restore", { state: "suspended" }, { state: "open" }, "Checked by hand"],
    ]);
  });

  it("hides a reported piece and review, and shows them again", async () => {
    const b = await demo("support");
    const open = await reportsOf(b);
    const piece = open.find((r) => r.target === "ridge-vase");
    const review = open.find((r) => r.kind === "review");
    const words = async (): Promise<number> =>
      (await b.get("/products/harbour-mug")).body.reviews.length;
    expect(await words()).toBe(1);
    for (const r of [piece, review])
      expect(
        (await b.send("POST", `/staff/reports/${r?.id}`, { hide: true, reason: "Breaks a rule" }))
          .status,
      ).toBe(200);
    expect(await handles(b)).not.toContain("ridge-vase");
    expect(await words()).toBe(0);
    await enter(b, "maker");
    expect((await b.get("/workspace")).body.standing.hidden).toEqual({
      "ridge-vase": "Breaks a rule",
    });
    await enter(b, "support");
    await b.send("POST", `/staff/reports/${piece?.id}`, { hide: false, reason: "It is fine" });
    expect(await handles(b)).toContain("ridge-vase");
  });

  it("takes a shopper's report once, and only from somebody signed in", async () => {
    const said = { kind: "piece", target: "harbour-mug", reason: "other", text: "Odd" };
    expect((await shop.browser().send("POST", "/reports", said)).status).toBe(401);
    const b = await demo("shopper");
    expect((await b.send("POST", "/reports", said)).status).toBe(200);
    expect((await b.send("POST", "/reports", said)).status).toBe(409);
    expect((await b.send("POST", "/reports", { ...said, target: "nothing" })).status).toBe(404);
    await enter(b, "support");
    expect((await reportsOf(b)).map((r) => r.target)).toContain("harbour-mug");
  });
});

describe("real staff", () => {
  it("open a real shop for everybody, or decline it until the maker changes it", async () => {
    const rita = shop.browser();
    await rita.signUp("Rita");
    const details = { tagline: "Pots", about: "Pots", city: "Troy", craft: "Ceramics" };
    const asked = await rita.send("POST", "/workspace/shop", { name: "Rita Works", ...details });
    expect(asked.status).toBe(200);
    const boss = shop.browser();
    await boss.signUp("Boss");
    const user = shop.pluggie.userId("boss@example.test");
    shop.pluggie.add("staff", { user, name: "Boss", role: "manager" });
    await demo("manager");
    const rows = await makersOf(boss);
    expect(rows.find((m) => m.name === "Rita Works")?.state).toBe("review");
    expect(rows.map((m) => m.name)).not.toContain("Moss & Mortar");

    expect((await decide(boss, "rita-works", "decline")).status).toBe(200);
    expect((await rita.get("/workspace")).body.standing.state).toBe("declined");
    expect((await rita.send("PUT", "/workspace/shop", details)).status).toBe(200);
    expect((await rita.get("/workspace")).body.standing.state).toBe("review");
    expect((await decide(boss, "rita-works", "approve")).status).toBe(200);
    expect(await names(shop.browser())).toContain("Rita Works");
    expect((await decide(boss, "rita-works", "suspend")).status).toBe(200);
    expect(await names(shop.browser())).not.toContain("Rita Works");
  });
});
