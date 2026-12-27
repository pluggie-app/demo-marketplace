import type { PricedLine } from "../../src/catalogue.ts";
import { formatMoney, MAX_QTY, TEST_CARDS, type TestCard } from "../../src/model.ts";
import type { Order } from "../../src/orders.ts";
import type { Address, Line } from "../../src/shopper.ts";
import { html, must, type Html } from "./html.ts";
import type { View } from "./screens.ts";
import { ApiError, get, send, shared } from "./state.ts";
import { empty, field, icon, onSubmit, optionText, picture, text, toast, wordsOf } from "./ui.ts";

interface CartAnswer {
  lines: (PricedLine & { available: number })[];
  gone: Line[];
  subtotal: number;
  shipping: number;
  total: number;
}

const sums = (c: Pick<CartAnswer, "subtotal" | "shipping" | "total">): Html =>
  html`<dl class="sums">
    <div><dt>Pieces</dt><dd>${formatMoney(c.subtotal)}</dd></div>
    <div><dt>Shipping</dt><dd>${formatMoney(c.shipping)}</dd></div>
    <div class="total"><dt>Total</dt><dd>${formatMoney(c.total)}</dd></div>
  </dl>`;

const problemWith = (l: CartAnswer["lines"][number]): string | null => {
  if (l.available <= 0) return "Sold out. Remove it to continue.";
  if (l.available < l.qty) return `Only ${l.available} left. Lower the number to continue.`;
  return null;
};

function row(l: CartAnswer["lines"][number]): Html {
  const problem = problemWith(l);
  return html`<li class="line">
    <a class="frame tiny" href="/products/${l.handle}" tabindex="-1" aria-hidden="true">${picture(l.image, "")}</a>
    <div>
      <h2><a href="/products/${l.handle}">${l.title}</a></h2>
      <p class="by">${[optionText(l.options), l.vendorName].filter(Boolean).join(" · ")}</p>
      ${problem && html`<p class="problem">${problem}</p>`}
      <div class="stepper">
        <button type="button" data-sku="${l.sku}" data-qty="${l.qty - 1}" aria-label="One less ${l.title}">${icon(l.qty === 1 ? "bin" : "minus")}</button>
        <span>${l.qty}</span>
        <button type="button" data-sku="${l.sku}" data-qty="${l.qty + 1}" aria-label="One more ${l.title}" ${l.qty >= Math.min(MAX_QTY, l.available) ? "disabled" : ""}>${icon("plus")}</button>
      </div>
    </div>
    <p class="price">${formatMoney(l.total)}</p>
  </li>`;
}

export const cart: View = async (visit) => {
  const c = await get<CartAnswer>("/cart");
  const blocked = c.lines.some((l) => problemWith(l) !== null);
  if (c.lines.length === 0 && c.gone.length === 0)
    return {
      title: "Your cart",
      body: html`<h1 class="sr">Your cart</h1>
        ${empty("Your cart is empty", "Everything here is made in small numbers. Go and have a look.", { href: "/shop", label: "Shop everything" })}`,
    };
  return {
    title: "Your cart",
    body: html`<header class="page-head"><h1>Your cart</h1></header>
      <div class="split">
        <div>
          ${c.gone.length > 0 && html`<p class="note">
            ${c.gone.length === 1 ? "A piece is" : `${c.gone.length} pieces are`} no longer on sale.
            <button type="button" class="link" id="clear-gone">Remove from cart</button>
          </p>`}
          <ul class="lines">${c.lines.map(row)}</ul>
        </div>
        <aside class="summary">
          ${sums(c)}
          ${
            blocked || c.gone.length > 0
              ? html`<button class="button wide" disabled>Go to checkout</button>`
              : html`<a class="button wide" href="/checkout">Go to checkout</a>`
          }
          <p class="hint">Payments run in test mode. No real card is ever charged.</p>
        </aside>
      </div>`,
    mount(main) {
      const change = async (sku: string, qty: number): Promise<void> => {
        const before = shared.me.cart;
        shared.set({
          cart: before.map((l) => (l.sku === sku ? { sku, qty } : l)).filter((l) => l.qty > 0),
        });
        try {
          await send("PUT", "/cart", { sku, qty });
        } catch (err) {
          shared.set({ cart: before });
          toast(wordsOf(err));
        }
        visit.again();
      };
      main.querySelector("#clear-gone")?.addEventListener("click", () => {
        void (async () => {
          for (const l of c.gone) await send("PUT", "/cart", { sku: l.sku, qty: 0 });
          shared.set({ cart: c.lines.map(({ sku, qty }) => ({ sku, qty })) });
          visit.again();
        })().catch((err: unknown) => toast(wordsOf(err)));
      });
      main.addEventListener("click", (e) => {
        const button = e.target instanceof Element ? e.target.closest("button[data-sku]") : null;
        if (!(button instanceof HTMLButtonElement)) return;
        const { sku, qty } = button.dataset;
        const stepper = button.parentElement;
        if (!sku || !stepper) return;
        must(stepper, "span").textContent = String(qty);
        for (const b of stepper.querySelectorAll("button")) b.disabled = true;
        void change(sku, Number(qty));
      });
    },
  };
};

const CARDS: Record<TestCard, { name: string; note: string }> = {
  "fake:ok": { name: "Test card that works", note: "The payment goes through." },
  "fake:decline": { name: "Test card that is declined", note: "See what a refusal looks like." },
  "fake:3ds": { name: "Test card that asks the bank", note: "The bank does not confirm it here." },
};

export const checkout: View = async (visit) => {
  const me = await shared.loadMe();
  if (!me.visitor)
    return {
      title: "Checkout",
      body: html`<div class="narrow">
        <h1>Who is this for?</h1>
        <p class="lead">Sign in to pay and to follow your parcels. Your cart comes with you.</p>
        <div class="row">
          <a class="button" href="/sign-in?next=/checkout">Sign in</a>
          <a class="button plain" href="/sign-up?next=/checkout">Create an account</a>
        </div>
        <p class="hint">Only looking? <a href="/demo?next=/checkout">Use the demo account</a>.</p>
      </div>`,
    };
  const [c, addresses] = await Promise.all([
    get<CartAnswer>("/cart"),
    get<Address[]>("/addresses"),
  ]);
  if (c.lines.length === 0)
    return {
      title: "Checkout",
      body: html`<h1 class="sr">Checkout</h1>
        ${empty("Your cart is empty", "Add a piece first, then come back to pay.", { href: "/shop", label: "Shop everything" })}`,
    };
  const usual = addresses.find((a) => a.isDefault) ?? addresses[0];
  return {
    title: "Checkout",
    body: html`<header class="page-head"><h1>Checkout</h1></header>
      <form class="split" id="checkout">
        <div class="stack">
          <fieldset>
            <legend>Send it to</legend>
            ${addresses.map(
              (a) =>
                html`<label class="pick"
                  ><input type="radio" name="address" value="${a.id}" ${a === usual ? "checked" : ""} />
                  <span><b>${a.name}</b><br />${a.address}, ${a.city} ${a.postcode}</span></label
                >`,
            )}
            ${
              addresses.length > 0 &&
              html`<label class="pick"><input type="radio" name="address" value="" /> <span><b>Another address</b></span></label>`
            }
            <div id="new-address" ${usual ? "hidden" : ""}>
              ${addressFields(me.visitor.name)}
              <label class="tick"><input type="checkbox" name="saveAddress" /> <span>Keep this address for next time</span></label>
            </div>
          </fieldset>
          <fieldset>
            <legend>Pay with</legend>
            <p class="hint">This shop runs in test mode. Choose a test card; nothing is charged.</p>
            ${TEST_CARDS.map(
              (t) =>
                html`<label class="pick"
                  ><input type="radio" name="card" value="${t}" ${t === "fake:ok" ? "checked" : ""} />
                  <span><b>${CARDS[t].name}</b><br />${CARDS[t].note}</span></label
                >`,
            )}
          </fieldset>
        </div>
        <aside class="summary">
          <h2>Your order</h2>
          <ul class="mini">
            ${c.lines.map((l) => html`<li><span>${l.qty} × ${l.title}${optionText(l.options) && `, ${optionText(l.options)}`}</span><span>${formatMoney(l.total)}</span></li>`)}
          </ul>
          ${sums(c)}
          <button class="button wide" type="submit">Pay ${formatMoney(c.total)}</button>
          <p class="hint">By paying you accept the <a href="/terms">terms</a>.</p>
        </aside>
      </form>`,
    mount(main) {
      const form = must<HTMLFormElement>(main, "#checkout");
      const fresh = must(main, "#new-address");
      const showFresh = (on: boolean): void => {
        fresh.hidden = !on;
        for (const el of fresh.querySelectorAll("input")) el.disabled = !on;
      };
      showFresh(!usual);
      form.addEventListener("change", () => {
        const picked = new FormData(form).get("address");
        showFresh(picked === "" || picked === null);
      });
      let key = crypto.randomUUID();
      onSubmit(form, async (data) => {
        const known = addresses.find((a) => a.id === text(data, "address"));
        const shipTo = known
          ? { name: known.name, address: known.address, city: known.city, postcode: known.postcode }
          : readAddress(data);
        try {
          const order = await send<Order>("POST", "/checkout", {
            shipTo,
            card: text(data, "card"),
            key,
            saveAddress: data.has("saveAddress"),
          });
          shared.set({ cart: [] });
          shared.forgetCatalogue();
          visit.go(`/account/orders/${order.number}?thanks=1`);
        } catch (err) {
          // A refused attempt is over; an unanswered one keeps its key, so trying again cannot pay twice.
          const over = err instanceof ApiError && !["offline", "unavailable"].includes(err.code);
          if (over) key = crypto.randomUUID();
          throw err;
        }
      });
    },
  };
};

export const addressFields = (name = ""): Html =>
  html`${field({ name: "shipTo.name", label: "Name", value: name, autocomplete: "name", problem: "Say who it is for." })}
  ${field({ name: "shipTo.address", label: "Street address", autocomplete: "street-address", problem: "Add the street and number." })}
    <div class="pair">
      ${field({ name: "shipTo.city", label: "Town or city", autocomplete: "address-level2", problem: "Add the town or city." })}
      ${field({ name: "shipTo.postcode", label: "Postcode", autocomplete: "postal-code", problem: "Add the postcode." })}
    </div>`;

export const readAddress = (data: FormData) => ({
  name: text(data, "shipTo.name"),
  address: text(data, "shipTo.address"),
  city: text(data, "shipTo.city"),
  postcode: text(data, "shipTo.postcode"),
});
