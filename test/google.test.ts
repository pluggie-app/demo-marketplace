import { afterEach, describe, expect, it, vi } from "vitest";
import { pathHere, problemText } from "../src/social.ts";
import { ENV, openShop, ORIGIN } from "./visit.ts";

afterEach(() => vi.unstubAllGlobals());

const ADA = { id: "person-ada", email: "ada@example.test", name: "Ada" };

function openGoogle(offer: "off" | "own" | "shared") {
  const shop = openShop();
  shop.pluggie.google.offer = offer;
  shop.pluggie.google.origins.push(ORIGIN);
  shop.pluggie.google.codes.set("code-1", ADA);
  const b = shop.browser();
  /** Leaves for Google and answers with the state the shop expects back. */
  const leave = async (next = "/cart"): Promise<string> => {
    const res = await b.get(`/google/start?next=${encodeURIComponent(next)}`);
    const to = new URL(res.headers.get("location") ?? "");
    expect(to.pathname).toBe("/api/v1/_svc/auth/id/env/authorize/google");
    const back = new URL(to.searchParams.get("redirect_to") ?? "");
    expect(back.origin + back.pathname).toBe(`${ORIGIN}/api/google/return`);
    return back.searchParams.get("state") ?? "";
  };
  const comeBack = async (state: string, code = "code-1") => {
    const res = await b.get(`/google/return?state=${state}&auth_code=${code}`);
    expect(res.status).toBe(303);
    return res.headers.get("location");
  };
  return { ...shop, b, leave, comeBack };
}

describe("the Google button", () => {
  it.each([
    ["off", { google: false, returns: true, notice: null }],
    ["own", { google: true, returns: true, notice: null }],
    [
      "shared",
      { google: true, returns: true, notice: expect.stringMatching(/Development sign-in/) },
    ],
  ] as const)("follows what Auth offers: %s", async (offer, answer) => {
    expect((await openGoogle(offer).b.get("/sign-in/options")).body).toEqual(answer);
  });

  it("stays away when people could not come back, or Auth does not answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { b, pluggie } = openGoogle("own");
    pluggie.google.origins = [];
    expect((await b.get("/sign-in/options")).body.google).toBe(false);
    pluggie.google.origins = [ORIGIN];
    pluggie.broken.add("auth_options");
    const answer = await b.get("/sign-in/options");
    expect([answer.status, answer.body.google]).toEqual([200, false]);
    const start = await b.get("/google/start");
    expect(start.headers.get("location")).toBe(`${ORIGIN}/sign-in?problem=unavailable`);
  });
});

describe("Google sign-in", () => {
  it("signs in, keeps the guest's cart and goes where the person was headed", async () => {
    const { b, leave, comeBack } = openGoogle("shared");
    await b.add("harbour-mug-moss");
    expect(await comeBack(await leave("/checkout"))).toBe(`${ORIGIN}/checkout`);
    const me = (await b.get("/me")).body;
    expect(me.visitor).toEqual({ kind: "user", name: "Ada", email: "ada@example.test" });
    expect(me.cart).toHaveLength(1);
    expect(b.cookies.has("lh_trip")).toBe(false);
  });

  it("refuses a return this browser did not start, and leaves the code unused", async () => {
    const { b, comeBack, leave, pluggie } = openGoogle("own");
    expect(await comeBack(crypto.randomUUID())).toBe(`${ORIGIN}/sign-in?problem=sign_in`);
    await leave();
    expect(await comeBack(crypto.randomUUID())).toMatch(/problem=sign_in/);
    expect(pluggie.google.codes.has("code-1")).toBe(true);
    expect((await b.get("/me")).body.visitor).toBeNull();
  });

  it("refuses a used code", async () => {
    const { comeBack, leave } = openGoogle("own");
    const first = await leave();
    await comeBack(first);
    expect(await comeBack(first)).toMatch(/problem=sign_in/);
    expect(await comeBack(await leave())).toMatch(/problem=sign_in&next=%2Fcart/);
  });

  it("works for a person without an address or a name", async () => {
    const { b, comeBack, leave, pluggie } = openGoogle("own");
    pluggie.google.codes.set("bare", { id: "person-x", email: null, name: null });
    await comeBack(await leave(), "bare");
    expect((await b.get("/me")).body.visitor).toMatchObject({ name: "Shopper", email: "" });
  });

  it("never sends anybody to another site", () => {
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\t/evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
      "",
      null,
    ])
      expect(pathHere(bad, ORIGIN, "/account")).toBe("/account");
    expect(pathHere("/orders?a=1#b", ORIGIN, "/account")).toBe("/orders?a=1#b");
    expect(problemText("<b>")).toMatch(/did not finish/);
    expect(problemText(null)).toBeNull();
  });
});

describe("the operator's account steps", () => {
  const ops = (raw: ReturnType<typeof openShop>["raw"], step: string, body: unknown = {}) =>
    raw(`/ops/${step}`, {
      method: "POST",
      headers: { "x-ops-key": ENV.OPS_SECRET ?? "", "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("let people come back to this shop, once", async () => {
    const { raw, pluggie } = openShop();
    pluggie.google.origins.push("https://other.example");
    for (let i = 0; i < 2; i++)
      expect(await (await ops(raw, "return-address")).json()).toMatchObject({
        done: { offers: { google: false, returns: true } },
      });
    expect(pluggie.google.origins).toEqual(["https://other.example", ORIGIN]);
  });

  it("look at an account, and close it only when the address matches", async () => {
    const { raw, pluggie, browser } = openShop();
    const b = browser();
    await b.signUp("Ada");
    await b.add("harbour-mug-moss");
    const id = pluggie.userId("ada@example.test");
    const look = await (await ops(raw, "account", { id, email: "ada@example.test" })).json();
    expect(look).toMatchObject({
      done: {
        exists: true,
        emailMatches: true,
        shop: null,
        staff: null,
        rows: { carts: 1, orders: 0 },
      },
    });
    expect((await ops(raw, "close-account", { id, email: "bob@example.test" })).status).toBe(404);
    expect(pluggie.people.size).toBe(1);
    const gone = await ops(raw, "close-account", { id, email: "ada@example.test" });
    expect(await gone.json()).toEqual({ done: { exists: false } });
    expect(pluggie.rows("carts")).toEqual([]);
  });
});
