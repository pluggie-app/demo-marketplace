import "./no-eval.ts";
import { DEMO_PARTS, isPart, PARTS } from "../../src/parts.ts";
import { matchRoute } from "../shared/routes.ts";
import * as account from "./account.ts";
import { listenForWishes } from "./cards.ts";
import * as checkout from "./checkout.ts";
import { html, must, put } from "./html.ts";
import * as pages from "./pages.ts";
import type { Screen, View, Visit } from "./screens.ts";
import * as shop from "./shop.ts";
import { dispute, disputes } from "./staff-disputes.ts";
import { makerDeskFile, makersDesk } from "./staff-makers.ts";
import { audit } from "./staff-audit.ts";
import { finance } from "./staff-finance.ts";
import { overview } from "./staff-overview.ts";
import { reportsDesk } from "./staff-reports.ts";
import * as staff from "./staff.ts";
import { cartCount, shared } from "./state.ts";
import { icon, toast, wordsOf } from "./ui.ts";
import * as workspace from "./workspace.ts";

const VIEWS: Record<string, View> = {
  home: shop.home,
  shop: shop.browse,
  collection: shop.collection,
  product: shop.product,
  makers: shop.makers,
  maker: shop.maker,
  wishlist: shop.wishlist,
  page: pages.page,
  sell: pages.sell,
  contact: pages.contact,
  built: pages.built,
  demo: account.demo,
  cart: checkout.cart,
  checkout: checkout.checkout,
  "sign-in": account.signIn,
  "sign-up": account.signUp,
  orders: account.orders,
  order: account.order,
  addresses: account.addresses,
  messages: account.messages,
  settings: account.settings,
  "open-shop": workspace.openShop,
  staff: overview,
  "staff-audit": audit,
  "staff-finance": finance,
  "staff-orders": staff.orders,
  "staff-order": staff.order,
  "staff-disputes": disputes,
  "staff-dispute": dispute,
  "staff-makers": makersDesk,
  "staff-maker": makerDeskFile,
  "staff-reports": reportsDesk,
  workspace: workspace.today,
  parcels: workspace.parcels,
  pieces: workspace.pieces,
  "new-piece": workspace.newPiece,
  piece: workspace.piece,
  earnings: workspace.earned,
  "shop-details": workspace.shopDetails,
};

const app = must(document, "#app");
put(
  app,
  html`<div class="selvedge" aria-hidden="true"></div>
    <div id="demo-bar"></div>
    <header class="top">
      <a class="brand" href="/" aria-label="Loomhaven, home"
        ><img src="/favicon.svg" alt="" width="30" height="30" />Loomhaven</a
      >
      <nav aria-label="Main">
        <a href="/shop">Shop</a><a href="/makers">Makers</a><a href="/sell">Sell</a>
      </nav>
      <form id="search" role="search" action="/shop">
        <label class="sr" for="find">Search the shop</label>
        <input
          id="find"
          name="q"
          type="search"
          placeholder="Search mugs, throws, lamps"
          enterkeyhint="search"
        />
        <button aria-label="Search">${icon("search")}</button>
      </form>
      <div class="mine" id="mine"></div>
    </header>
    <main id="main" tabindex="-1"></main>
    <footer>
      <div class="selvedge" aria-hidden="true"></div>
      <div class="foot">
        <div>
          <p class="foot-line">Handmade goods, straight from the maker.</p>
          <p class="hint">A demonstration shop. Payments run in test mode.</p>
        </div>
        <nav aria-label="Shop">
          <h2>Shop</h2>
          <a href="/shop">Everything</a><a href="/makers">Makers</a
          ><a href="/shipping">Shipping and returns</a><a href="/help">Help</a>
        </nav>
        <nav aria-label="Loomhaven">
          <h2>Loomhaven</h2>
          <a href="/about">About</a><a href="/how-it-works">How it works</a
          ><a href="/sell">Sell on Loomhaven</a><a href="/contact">Contact</a>
        </nav>
        <nav aria-label="Small print">
          <h2>Small print</h2>
          <a href="/privacy">Privacy</a><a href="/terms">Terms</a
          ><a href="/built-on-pluggie">Built on Pluggie</a>
        </nav>
      </div>
    </footer>
    <nav class="bottom" id="bottom" aria-label="Quick"></nav>
    <div id="toast" role="status"></div>`,
);
const main = must(app, "#main");

function drawChrome(): void {
  const { visitor, shop: own, staff: job } = shared.me;
  const count = cartCount();
  const bag = html`${icon("bag")}${count > 0 && html`<span class="count">${count}</span>`}`;
  const cartName = `Cart, ${count} ${count === 1 ? "piece" : "pieces"}`;
  const here = location.pathname;
  const at = (path: string): string =>
    (path === "/" ? here === "/" : here.startsWith(path)) ? "aria-current=page" : "";
  const person = visitor ? "/account" : "/sign-in";
  put(
    must(app, "#mine"),
    html`${job && html`<a class="bench" href="/staff">Staff</a>`}${own && html`<a class="bench" href="/workspace">Workspace</a>`}
      <a href="/wishlist" aria-label="Wishlist">${icon("heart")}</a>
      <a href="/cart" aria-label="${cartName}">${bag}</a>
      <a href="${person}" aria-label="${visitor ? "Your account" : "Sign in"}"
        >${icon("person")}</a
      >`,
  );
  put(
    must(app, "#bottom"),
    html`<a href="/" ${at("/")}>${icon("home")}Home</a>
      <a href="/shop" ${at("/shop")}>${icon("grid")}Shop</a>
      <a href="/wishlist" ${at("/wishlist")}>${icon("heart")}Wishlist</a>
      <a href="/cart" ${at("/cart")} aria-label="${cartName}">${bag}Cart</a>
      <a href="${person}" ${at(person)}>${icon("person")}${visitor ? "Account" : "Sign in"}</a>`,
  );
  for (const a of app.querySelectorAll(".top nav a")) {
    if (at(a.getAttribute("href") ?? "")) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  for (const b of main.querySelectorAll<HTMLElement>("[data-wish]"))
    b.setAttribute("aria-pressed", String(shared.me.wishes.includes(b.dataset.wish ?? "")));
  const demo = visitor && visitor.kind !== "user";
  const part = visitor?.kind.replace("demo-", "");
  put(
    must(app, "#demo-bar"),
    demo
      ? html`<div class="demo-bar">
          <span>Sample data, test payments</span>
          <label
            ><span class="you">You are the</span>
            <select id="part" aria-label="Your part in the demo">
              ${DEMO_PARTS.map((p) => html`<option value="${p}" ${p === part ? "selected" : ""}>${PARTS[p].name}</option>`)}
            </select></label
          >
          <button type="button" id="leave">Leave</button>
        </div>`
      : html``,
  );
}
shared.onChange(drawChrome);

let turn = 0;
const scrolls = new Map<string, number>();
const keyOf = (): string => String(history.state?.key ?? "first");

const skeleton = html`<div class="skeleton" role="status" aria-label="Loading">
  <i></i><i></i><i></i><i></i>
</div>`;

/** "fresh" is a new page, "same" redraws in place, "back" returns to where the reader was. */
async function show(how: "fresh" | "same" | "back"): Promise<void> {
  const mine = ++turn;
  const url = new URL(location.href);
  const found = matchRoute(url.pathname);
  const visit: Visit = {
    path: url.pathname,
    params: found?.params ?? {},
    query: url.searchParams,
    go,
    again: () => void show("same"),
  };
  const view = (found && VIEWS[found.route.name]) ?? pages.missing;
  const waiting =
    how === "same" ? undefined : setTimeout(() => mine === turn && put(main, skeleton), 180);
  let screen: Screen;
  try {
    screen = await view(visit);
  } catch (err) {
    screen = pages.isGone(err) ? await pages.missing(visit) : failed(wordsOf(err), visit);
  }
  clearTimeout(waiting);
  if (mine !== turn) return;
  const draw = (): void => {
    const focused = how === "same" ? document.activeElement?.id : undefined;
    document.title =
      url.pathname === "/" ? `Loomhaven: ${screen.title}` : `${screen.title} · Loomhaven`;
    // A new element drops the listeners of the screen before it.
    const fresh = document.createElement("div");
    fresh.className = "screen-root";
    document.body.dataset.area =
      url.pathname.startsWith("/staff") && shared.me.staff ? "staff" : "shop";
    fresh.dataset.route = found?.route.name ?? "missing";
    put(fresh, screen.body);
    main.replaceChildren(fresh);
    screen.mount?.(fresh);
    drawChrome();
    must<HTMLInputElement>(app, "#find").value =
      url.pathname === "/shop" ? (url.searchParams.get("q") ?? "") : "";
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
    if (how === "fresh") {
      const target = url.hash && document.getElementById(url.hash.slice(1));
      if (target) target.scrollIntoView();
      else scrollTo(0, 0);
      if (mine > 1) main.focus({ preventScroll: true });
    }
    if (how === "back") scrollTo(0, scrolls.get(keyOf()) ?? 0);
  };
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (how !== "same" && mine > 1 && !still && "startViewTransition" in document) {
    const change = document.startViewTransition(draw);
    change.ready.catch(() => undefined);
    await change.updateCallbackDone;
  } else draw();
}

const failed = (message: string, visit: Visit): Screen => ({
  title: "Something went wrong",
  body: html`<div class="empty" role="alert">
    <div class="empty-weave" aria-hidden="true"></div>
    <h1>The shop did not answer</h1>
    <p>${message}</p>
    <button class="button" id="retry">Try again</button>
  </div>`,
  mount(root) {
    must(root, "#retry").addEventListener("click", () => visit.again());
  },
});

function go(to: string, how?: "replace"): void {
  const url = new URL(to, location.origin);
  scrolls.set(keyOf(), scrollY);
  const same = url.pathname === location.pathname;
  history[how === "replace" ? "replaceState" : "pushState"]({ key: crypto.randomUUID() }, "", url);
  void show(how === "replace" && same ? "same" : "fresh");
}

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
    return;
  const a = e.target instanceof Element ? e.target.closest("a") : null;
  if (!a || a.target || a.origin !== location.origin || a.hasAttribute("download")) return;
  if (a.hash && a.pathname === location.pathname && a.search === location.search) return;
  e.preventDefault();
  go(a.href);
});
addEventListener("popstate", () => void show("back"));
history.scrollRestoration = "manual";

must(app, "#search").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = must<HTMLInputElement>(app, "#find").value.trim();
  go(q ? `/shop?q=${encodeURIComponent(q)}` : "/shop");
});

const demoBar = must(app, "#demo-bar");
demoBar.addEventListener("change", (e) => {
  if (!(e.target instanceof HTMLSelectElement)) return;
  const to = e.target.value;
  if (!isPart(to)) return;
  e.target.setAttribute("aria-busy", "true");
  account
    .enterDemo(to)
    .then(() => go(PARTS[to].start))
    .catch((err: unknown) => {
      drawChrome();
      toast(wordsOf(err));
    });
});
demoBar.addEventListener("click", (e) => {
  if (!(e.target instanceof Element) || !e.target.closest("#leave")) return;
  account
    .leave()
    .then(() => go("/"))
    .catch((err: unknown) => toast(wordsOf(err)));
});

listenForWishes();
drawChrome();
shared.loadMe().catch((err: unknown) => console.error(err));
void show("fresh");
