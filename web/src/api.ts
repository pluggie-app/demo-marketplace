import { z } from "zod";
import { closeAccount } from "../../src/account.ts";
import { productOf, productVariants, quote } from "../../src/catalogue.ts";
import { DEMO_NAME, isKept, startDemo, startStaffDemo } from "../../src/demo.ts";
import {
  openInput,
  orderDisputes,
  replyAsBuyer,
  replyAsMaker,
  replyInput,
  reportProblem,
  shopDisputes,
} from "../../src/disputes.ts";
import { ShopError } from "../../src/errors.ts";
import { signInInput, signUpInput, type Account, type SignInOptions } from "../../src/identity.ts";
import {
  addProduct,
  earnings,
  editProductInput,
  newProductInput,
  openShop,
  openShopInput,
  requireShop,
  returnedPieces,
  retireProduct,
  saveProduct,
  saveShopDetails,
  saveStock,
  shipInput,
  shipParcel,
  shopDetailsInput,
  shopOf,
  shopParcels,
  shopProduct,
  shopProducts,
  stockInput,
} from "../../src/makers.ts";
import type { Mcp } from "../../src/mcp.ts";
import { MAX_QTY, SHIPPING_CENTS, TEST_CARDS } from "../../src/model.ts";
import { confirmArrival, getOrder, listOrders, placeOrder } from "../../src/orders.ts";
import { addReview, ratingSummary, reviewInput, visibleTo } from "../../src/reviews.ts";
import { EVERYBODY } from "../../src/rulings.ts";
import { makeRoom, withRoom } from "../../src/room.ts";
import { report, reportInput, standingOf } from "../../src/moderation.ts";
import { SESSION_SECONDS, sameText, signSession } from "../../src/session.ts";
import { GOOGLE_RETURN, packTrip, pathHere, readTrip, TRIP_SECONDS } from "../../src/social.ts";
import {
  ALL_PERMISSIONS,
  can,
  demoRole,
  ROLE_NAMES,
  staffOf,
  SUPPORT_REFUND_LIMIT,
} from "../../src/staff.ts";
import {
  addAddress,
  addToCart,
  adopt,
  getCart,
  getWishlist,
  lineSchema,
  listAddresses,
  makeDefault,
  removeAddress,
  saveCart,
  setWish,
  shipToSchema,
  type Line,
} from "../../src/shopper.ts";
import { DEMO_PARTS, isDemo, newDemoId, newGuestId, type Visitor } from "../../src/visitor.ts";
import { matchPath } from "../shared/routes.ts";
import { param, type Ask, type Endpoint } from "./ask.ts";
import { cookieOf, json, readBody, seeOther, setCookie } from "./http.ts";
import { contentPage, publicData, shopFor, type PublicData } from "./public-data.ts";
import { STAFF_ROUTES } from "./staff-api.ts";

/** The browser's API. Every handler starts from the visitor the signed cookie names. */

export const SESSION_COOKIE = "lh_session";
export const REFRESH_COOKIE = "lh_refresh";
const TRIP_COOKIE = "lh_trip";

const cookie = (ask: Ask, name: string, value: string, seconds: number): string =>
  setCookie(name, value, seconds, ask.secureCookies);

async function sessionCookie(ask: Ask, visitor: Omit<Visitor, "exp">): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const value = await signSession(ask.sessionSecret, { ...visitor, exp });
  return cookie(ask, SESSION_COOKIE, value, SESSION_SECONDS);
}

/** Somebody with an account, or a demo visitor. */
function shopper(ask: Ask): Visitor {
  if (!ask.visitor || ask.visitor.kind === "guest")
    throw new ShopError("sign_in", "Sign in to continue.");
  refuseStaff(ask.visitor);
  return ask.visitor;
}

/** The sample staff only work here: they have no cart, orders or workshop. */
function refuseStaff(visitor: Visitor): void {
  if (demoRole(visitor.kind))
    throw new ShopError("forbidden", "You are here as staff. Switch to the demo shopper or maker.");
}

/** The visitor, or a new guest whose cart lives under an id of their own. */
async function anyone(ask: Ask): Promise<{ id: string; cookies: string[] }> {
  if (ask.visitor) {
    refuseStaff(ask.visitor);
    return { id: ask.visitor.id, cookies: [] };
  }
  const id = newGuestId();
  return { id, cookies: [await sessionCookie(ask, { id, kind: "guest", name: "", email: "" })] };
}

const read = (ask: Ask): Promise<PublicData> => shopFor(ask.visitor, ask.mcp, ask.waitUntil);

async function priced(ask: Ask, lines: readonly Line[]) {
  const { catalogue } = await read(ask);
  const q = await quote(ask.mcp, catalogue, lines);
  const shipping = q.lines.length > 0 ? SHIPPING_CENTS : 0;
  return { ...q, shipping, total: q.subtotal + shipping };
}

async function describe(mcp: Mcp, visitor: Visitor | null) {
  if (!visitor) return { visitor: null, cart: [], wishes: [], shop: null, staff: null };
  const [cart, wishes, shop, staff] = await Promise.all([
    getCart(mcp, visitor.id),
    getWishlist(mcp, visitor.id),
    shopOf(mcp, visitor),
    staffOf(mcp, visitor),
  ]);
  return {
    visitor:
      visitor.kind === "guest"
        ? null
        : { kind: visitor.kind, name: visitor.name, email: visitor.email },
    cart,
    wishes,
    shop: shop && { slug: shop.slug, name: shop.name, status: shop.status },
    staff: staff && {
      name: staff.name,
      role: staff.role,
      roleName: ROLE_NAMES[staff.role],
      may: ALL_PERMISSIONS.filter((p) => can(staff.role, p)),
      refundLimit: staff.role === "support" ? SUPPORT_REFUND_LIMIT : null,
    },
  };
}

/** Signs a person in here: takes over the cart of the visit before, and sets their cookies. */
async function admit(ask: Ask, account: Account) {
  const visitor = {
    id: account.id,
    kind: "user" as const,
    name: account.name,
    email: account.email,
  };
  const before = ask.visitor;
  if (before && (before.kind === "guest" || isDemo(before.id)))
    await adopt(ask.mcp, before.id, account.id);
  const cookies = [
    await sessionCookie(ask, visitor),
    cookie(ask, REFRESH_COOKIE, account.refreshToken, SESSION_SECONDS),
  ];
  return { visitor, cookies };
}

async function enter(ask: Ask, account: Account): Promise<Response> {
  const { visitor, cookies } = await admit(ask, account);
  return json(await describe(ask.mcp, { ...visitor, exp: 0 }), 200, cookies);
}

const logged = (step: string, err: unknown): void =>
  console.error(JSON.stringify({ level: "error", step, detail: String(err).slice(0, 600) }));

/** The password form must open whatever happens to this answer, so a failure only hides Google. */
async function signInOptions(ask: Ask): Promise<SignInOptions> {
  try {
    return await ask.identity.options(new URL(ask.request.url).origin);
  } catch (err) {
    logged("sign-in options", err);
    return { google: false, returns: false, notice: null };
  }
}

async function startGoogle(ask: Ask): Promise<Response> {
  const { origin, searchParams } = new URL(ask.request.url);
  if (!(await signInOptions(ask)).google) return seeOther(`${origin}/sign-in?problem=unavailable`);
  const trip = {
    state: crypto.randomUUID(),
    next: pathHere(searchParams.get("next"), origin, "/account"),
  };
  return seeOther(ask.identity.googleUrl(`${origin}${GOOGLE_RETURN}?state=${trip.state}`), [
    cookie(ask, TRIP_COOKIE, packTrip(trip), TRIP_SECONDS),
  ]);
}

/** The code is worth a session, so only the browser that started this trip may use it. */
async function finishGoogle(ask: Ask): Promise<Response> {
  const { origin, searchParams } = new URL(ask.request.url);
  const done = cookie(ask, TRIP_COOKIE, "", 0);
  const trip = readTrip(cookieOf(ask.request, TRIP_COOKIE));
  try {
    const code = searchParams.get("auth_code");
    if (!code || !trip || !sameText(trip.state, searchParams.get("state") ?? ""))
      throw new ShopError("sign_in", "That sign-in ran out of time. Start again.");
    const { cookies } = await admit(ask, await ask.identity.redeem(code));
    return seeOther(origin + pathHere(trip.next, origin, "/account"), [...cookies, done]);
  } catch (err) {
    if (!(err instanceof ShopError)) logged("google sign-in", err);
    const problem = err instanceof ShopError ? err.code : "unavailable";
    const next = trip ? `&next=${encodeURIComponent(trip.next)}` : "";
    return seeOther(`${origin}/sign-in?problem=${problem}${next}`, [done]);
  }
}

const cartLine = lineSchema.extend({ qty: z.number().int().min(0).max(MAX_QTY) });
const checkoutInput = z.object({
  shipTo: shipToSchema,
  card: z.enum(TEST_CARDS, "Choose a test card"),
  key: z.uuid(),
  saveAddress: z.boolean().default(false),
});
const contactInput = z.object({
  name: z.string().trim().min(1, "Tell us your name").max(100),
  email: z.email("That e-mail address looks incomplete").max(320),
  message: z.string().trim().min(1, "Write a message").max(2000),
});

const ROUTES: readonly Endpoint[] = [
  ...STAFF_ROUTES,
  ["GET", "/me", async (ask) => json(await describe(ask.mcp, ask.visitor))],

  [
    "GET",
    "/catalogue",
    async (ask) => {
      const { catalogue, reviews } = await read(ask);
      const ratings = ratingSummary(visibleTo(reviews, ask.visitor?.id));
      return json({
        products: catalogue.products.map((p) => ({ ...p, rating: ratings.get(p.handle) ?? null })),
        vendors: catalogue.vendors,
      });
    },
  ],
  [
    "GET",
    "/products/:handle",
    async (ask) => {
      const { catalogue, reviews } = await read(ask);
      const handle = param(ask, "handle");
      const product = productOf(catalogue, handle);
      const own = visibleTo(reviews, ask.visitor?.id).filter((r) => r.handle === handle);
      return json({
        product,
        variants: await productVariants(ask.mcp, product),
        rating: ratingSummary(own).get(handle) ?? null,
        reviews: own.map(({ customer, ...r }) => ({ ...r, mine: customer === ask.visitor?.id })),
      });
    },
  ],
  [
    "GET",
    "/pages/:slug",
    async (ask) => {
      const page = await contentPage(ask.mcp, `/${param(ask, "slug")}`, ask.waitUntil);
      if (!page) throw new ShopError("not_found", "There is no such page.");
      return json(page);
    },
  ],

  [
    "GET",
    "/cart",
    async (ask) =>
      json(await priced(ask, ask.visitor ? await getCart(ask.mcp, ask.visitor.id) : [])),
  ],
  [
    "POST",
    "/cart",
    async (ask) => {
      const line = await readBody(ask.request, lineSchema);
      const { catalogue } = await read(ask);
      if (!catalogue.products.some((p) => p.skus.some((s) => s.code === line.sku)))
        throw new ShopError("not_found", "That piece is no longer on sale.");
      const { id, cookies } = await anyone(ask);
      return json({ cart: await addToCart(ask.mcp, id, line) }, 200, cookies);
    },
  ],
  [
    "PUT",
    "/cart",
    async (ask) => {
      const line = await readBody(ask.request, cartLine);
      const { id, cookies } = await anyone(ask);
      const lines = (await getCart(ask.mcp, id))
        .map((l) => (l.sku === line.sku ? line : l))
        .filter((l) => l.qty > 0);
      await saveCart(ask.mcp, id, lines);
      return json(await priced(ask, lines), 200, cookies);
    },
  ],
  [
    "PUT",
    "/wishlist/:handle",
    async (ask) => {
      const { on } = await readBody(ask.request, z.object({ on: z.boolean() }));
      const handle = param(ask, "handle");
      if (on) productOf((await read(ask)).catalogue, handle);
      const { id, cookies } = await anyone(ask);
      return json({ wishes: await setWish(ask.mcp, id, handle, on) }, 200, cookies);
    },
  ],

  [
    "POST",
    "/sign-up",
    async (ask) => enter(ask, await ask.identity.signUp(await readBody(ask.request, signUpInput))),
  ],
  [
    "POST",
    "/sign-in",
    async (ask) => enter(ask, await ask.identity.signIn(await readBody(ask.request, signInInput))),
  ],
  ["GET", "/sign-in/options", async (ask) => json(await signInOptions(ask))],
  ["GET", "/google/start", startGoogle],
  ["GET", "/google/return", finishGoogle],
  [
    "POST",
    "/sign-out",
    async (ask) => {
      if (ask.refreshToken)
        ask.waitUntil(
          ask.identity.signOut(ask.refreshToken).catch((err: unknown) => logged("sign-out", err)),
        );
      return json({ ok: true }, 200, [
        cookie(ask, SESSION_COOKIE, "", 0),
        cookie(ask, REFRESH_COOKIE, "", 0),
      ]);
    },
  ],
  [
    "POST",
    "/demo",
    async (ask) => {
      const { as } = await readBody(ask.request, z.object({ as: z.enum(DEMO_PARTS) }));
      if (ask.visitor?.kind === "user")
        throw new ShopError("conflict", "Sign out first, then try the demo.");
      const before = ask.visitor && isDemo(ask.visitor.id) ? ask.visitor.id : null;
      const again = before && (await isKept(ask.mcp, before)) ? before : null;
      const id = again ?? newDemoId();
      if (!again) {
        await withRoom(ask.mcp, () => startDemo(ask.mcp, id));
        if (ask.visitor && !before) await adopt(ask.mcp, ask.visitor.id, id);
      }
      const kind = `demo-${as}` as const;
      const role = demoRole(kind);
      const seeded = role && (await withRoom(ask.mcp, () => startStaffDemo(ask.mcp, id)));
      if (seeded) publicData.forget();
      if (seeded || !again) ask.waitUntil(makeRoom(ask.mcp));
      const name = role
        ? `Sample ${ROLE_NAMES[role].toLowerCase()}`
        : as === "maker"
          ? "Sample maker"
          : DEMO_NAME;
      const visitor = { id, kind, name, email: "" };
      return json(await describe(ask.mcp, { ...visitor, exp: 0 }), 200, [
        await sessionCookie(ask, visitor),
      ]);
    },
  ],
  [
    "DELETE",
    "/account",
    async (ask) => {
      await closeAccount(ask.mcp, ask.identity, shopper(ask));
      return json({ ok: true }, 200, [
        cookie(ask, SESSION_COOKIE, "", 0),
        cookie(ask, REFRESH_COOKIE, "", 0),
      ]);
    },
  ],

  ["GET", "/addresses", async (ask) => json(await listAddresses(ask.mcp, shopper(ask).id))],
  [
    "POST",
    "/addresses",
    async (ask) =>
      json(await addAddress(ask.mcp, shopper(ask).id, await readBody(ask.request, shipToSchema))),
  ],
  [
    "DELETE",
    "/addresses/:id",
    async (ask) => json(await removeAddress(ask.mcp, shopper(ask).id, param(ask, "id"))),
  ],
  [
    "POST",
    "/addresses/:id/default",
    async (ask) => json(await makeDefault(ask.mcp, shopper(ask).id, param(ask, "id"))),
  ],

  [
    "POST",
    "/checkout",
    async (ask) => {
      const me = shopper(ask);
      const input = await readBody(ask.request, checkoutInput);
      const { catalogue } = await read(ask);
      const order = await placeOrder(ask.mcp, catalogue, {
        ...input,
        shopper: me.id,
        name: me.name,
      });
      if (input.saveAddress) await addAddress(ask.mcp, me.id, input.shipTo);
      return json(order);
    },
  ],
  ["GET", "/orders", async (ask) => json(await listOrders(ask.mcp, shopper(ask).id))],
  [
    "GET",
    "/orders/:number",
    async (ask) => {
      const me = shopper(ask);
      const number = param(ask, "number");
      const [order, disputes, { reviews }] = await Promise.all([
        getOrder(ask.mcp, me.id, number),
        orderDisputes(ask.mcp, me.id, number),
        read(ask),
      ]);
      const reviewed = reviews.filter((r) => r.customer === me.id).map((r) => r.handle);
      return json({ ...order, reviewed, disputes });
    },
  ],
  [
    "POST",
    "/orders/:number/parcels/:id/arrived",
    async (ask) =>
      json(await confirmArrival(ask.mcp, shopper(ask).id, param(ask, "number"), param(ask, "id"))),
  ],
  [
    "POST",
    "/orders/:number/disputes",
    async (ask) => {
      const input = await readBody(ask.request, openInput);
      return json(await reportProblem(ask.mcp, shopper(ask).id, param(ask, "number"), input));
    },
  ],
  [
    "POST",
    "/disputes/:ref/messages",
    async (ask) => {
      const input = await readBody(ask.request, replyInput);
      return json(await replyAsBuyer(ask.mcp, shopper(ask).id, param(ask, "ref"), input));
    },
  ],
  [
    "POST",
    "/workspace/disputes/:ref/messages",
    async (ask) => {
      const me = shopper(ask);
      const input = await readBody(ask.request, replyInput);
      const shop = await requireShop(ask.mcp, me);
      const parcels = await shopParcels(ask.mcp, me, shop);
      return json(await replyAsMaker(ask.mcp, shop, parcels, param(ask, "ref"), input));
    },
  ],
  [
    "POST",
    "/reviews",
    async (ask) => {
      const me = shopper(ask);
      const review = await addReview(
        ask.mcp,
        me.id,
        me.name,
        await readBody(ask.request, reviewInput),
      );
      publicData.forget();
      const { customer: _customer, ...rest } = review;
      return json({ ...rest, mine: true });
    },
  ],
  [
    "POST",
    "/reports",
    async (ask) => {
      const me = shopper(ask);
      const input = await readBody(ask.request, reportInput);
      const shop = await read(ask);
      await report(ask.mcp, me, { ...shop, reviews: visibleTo(shop.reviews, me.id) }, input);
      return json({ ok: true });
    },
  ],
  [
    "GET",
    "/messages",
    async (ask) => {
      const inbox = ask.inbox(shopper(ask).id);
      const page = await inbox.list({ limit: 30 });
      if (page.unread > 0) ask.waitUntil(inbox.markAllRead());
      return json(page.items);
    },
  ],
  [
    "POST",
    "/contact",
    async (ask) => {
      await ask.sendContact(await readBody(ask.request, contactInput));
      return json({ ok: true });
    },
  ],

  [
    "POST",
    "/workspace/shop",
    async (ask) =>
      json(await openShop(ask.mcp, shopper(ask), await readBody(ask.request, openShopInput))),
  ],
  [
    "PUT",
    "/workspace/shop",
    async (ask) => {
      const input = await readBody(ask.request, shopDetailsInput);
      const shop = await saveShopDetails(ask.mcp, shopper(ask), input);
      publicData.forget();
      return json(shop);
    },
  ],
  [
    "GET",
    "/workspace",
    async (ask) => {
      const me = shopper(ask);
      const shop = await requireShop(ask.mcp, me);
      const [products, parcels] = await Promise.all([
        shopProducts(ask.mcp, shop),
        shopParcels(ask.mcp, me, shop),
      ]);
      const [disputes, returned, standing] = await Promise.all([
        shopDisputes(ask.mcp, shop.slug, parcels),
        returnedPieces(ask.mcp, me, parcels),
        standingOf(ask.mcp, isDemo(me.id) ? [EVERYBODY, me.id] : [EVERYBODY], shop, products),
      ]);
      return json({
        shop,
        products,
        parcels,
        earnings: earnings(parcels),
        disputes,
        returned,
        standing,
      });
    },
  ],
  [
    "GET",
    "/workspace/pieces/:handle",
    async (ask) => {
      const { product, variants } = await shopProduct(ask.mcp, shopper(ask), param(ask, "handle"));
      return json({ product, variants });
    },
  ],
  [
    "POST",
    "/workspace/pieces",
    async (ask) => {
      const input = await readBody(ask.request, newProductInput);
      const handle = await addProduct(ask.mcp, shopper(ask), input);
      publicData.forget();
      return json({ handle });
    },
  ],
  [
    "PUT",
    "/workspace/pieces/:handle",
    async (ask) => {
      const input = await readBody(ask.request, editProductInput);
      await saveProduct(ask.mcp, shopper(ask), param(ask, "handle"), input);
      publicData.forget();
      return json({ ok: true });
    },
  ],
  [
    "DELETE",
    "/workspace/pieces/:handle",
    async (ask) => {
      await retireProduct(ask.mcp, shopper(ask), param(ask, "handle"));
      publicData.forget();
      return json({ ok: true });
    },
  ],
  [
    "PUT",
    "/workspace/pieces/:handle/stock",
    async (ask) => {
      const input = await readBody(ask.request, stockInput);
      const variants = await saveStock(ask.mcp, shopper(ask), param(ask, "handle"), input);
      publicData.forget();
      return json({ variants });
    },
  ],
  [
    "POST",
    "/workspace/parcels/:id/sent",
    async (ask) => {
      const input = await readBody(ask.request, shipInput);
      return json(await shipParcel(ask.mcp, shopper(ask), param(ask, "id"), input));
    },
  ],
];

export async function answer(path: string, ask: Omit<Ask, "params">): Promise<Response> {
  let known = false;
  for (const [method, pattern, handler] of ROUTES) {
    const params = matchPath(pattern, path);
    if (!params) continue;
    known = true;
    if (method === ask.request.method) return handler({ ...ask, params });
  }
  if (known) return json({ error: "That is not possible here.", code: "invalid" }, 405);
  throw new ShopError("not_found", "There is nothing at this address.");
}
