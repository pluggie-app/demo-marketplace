import { isPart, PARTS, type Part } from "../../src/parts.ts";
import { DEMO_SHOP, formatMoney } from "../../src/model.ts";
import type { Dispute } from "../../src/disputes.ts";
import type { Order, Parcel } from "../../src/orders.ts";
import type { Address } from "../../src/shopper.ts";
import type { InboxItem } from "../src/pluggie/inbox.ts";
import { GOOGLE_START, problemText } from "../../src/social.ts";
import type { SignInOptions } from "../../src/identity.ts";
import { addressFields, readAddress } from "./checkout.ts";
import { html, must, type Html } from "./html.ts";
import { need, type Screen, type View, type Visit } from "./screens.ts";
import { ApiError, get, send, shared, type Me } from "./state.ts";
import { disputeBox, mountTalk, reportBox } from "./talk.ts";
import {
  confirmed,
  day,
  empty,
  field,
  icon,
  onSubmit,
  optionText,
  picture,
  text,
  toast,
  wordsOf,
} from "./ui.ts";

/** Only paths of this site; anything else goes home. */
const nextOf = (visit: Visit, fallback: string): string => {
  const next = visit.query.get("next") ?? "";
  return /^\/(?![/\\])/.test(next) ? next : fallback;
};
const withNext = (visit: Visit, path: string): string => {
  const next = visit.query.get("next");
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
};

const GOOGLE_MARK = html`<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
  <path
    fill="#4285f4"
    d="M46 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h12.4a10.6 10.6 0 0 1-4.6 7v5.8h7.5C43.7 37.3 46 31.4 46 24.5z"
  />
  <path
    fill="#34a853"
    d="M24 47c6.2 0 11.4-2.1 15.3-5.7l-7.5-5.8c-2.1 1.4-4.7 2.2-7.8 2.2-6 0-11-4-12.8-9.5H3.5v6C7.4 41.9 15.1 47 24 47z"
  />
  <path fill="#fbbc05" d="M11.2 28.2a13.8 13.8 0 0 1 0-8.4v-6H3.5a23 23 0 0 0 0 20.4z" />
  <path
    fill="#ea4335"
    d="M24 10.3c3.4 0 6.4 1.2 8.8 3.4l6.6-6.6C35.4 3.3 30.2 1 24 1 15.1 1 7.4 6.1 3.5 13.8l7.7 6C13 14.3 18 10.3 24 10.3z"
  />
</svg>`;

/** Google, when Pluggie Auth offers it. `target` makes the browser itself follow the link. */
async function googleDoor(visit: Visit): Promise<Html> {
  const offer = await get<SignInOptions>("/sign-in/options").catch((err: unknown) => {
    console.error(err);
    return null;
  });
  const problem = problemText(visit.query.get("problem"));
  return html`${problem && html`<p class="note" role="alert">${problem}</p>`}
  ${
    offer?.google &&
    html`<div class="stack">
      <a class="button plain wide" href="${withNext(visit, GOOGLE_START)}" target="_self"
        >${GOOGLE_MARK}Continue with Google</a
      >
      ${offer.notice && html`<p class="hint">${offer.notice}</p>`}
      <p class="or"><span>or use your e-mail</span></p>
    </div>`
  }`;
}

export const signIn: View = async (visit) => ({
  title: "Sign in",
  body: html`<div class="narrow">
    <h1>Sign in</h1>
    ${await googleDoor(visit)}
    <form id="sign-in" class="stack">
      ${field({ name: "email", label: "E-mail", type: "email", autocomplete: "username", problem: "Enter your e-mail address, like you@example.com." })}
      ${field({ name: "password", label: "Password", type: "password", autocomplete: "current-password", problem: "Enter your password." })}
      <div><button class="button wide" type="submit">Sign in</button></div>
    </form>
    <p>New here? <a href="${withNext(visit, "/sign-up")}">Create an account</a></p>
    <p>Only looking? <a href="${withNext(visit, "/demo")}">Try the demo</a></p>
    <details class="quiet-box">
      <summary>Forgot your password?</summary>
      <p>
        Loomhaven does not send e-mail yet, so it cannot send you a reset link.
        <a href="/contact">Write to us</a> from the address on your account.
      </p>
    </details>
  </div>`,
  mount(main) {
    onSubmit(must(main, "#sign-in"), async (data) => {
      const me = await send<Me>("POST", "/sign-in", {
        email: text(data, "email"),
        password: text(data, "password"),
      });
      shared.set(me);
      visit.go(nextOf(visit, me.shop ? "/workspace" : "/account"));
    });
  },
});

export const signUp: View = async (visit) => ({
  title: "Create an account",
  body: html`<div class="narrow">
    <h1>Create an account</h1>
    <p class="lead">Follow your orders, keep addresses and review what you bought.</p>
    ${await googleDoor(visit)}
    <form id="sign-up" class="stack">
      ${field({ name: "name", label: "Name", autocomplete: "name", problem: "Tell us your name." })}
      ${field({ name: "email", label: "E-mail", type: "email", autocomplete: "username", problem: "Enter an e-mail address, like you@example.com." })}
      ${field({ name: "password", label: "Password", type: "password", autocomplete: "new-password", hint: "At least 10 characters.", problem: "Use at least 10 characters.", extra: 'minlength="10"' })}
      <div>
        <button class="button wide" type="submit">Create account</button>
        <p class="hint">
          By creating an account you accept the <a href="/terms">terms</a>. See how we treat your
          data in <a href="/privacy">privacy</a>.
        </p>
      </div>
    </form>
    <p>Have an account? <a href="${withNext(visit, "/sign-in")}">Sign in</a></p>
  </div>`,
  mount(main) {
    onSubmit(must(main, "#sign-up"), async (data) => {
      const me = await send<Me>("POST", "/sign-up", {
        name: text(data, "name"),
        email: text(data, "email"),
        password: text(data, "password"),
      });
      shared.set(me);
      toast(`Welcome, ${me.visitor?.name ?? "friend"}.`);
      visit.go(nextOf(visit, "/account"));
    });
  },
});

const STAFF_DOORS = [
  ["support", "Finds orders, writes notes, refunds small amounts"],
  ["manager", "Approves large refunds and cancels orders"],
  ["finance", "Follows the money and refunds any amount"],
] as const;

export const demo: View = async (visit) => {
  const me = await shared.loadMe();
  const signedIn = me.visitor?.kind === "user";
  return {
    title: "Try the demo",
    body: html`<header class="page-head tall">
        <h1>Try every side of the counter</h1>
        <p>
          One press opens an account of your own with sample orders in it. Nobody else sees it, and
          it is erased within about a day.
        </p>
      </header>
      ${signedIn && html`<p class="note">You are signed in. Sign out under <a href="/account/settings">Settings</a> to use the demo.</p>`}
      <div class="doors">
        <section>
          <h2>As a shopper</h2>
          <ul>
            <li>Fill a cart and pay with a test card</li>
            <li>Follow an order made of several parcels</li>
            <li>Review a piece that arrived</li>
          </ul>
          <button class="button" data-as="shopper" ${signedIn ? "disabled" : ""}>
            Enter as a shopper
          </button>
        </section>
        <section>
          <h2>As a maker</h2>
          <ul>
            <li>Pack the orders waiting at Kiln &amp; Kin</li>
            <li>Change prices and count stock</li>
            <li>See sales, the fee and what you earned</li>
          </ul>
          <button class="button" data-as="maker" ${signedIn ? "disabled" : ""}>
            Enter as a maker
          </button>
        </section>
        <section class="staff-door">
          <div>
            <h2>As Loomhaven staff</h2>
            <p>
              The back office behind every shop. Each role sees and does only what its job needs.
            </p>
          </div>
          <ul class="roles">
            ${STAFF_DOORS.map(
              ([part, job]) =>
                html`<li>
                  <button class="button" data-as="${part}" ${signedIn ? "disabled" : ""}>
                    ${PARTS[part].name}</button
                  ><span>${job}</span>
                </li>`,
            )}
          </ul>
        </section>
      </div>
      <p class="hint">
        It is one visit: order as a shopper, refund it as staff, then look at the order as the
        shopper and as the maker. The yellow bar switches between them.
      </p>`,
    mount(main) {
      for (const b of main.querySelectorAll<HTMLButtonElement>("[data-as]"))
        b.addEventListener("click", () => {
          const as = b.dataset.as;
          if (!isPart(as)) return;
          b.setAttribute("aria-busy", "true");
          enterDemo(as)
            .then(() => visit.go(nextOf(visit, PARTS[as].start)))
            .catch((err: unknown) => toast(wordsOf(err)))
            .finally(() => b.removeAttribute("aria-busy"));
        });
    },
  };
};

export async function enterDemo(as: Part): Promise<void> {
  shared.set(await send<Me>("POST", "/demo", { as }));
  shared.forgetCatalogue();
}

export async function leave(): Promise<void> {
  await send("POST", "/sign-out", {});
  shared.set({ visitor: null, cart: [], wishes: [], shop: null, staff: null });
  shared.forgetCatalogue();
}

const TABS = [
  ["/account", "Orders"],
  ["/account/addresses", "Addresses"],
  ["/account/messages", "Messages"],
  ["/account/settings", "Settings"],
] as const;

export function askToSignIn(visit: Visit, title: string): Screen {
  const next = encodeURIComponent(visit.path);
  return {
    title,
    body: html`<div class="narrow">
      <h1>${title}</h1>
      <p class="lead">Sign in to see this page.</p>
      <div class="row">
        <a class="button" href="/sign-in?next=${next}">Sign in</a>
        <a class="button plain" href="/demo">Try the demo</a>
      </div>
    </div>`,
  };
}

const page = (visit: Visit, title: string, inner: Html): Html =>
  html`<header class="page-head"><h1>${title}</h1></header>
    <nav class="tabs" aria-label="Account">
      ${TABS.map(([href, label]) => html`<a href="${href}" ${visit.path === href ? "aria-current=page" : ""}>${label}</a>`)}
    </nav>
    ${inner}`;

const STATUS: Record<Order["status"], string> = {
  placed: "Not paid yet",
  paid: "Being packed",
  shipped: "On its way",
  delivered: "Arrived",
  cancelled: "Cancelled",
};
export const badge = (status: Order["status"] | Parcel["status"]): Html =>
  html`<span class="badge" data-status="${status}"
    >${status === "packing" ? "Being packed" : STATUS[status]}</span
  >`;

export const orders: View = async (visit) => {
  if (!(await shared.loadMe()).visitor) return askToSignIn(visit, "Your orders");
  const list = await get<Order[]>("/orders");
  return {
    title: "Your orders",
    body: page(
      visit,
      "Your orders",
      list.length > 0
        ? html`<ul class="orders">
            ${list.map(
              (o) =>
                html`<li>
                  <a href="/account/orders/${o.number}">
                    <div class="thumbs">
                      ${o.lines.slice(0, 3).map((l) => html`<span class="frame tiny">${picture(l.image, "")}</span>`)}
                    </div>
                    <div>
                      <h2>${o.lines.map((l) => l.title).join(", ")}</h2>
                      <p class="by">${o.number} · ${day(o.placedAt)}</p>
                    </div>
                    ${badge(o.status)}
                    <p class="price">${formatMoney(o.total)}</p>
                  </a>
                </li>`,
            )}
          </ul>`
        : empty("No orders yet", "When you buy something, you follow it from here.", {
            href: "/shop",
            label: "Shop everything",
          }),
    ),
  };
};

const step = (done: boolean, label: string, when: number | null): Html =>
  html`<li class="${done ? "done" : ""}">
    <b>${label}</b> <span>${when ? day(when) : done ? "" : "Not yet"}</span>
  </li>`;

function parcelView(
  p: Parcel,
  number: string,
  reviewed: readonly string[],
  disputes: readonly Dispute[],
): Html {
  const mine = disputes.filter((d) => d.vendor === p.vendor);
  const name = p.lines[0]?.vendorName ?? p.vendor;
  return html`<section class="parcel">
    <header>
      <h2>${icon("parcel")} From <a href="/makers/${p.vendor}">${name}</a></h2>
      ${badge(p.status)}
    </header>
    <ol class="track">
      ${step(true, "Paid", p.placedAt)}
      ${step(["shipped", "delivered"].includes(p.status), "Sent", p.shippedAt)}
      ${step(p.status === "delivered", "Arrived", p.deliveredAt)}
    </ol>
    ${p.refunded > 0 && html`<p class="note">${formatMoney(p.refunded)} of this parcel went back to your card.</p>`}
    ${p.carrier && html`<p class="by">${p.carrier}${p.tracking && ` · ${p.tracking}`}</p>`}
    <ul class="lines">
      ${p.lines.map(
        (l) =>
          html`<li class="line">
            <a class="frame tiny" href="/products/${l.handle}" tabindex="-1" aria-hidden="true"
              >${picture(l.image, "")}</a
            >
            <div>
              <h3><a href="/products/${l.handle}">${l.title}</a></h3>
              <p class="by">
                ${[optionText(l.options), `${l.qty} × ${formatMoney(l.unit)}`].filter(Boolean).join(" · ")}
              </p>
              ${
                p.status === "delivered" &&
                !reviewed.includes(l.handle) &&
                html`<details class="review-box">
                  <summary>Write a review</summary>
                  <form class="stack" data-review="${l.handle}">
                    <fieldset class="rate">
                      <legend>Your rating</legend>
                      ${[1, 2, 3, 4, 5].map(
                        (n) =>
                          html`<label
                            ><input
                              type="radio"
                              name="rating"
                              value="${n}"
                              ${n === 5 ? "checked" : ""}
                            /><span>${n}<span class="sr"> out of 5</span></span></label
                          >`,
                      )}
                    </fieldset>
                    ${reviewFields(l.sku)}
                    <div><button class="button" type="submit">Post review</button></div>
                  </form>
                </details>`
              }
            </div>
            <p class="price">${formatMoney(l.total)}</p>
          </li>`,
      )}
    </ul>
    ${p.status === "shipped" && html`<button class="button plain" data-arrived="${p.id}" data-number="${number}">It arrived</button>`}
    ${mine.map((d) => disputeBox(d, "buyer", `/disputes/${d.ref}/messages`))}
    ${p.refunded < p.subtotal && mine.every((d) => d.status === "closed") && reportBox(number, p.id)}
  </section>`;
}

const reviewFields = (sku: string): Html =>
  html`<div class="field">
      <label for="t-${sku}">In a few words</label>
      <input
        id="t-${sku}"
        name="title"
        required
        maxlength="100"
        aria-invalid="false"
        data-error="te-${sku}"
      />
      <p class="problem" id="te-${sku}" data-say="Give your review a title." hidden></p>
    </div>
    <div class="field">
      <label for="b-${sku}">Tell others more <small>optional</small></label>
      <textarea id="b-${sku}" name="body" rows="3" maxlength="2000"></textarea>
    </div>`;

export const order: View = async (visit) => {
  const me = await shared.loadMe();
  if (!me.visitor) return askToSignIn(visit, "Your order");
  const number = need(visit, "number");
  let o: Order & { reviewed: string[]; disputes: Dispute[] };
  try {
    o = await get<Order & { reviewed: string[]; disputes: Dispute[] }>(
      `/orders/${encodeURIComponent(number)}`,
    );
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== "not_found") throw err;
    return {
      title: "Order",
      body: html`<h1 class="sr">Order</h1>
        ${empty("No such order", "This order is not in your account.", { href: "/account", label: "Your orders" })}`,
    };
  }
  const thanks = visit.query.has("thanks");
  const demoLink =
    me.visitor.kind === "demo-shopper" && o.parcels.some((p) => p.vendor === DEMO_SHOP);
  return {
    title: thanks ? "Thank you" : `Order ${o.number}`,
    body: html`<header class="page-head ${thanks ? "tall thanks" : ""}">
        <h1>
          ${thanks ? "Thank you. The makers have your order." : html`Order <span class="whole">${o.number}</span>`}
        </h1>
        <p>
          ${thanks ? `Order ${o.number}. ` : `Placed ${day(o.placedAt)}. `}
          ${o.status === "cancelled" && o.refunded > 0 && `Loomhaven cancelled it and sent ${formatMoney(o.refunded)} back to your card. `}
          ${o.parcels.length > 1 ? `It comes in ${o.parcels.length} parcels, one from each maker.` : ""}
        </p>
        ${demoLink && html`<button class="button plain" id="as-maker">See this order as the maker</button>`}
      </header>
      <div class="split">
        <div class="stack">
          ${o.parcels.map((p) => parcelView(p, o.number, o.reviewed, o.disputes))}
          ${o.parcels.length === 0 && html`<p class="note">${o.status === "cancelled" ? (o.refunded > 0 ? "This order was cancelled and refunded." : "This order was cancelled. Nothing was charged.") : "This order has not been paid."}</p>`}
        </div>
        <aside class="summary">
          <dl class="sums">
            <div>
              <dt>Pieces</dt>
              <dd>${formatMoney(o.total - o.shipping)}</dd>
            </div>
            <div>
              <dt>Shipping</dt>
              <dd>${formatMoney(o.shipping)}</dd>
            </div>
            <div class="total">
              <dt>Total</dt>
              <dd>${formatMoney(o.total)}</dd>
            </div>
            ${
              o.refunded > 0 &&
              html`<div>
                <dt>Refunded to your card</dt>
                <dd>−${formatMoney(o.refunded)}</dd>
              </div>`
            }
          </dl>
          ${
            o.shipTo &&
            html`<h2>Going to</h2>
              <p>
                ${o.shipTo.name}<br />${o.shipTo.address}<br />${o.shipTo.city} ${o.shipTo.postcode}
              </p>`
          }
          <p class="hint">Paid with a test card. <a href="/help">Get help</a></p>
        </aside>
      </div>`,
    mount(main) {
      mountTalk(main, visit.again);
      main.querySelector("#as-maker")?.addEventListener("click", () => {
        enterDemo("maker")
          .then(() => visit.go("/workspace/orders"))
          .catch((err: unknown) => toast(wordsOf(err)));
      });
      for (const b of main.querySelectorAll<HTMLButtonElement>("[data-arrived]"))
        b.addEventListener("click", () => {
          b.setAttribute("aria-busy", "true");
          send("POST", `/orders/${o.number}/parcels/${b.dataset.arrived}/arrived`, {})
            .then(() => visit.again())
            .catch((err: unknown) => {
              b.removeAttribute("aria-busy");
              toast(wordsOf(err));
            });
        });
      for (const f of main.querySelectorAll<HTMLFormElement>("[data-review]"))
        onSubmit(f, async (data) => {
          await send("POST", "/reviews", {
            handle: f.dataset.review,
            rating: Number(text(data, "rating")),
            title: text(data, "title"),
            body: text(data, "body"),
          });
          shared.forgetCatalogue();
          f.closest("details")?.remove();
          toast("Your review is posted.", {
            href: `/products/${f.dataset.review}#reviews`,
            label: "Read it",
          });
        });
    },
  };
};

export const addresses: View = async (visit) => {
  const me = await shared.loadMe();
  if (!me.visitor) return askToSignIn(visit, "Addresses");
  const list = await get<Address[]>("/addresses");
  return {
    title: "Addresses",
    body: page(
      visit,
      "Addresses",
      html`<div class="split">
        <div class="stack">
          ${list.map(
            (a) =>
              html`<section class="address">
                <p><b>${a.name}</b><br />${a.address}<br />${a.city} ${a.postcode}</p>
                <div class="row">
                  ${a.isDefault ? html`<span class="badge">Used first</span>` : html`<button class="link" data-first="${a.id}">Use first</button>`}
                  <button class="link" data-remove="${a.id}">Remove</button>
                </div>
              </section>`,
          )}
          ${list.length === 0 && html`<p class="quiet-text">No address saved yet. Add one to check out faster.</p>`}
        </div>
        <form class="summary stack" id="add-address">
          <h2>Add an address</h2>
          ${addressFields(me.visitor.name)}
          <div><button class="button" type="submit">Save address</button></div>
        </form>
      </div>`,
    ),
    mount(main) {
      onSubmit(must(main, "#add-address"), async (data) => {
        await send("POST", "/addresses", readAddress(data)).catch((err: unknown) => {
          if (!(err instanceof ApiError)) throw err;
          const fields = Object.entries(err.fields).map(([k, v]) => [`shipTo.${k}`, v]);
          throw new ApiError(err.message, err.code, Object.fromEntries(fields));
        });
        toast("Address saved.");
        visit.again();
      });
      const act = (selector: string, run: (id: string) => Promise<unknown>): void => {
        for (const b of main.querySelectorAll<HTMLElement>(selector))
          b.addEventListener("click", () => {
            const id = b.dataset.first ?? b.dataset.remove ?? "";
            const box = b.closest<HTMLElement>(".address");
            if (box && b.dataset.remove) box.hidden = true;
            run(id)
              .then(() => visit.again())
              .catch((err: unknown) => {
                if (box) box.hidden = false;
                toast(wordsOf(err));
              });
          });
      };
      act("[data-first]", (id) => send("POST", `/addresses/${id}/default`, {}));
      act("[data-remove]", (id) => send("DELETE", `/addresses/${id}`));
    },
  };
};

export const messages: View = async (visit) => {
  if (!(await shared.loadMe()).visitor) return askToSignIn(visit, "Messages");
  const list = await get<InboxItem[]>("/messages");
  return {
    title: "Messages",
    body: page(
      visit,
      "Messages",
      list.length > 0
        ? html`<ul class="messages">
            ${list.map(
              (m) =>
                html`<li class="${m.readAt ? "" : "new"}">
                  <h2>${m.title}</h2>
                  <p>${m.body}</p>
                  <p class="by">${day(Date.parse(m.createdAt))}</p>
                </li>`,
            )}
          </ul>`
        : empty("No messages", "News about your orders appears here."),
    ),
  };
};

const THEMES = [
  ["light dark", "Same as this device"],
  ["light", "Light"],
  ["dark", "Dark"],
] as const;

export const settings: View = async (visit) => {
  const me = await shared.loadMe();
  if (!me.visitor) return askToSignIn(visit, "Settings");
  const { visitor } = me;
  const real = visitor.kind === "user";
  const theme = must<HTMLMetaElement>(document, "meta[name=color-scheme]");
  return {
    title: "Settings",
    body: page(
      visit,
      "Settings",
      html`<div class="settings">
        <section>
          <h2>You</h2>
          <p>${visitor.name}<br />${visitor.email || "Demo account, erased within about a day"}</p>
          <button class="button plain" id="leave">${real ? "Sign out" : "Leave the demo"}</button>
        </section>
        <section>
          <h2>Light or dark</h2>
          <fieldset class="choices" id="theme">
            <legend class="sr">Light or dark</legend>
            ${THEMES.map(([value, label]) => html`<label><input type="radio" name="theme" value="${value}" ${theme.content === value ? "checked" : ""} /><span>${label}</span></label>`)}
          </fieldset>
        </section>
        ${
          real &&
          html`<section>
              <h2>Password</h2>
              <p>
                Changing a password online is not available yet. <a href="/contact">Write to us</a>
                from ${visitor.email} if you need a new one.
              </p>
            </section>
            <section>
              <h2>Delete your account</h2>
              <p>
                Removes your sign-in, addresses, cart and wishlist. Makers keep the orders they
                packed.
              </p>
              <button class="button danger" id="delete">Delete account</button>
            </section>`
        }
      </div>`,
    ),
    mount(main) {
      must(main, "#theme").addEventListener("change", (e) => {
        if (!(e.target instanceof HTMLInputElement)) return;
        theme.content = e.target.value;
        try {
          if (e.target.value === "light dark") localStorage.removeItem("color-scheme");
          else localStorage.setItem("color-scheme", e.target.value);
        } catch {
          toast("This browser does not keep settings, so the choice lasts until you leave.");
        }
      });
      must(main, "#leave").addEventListener("click", () => {
        leave()
          .then(() => visit.go("/"))
          .catch((err: unknown) => toast(wordsOf(err)));
      });
      main.querySelector("#delete")?.addEventListener("click", () => {
        void (async () => {
          const yes = await confirmed({
            title: "Delete your account?",
            text: "Your sign-in, addresses, cart and wishlist are erased at once. This cannot be undone.",
            yes: "Delete account",
          });
          if (!yes) return;
          await send("DELETE", "/account");
          shared.set({ visitor: null, cart: [], wishes: [], shop: null });
          toast("Your account is deleted.");
          visit.go("/");
        })().catch((err: unknown) => toast(wordsOf(err)));
      });
    },
  };
};
