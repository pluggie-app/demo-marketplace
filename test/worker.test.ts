import { afterEach, describe, expect, it, vi } from "vitest";
import { readSession, signSession } from "../src/session.ts";
import { html } from "../web/app/html.ts";
import { ENV, openShop, ORIGIN } from "./visit.ts";

afterEach(() => vi.unstubAllGlobals());

describe("pages", () => {
  it("answer with their own title, and 404 for anything else", async () => {
    const { raw } = openShop();
    const title = async (path: string) => {
      const res = await raw(path);
      return [res.status, /<title>(.*?)<\/title>/.exec(await res.text())?.[1]];
    };
    expect(await title("/products/harbour-mug")).toEqual([
      200,
      "Harbour mug by Kiln &amp; Kin · Loomhaven",
    ]);
    expect((await title("/makers/kiln-and-kin"))[0]).toBe(200);
    for (const lost of ["/nowhere", "/products/nothing", "/makers/nobody", "/collections/none"])
      expect(await title(lost)).toEqual([404, "Page not found · Loomhaven"]);
    expect((await raw("/shop/")).headers.get("location")).toBe(`${ORIGIN}/shop`);
    expect(await (await raw("/sitemap.xml")).text()).toContain("/products/harbour-mug");
  });

  it("still open when Pluggie is down, and the API says so in a sentence", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { raw, browser, pluggie } = openShop();
    pluggie.broken.add("catalog_products_list");
    expect((await raw("/")).status).toBe(200);
    const answer = await browser().get("/catalogue");
    expect(answer.status).toBe(503);
    expect(answer.body.error).toMatch(/Try again/);
    expect(JSON.stringify(answer.body)).not.toMatch(/E_INTERNAL|catalog_/);
  });

  it("send security headers and never the token", async () => {
    const { raw, browser } = openShop();
    const res = await raw("/");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).not.toContain(ENV.PLUGGIE_API_URL);
    expect(JSON.stringify((await browser().get("/me")).body)).not.toContain(ENV.PLUGGIE_TOKEN);
  });
});

describe("the API", () => {
  it("refuses a request another site made", async () => {
    const b = openShop().browser();
    const line = { sku: "harbour-mug-moss", qty: 1 };
    const other = { origin: "https://evil.example" };
    expect((await b.send("POST", "/cart", line, other)).status).toBe(403);
    expect((await b.send("POST", "/cart", line, {})).status).toBe(403);
  });

  it("knows its addresses and methods", async () => {
    const b = openShop().browser();
    expect((await b.get("/nothing")).status).toBe(404);
    expect((await b.send("DELETE", "/cart")).status).toBe(405);
  });

  it("names every field that needs correcting", async () => {
    const b = openShop().browser();
    const answer = await b.send("POST", "/sign-up", { name: "", email: "x", password: "short" });
    expect(answer.status).toBe(422);
    expect(Object.keys(answer.body.fields).sort()).toEqual(["email", "name", "password"]);
  });

  it("keeps the setup and job doors shut without their key", async () => {
    const { raw } = openShop();
    const call = (path: string, headers = {}) => raw(path, { method: "POST", headers });
    expect((await call("/ops/tidy")).status).toBe(404);
    expect((await call("/ops/tidy", { "x-ops-key": "wrong" })).status).toBe(404);
    expect((await call("/jobs/tidy-demo", { "x-job-key": "wrong" })).status).toBe(404);
    expect((await call("/jobs/tidy-demo", { "x-job-key": ENV.JOB_SECRET })).status).toBe(200);
    expect((await call("/ops/toString", { "x-ops-key": ENV.OPS_SECRET })).status).toBe(404);
  });
});

describe("accounts", () => {
  it("set a cookie scripts cannot read, and forget it on signing out", async () => {
    const b = openShop().browser();
    const cookie = (await b.signUp("Ada")).headers.getSetCookie()[0] ?? "";
    for (const flag of ["HttpOnly", "SameSite=Lax", "Secure"]) expect(cookie).toContain(flag);
    expect((await b.get("/me")).body.visitor.name).toBe("Ada");
    await b.send("POST", "/sign-out");
    expect(b.cookies.size).toBe(0);
    expect((await b.get("/me")).body.visitor).toBeNull();
  });

  it("refuse a wrong password and a second account with one address", async () => {
    const { browser } = openShop();
    await browser().signUp("Ada");
    expect((await browser().signUp("Ada")).status).toBe(409);
    const wrong = { email: "ada@example.test", password: "not-the-password" };
    expect((await browser().send("POST", "/sign-in", wrong)).status).toBe(401);
  });

  it("can be deleted with the addresses, cart and wishlist", async () => {
    const { browser, pluggie } = openShop();
    const b = browser();
    await b.signUp("Ada");
    await b.add("harbour-mug-moss");
    await b.send("PUT", "/wishlist/hearth-throw", { on: true });
    expect((await b.send("DELETE", "/account")).status).toBe(200);
    expect(pluggie.people.size).toBe(0);
    expect([...pluggie.rows("carts"), ...pluggie.rows("wishlists")]).toEqual([]);
  });

  it("store what people write to the shop", async () => {
    const { browser, pluggie } = openShop();
    const letter = { name: "Ada", email: "ada@example.test", message: "Hello" };
    expect((await browser().send("POST", "/contact", letter)).status).toBe(200);
    expect(pluggie.letters).toEqual([{ answers: letter }]);
  });
});

describe("session cookie", () => {
  const visitor = { id: "u1", kind: "user" as const, name: "Zoë", email: "z@example.test" };
  const exp = Math.floor(Date.now() / 1000) + 60;

  it("round-trips, and fails when changed, expired or signed with another secret", async () => {
    const cookie = await signSession("s", { ...visitor, exp });
    expect(await readSession("s", cookie)).toEqual({ ...visitor, exp });
    expect(await readSession("other", cookie)).toBeNull();
    const [body, signature] = cookie.split(".");
    const forged = btoa(JSON.stringify({ ...visitor, id: "u2", exp }));
    expect(await readSession("s", `${forged}.${signature}`)).toBeNull();
    expect(await readSession("s", body)).toBeNull();
    expect(await readSession("s", cookie, Date.now() + 120_000)).toBeNull();
    expect(await readSession("s", undefined)).toBeNull();
  });
});

it("escapes everything a person typed", () => {
  const name = `<img src=x onerror="alert('1')">`;
  expect(html`<b title="${name}">${[name]}</b>`.text).not.toMatch(/<img|"alert/);
});
