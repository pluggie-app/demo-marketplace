import { vi } from "vitest";
import { forgetAll } from "../web/src/public-data.ts";
import worker, { type Env } from "../web/src/worker.ts";
import { createFakePluggie } from "./fake-pluggie.ts";

/** The real Worker with Pluggie in memory, and browsers that keep their own cookies. */

export const ORIGIN = "https://loomhaven.test";
export const ENV: Env = {
  PLUGGIE_API_URL: "https://pluggie.invalid",
  PLUGGIE_PROJECT: "env",
  PLUGGIE_TOKEN: "token",
  SESSION_SECRET: "session-secret",
  JOB_SECRET: "job-secret",
  OPS_SECRET: "ops-secret",
};

// Test answers are read freely; what they hold is asserted by the tests.
// oxlint-disable-next-line no-explicit-any
type Body = any;
export interface Answer {
  status: number;
  body: Body;
  headers: Headers;
}

export const ADDRESS = {
  name: "Ada Example",
  address: "1 Example Street",
  city: "Portland",
  postcode: "97200",
};
export const PHOTO = { type: "image/png", data: btoa("\u0089PNG\r\n\u001a\n and some pixels") };

export function openShop() {
  forgetAll();
  const pluggie = createFakePluggie();
  vi.stubGlobal("fetch", pluggie.fetchFn);
  const later: Promise<unknown>[] = [];
  const ctx = { waitUntil: (work: Promise<unknown>) => void later.push(work) };
  const raw = (path: string, init?: RequestInit) =>
    worker.fetch(new Request(ORIGIN + path, init), ENV, ctx);

  function browser() {
    const cookies = new Map<string, string>();
    async function send(
      method: string,
      path: string,
      body?: unknown,
      headers: Record<string, string> = { origin: ORIGIN },
    ): Promise<Answer> {
      const res = await raw(`/api${path}`, {
        method,
        headers: {
          ...(method === "GET" ? {} : headers),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      for (const line of res.headers.getSetCookie()) {
        const [pair = ""] = line.split(";");
        const at = pair.indexOf("=");
        if (line.includes("Max-Age=0")) cookies.delete(pair.slice(0, at));
        else cookies.set(pair.slice(0, at), pair.slice(at + 1));
      }
      return {
        status: res.status,
        body: res.status === 303 ? null : await res.json(),
        headers: res.headers,
      };
    }
    return {
      cookies,
      send,
      get: (path: string) => send("GET", path),
      signUp: (name: string) =>
        send("POST", "/sign-up", {
          name,
          email: `${name.toLowerCase()}@example.test`,
          password: `${name}-long-enough`,
        }),
      add: (sku: string, qty = 1) => send("POST", "/cart", { sku, qty }),
      pay: (card = "fake:ok", key: string = crypto.randomUUID()) =>
        send("POST", "/checkout", { shipTo: ADDRESS, card, key }),
    };
  }

  /** A person with an approved shop of their own and one piece in it. */
  async function maker(person: string, shop: string) {
    const b = browser();
    await b.signUp(person);
    await b.send("POST", "/workspace/shop", {
      name: shop,
      tagline: "Baskets",
      about: "We weave.",
      city: "Bath",
      craft: "Textiles",
    });
    const made = await b.send("POST", "/workspace/pieces", {
      title: `${shop} basket`,
      description: "Willow",
      kind: "Textiles",
      material: "Willow",
      price: 5000,
      stock: 3,
      photo: PHOTO,
    });
    const handle: string = made.body.handle;
    return { ...b, handle, sku: `${handle}-standard` };
  }
  function approve(slug: string): void {
    const row = pluggie.rows("vendors").find((v) => v.data.slug === slug);
    if (!row) throw new Error(`no shop ${slug}`);
    row.data.status = "open";
    forgetAll();
  }
  return { pluggie, raw, browser, maker, approve, later };
}
