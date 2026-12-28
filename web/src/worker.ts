import { z } from "zod";
import { forgetAll, publicData } from "./public-data.ts";
import { answer, REFRESH_COOKIE, SESSION_COOKIE } from "./api.ts";
import type { Services } from "./ask.ts";
import { cookieOf, failure, json } from "./http.ts";
import { headFor, shell } from "./shell.ts";
import { createInbox } from "./pluggie/inbox.ts";
import { createPluggie } from "./pluggie/client.ts";
import { accountInput, closeAccount, lookAtAccount } from "../../src/account.ts";
import { ShopError } from "../../src/errors.ts";
import { createIdentity } from "../../src/identity.ts";
import { makeRoom } from "../../src/room.ts";
import { allowReturn, isStep, jobs, STEPS, tidy } from "../../src/data.ts";
import { createMcp, listTools, VISITOR } from "../../src/mcp.ts";
import { panelEvent, runPanelAction } from "../../src/panel-actions.ts";
import { readSession, sameText } from "../../src/session.ts";
import { remindAbandonedCarts } from "../../src/shopper.ts";
import { deployStaffFunction, panelKey, press, pressInput } from "../../src/staff-function.ts";
import { ROUTES } from "../shared/routes.ts";

export interface Env {
  PLUGGIE_API_URL: string;
  /** The environment's id, which names its Pluggie Auth pool. */
  PLUGGIE_PROJECT: string;
  PLUGGIE_TOKEN: string;
  SESSION_SECRET: string;
  JOB_SECRET: string;
  /** Opens the operator steps under /ops; without it they do not exist. */
  OPS_SECRET?: string;
}

export interface Context {
  waitUntil(work: Promise<unknown>): void;
}

function services(env: Env, url: URL, ctx: Context): Services {
  const { PLUGGIE_API_URL: base, PLUGGIE_TOKEN: token } = env;
  return {
    mcp: createMcp(base, token, (...a) => fetch(...a), undefined, VISITOR),
    identity: createIdentity(base, env.PLUGGIE_PROJECT, token),
    inbox: (userId) => createInbox(createPluggie({ baseUrl: base, token }).notify, userId),
    async sendContact(answers) {
      const res = await fetch(`${base}/api/v1/_project/${env.PLUGGIE_PROJECT}/_forms/contact`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      if (!res.ok)
        throw new Error(`contact form refused: ${res.status} ${(await res.text()).slice(0, 200)}`);
    },
    sessionSecret: env.SESSION_SECRET,
    secureCookies: url.protocol === "https:",
    waitUntil: (work) => ctx.waitUntil(work),
  };
}

/** A page of another site cannot make the browser change anything here. */
function refuseOtherSites(request: Request, url: URL): void {
  if (request.method === "GET" || request.method === "HEAD") return;
  if (request.headers.get("origin") !== url.origin)
    throw new ShopError("forbidden", "That request did not come from Loomhaven.");
}

async function api(request: Request, env: Env, url: URL, ctx: Context): Promise<Response> {
  refuseOtherSites(request, url);
  return answer(url.pathname.slice("/api".length), {
    ...services(env, url, ctx),
    request,
    visitor: await readSession(env.SESSION_SECRET, cookieOf(request, SESSION_COOKIE)),
    refreshToken: cookieOf(request, REFRESH_COOKIE),
  });
}

const denied = (): Response => json({ error: "There is nothing at this address." }, 404);

/** Pluggie Jobs call these every hour. */
async function job(request: Request, env: Env, name: string): Promise<Response> {
  const key = request.headers.get("x-job-key") ?? "";
  if (request.method !== "POST" || !sameText(key, env.JOB_SECRET)) return denied();
  const mcp = createMcp(env.PLUGGIE_API_URL, env.PLUGGIE_TOKEN, (...a) => fetch(...a));
  if (name === "abandoned-carts")
    return json({ reminded: await remindAbandonedCarts(mcp, Date.now()) });
  if (name === "tidy-demo") return json({ done: await tidy(mcp), room: await makeRoom(mcp) });
  return denied();
}

/** Named setup steps, run here because only the Worker holds the environment's token. */
async function operate(request: Request, env: Env, url: URL, step: string): Promise<Response> {
  const key = request.headers.get("x-ops-key") ?? "";
  if (request.method !== "POST" || !env.OPS_SECRET || !sameText(key, env.OPS_SECRET))
    return denied();
  const mcp = createMcp(env.PLUGGIE_API_URL, env.PLUGGIE_TOKEN, (...a) => fetch(...a));
  try {
    if (step === "jobs") return json({ done: await jobs(mcp, url.origin, env.JOB_SECRET) });
    if (step === "return-address") {
      const settings = await allowReturn(mcp, url.origin);
      const identity = createIdentity(env.PLUGGIE_API_URL, env.PLUGGIE_PROJECT, env.PLUGGIE_TOKEN);
      return json({ done: { ...settings, offers: await identity.options(url.origin) } });
    }
    if (step === "account" || step === "close-account") {
      const input = accountInput.parse(await request.json());
      const look = await lookAtAccount(mcp, input);
      if (step === "account") return json({ done: look });
      if (!look.exists || !look.emailMatches) return json({ failed: "no such account" }, 404);
      const identity = createIdentity(env.PLUGGIE_API_URL, env.PLUGGIE_PROJECT, env.PLUGGIE_TOKEN);
      await closeAccount(mcp, identity, { ...input, kind: "user", name: "", exp: 0 });
      return json({ done: await lookAtAccount(mcp, input) });
    }
    if (step === "tools") {
      const names = (url.searchParams.get("names") ?? "").split(",");
      const tools = await listTools(env.PLUGGIE_API_URL, env.PLUGGIE_TOKEN);
      return json({ done: tools.filter((t) => names.includes(t.name)) });
    }
    if (step === "staff-action")
      return json({
        done: await deployStaffFunction(mcp, {
          code: await request.text(),
          url: `${url.origin}/panel/action`,
          key: await panelKey(env.JOB_SECRET),
        }),
      });
    if (step === "press")
      return json({ done: await press(mcp, pressInput.parse(await request.json())) });
    if (!isStep(step)) return denied();
    const done = await STEPS[step](mcp);
    forgetAll();
    return json({ done });
  } catch (err) {
    return json({ failed: String(err).slice(0, 1200) }, 500);
  }
}

/** A button of the staff panel, handed over by the Function `staff-action`. */
async function panel(request: Request, env: Env): Promise<Response> {
  const key = request.headers.get("x-panel-key") ?? "";
  if (request.method !== "POST" || !sameText(key, await panelKey(env.JOB_SECRET))) return denied();
  const run = z.uuid().safeParse(request.headers.get("x-panel-run"));
  const event = panelEvent.safeParse(await request.json());
  if (!run.success || !event.success)
    throw new ShopError("invalid", "This request is not complete.");
  const mcp = createMcp(env.PLUGGIE_API_URL, env.PLUGGIE_TOKEN, (...a) => fetch(...a));
  try {
    const button = { mcp, event: event.data, run: run.data, now: Date.now() };
    return json({ message: await runPanelAction(button) });
  } catch (err) {
    if (err instanceof ShopError) throw err;
    console.error(
      JSON.stringify({ level: "error", where: "panel", detail: String(err).slice(0, 600) }),
    );
    // Money or stock may have moved, so this is not a refusal: the same press may be tried again.
    return json(
      { error: "This did not finish. Reload the record and look before you press it again." },
      500,
    );
  }
}

async function sitemap(env: Env, url: URL, ctx: Context): Promise<Response> {
  const { catalogue } = await publicData.get(services(env, url, ctx).mcp, ctx.waitUntil.bind(ctx));
  const paths = [
    ...ROUTES.filter((r) => r.section === "public" && !r.path.includes(":")).map((r) => r.path),
    ...catalogue.products.map((p) => `/products/${p.handle}`),
    ...catalogue.vendors.map((v) => `/makers/${v.slug}`),
  ];
  const urls = paths.map((p) => `<url><loc>${url.origin}${p}</loc></url>`).join("");
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`,
    { headers: { "content-type": "application/xml", "cache-control": "max-age=3600" } },
  );
}

async function handle(request: Request, env: Env, ctx: Context): Promise<Response> {
  const url = new URL(request.url);
  const [, area, name = ""] = url.pathname.split("/");
  if (area === "api") return api(request, env, url, ctx);
  if (area === "jobs") return job(request, env, name);
  if (url.pathname === "/panel/action") return panel(request, env);
  if (area === "ops") return operate(request, env, url, name);
  if (request.method !== "GET" && request.method !== "HEAD") return denied();
  if (url.pathname === "/sitemap.xml") return sitemap(env, url, ctx);
  if (url.pathname === "/robots.txt")
    return new Response(`User-agent: *\nAllow: /\nSitemap: ${url.origin}/sitemap.xml\n`);
  if (url.pathname.length > 1 && url.pathname.endsWith("/"))
    return Response.redirect(url.origin + url.pathname.replace(/\/+$/, "") + url.search, 308);
  const { mcp, waitUntil } = services(env, url, ctx);
  const visitor = await readSession(env.SESSION_SECRET, cookieOf(request, SESSION_COOKIE));
  return shell(await headFor(url.pathname, visitor, mcp, waitUntil), url);
}

const HEADERS = {
  "content-security-policy":
    "default-src 'self'; img-src 'self' data: blob: https://pluggie.app https://*.pluggie.app https://*.r2.dev; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
} as const;

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    let res: Response;
    try {
      res = await handle(request, env, ctx);
    } catch (err) {
      res = failure(err, `${request.method} ${new URL(request.url).pathname}`);
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(HEADERS)) out.headers.set(k, v);
    return out;
  },
};
