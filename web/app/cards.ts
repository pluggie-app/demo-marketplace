import { makerArt } from "../../src/art.ts";
import type { Vendor } from "../../src/catalogue.ts";
import { formatMoney } from "../../src/model.ts";
import { html, type Html } from "./html.ts";
import { send, shared, type Piece } from "./state.ts";
import { icon, picture, soon, stars } from "./ui.ts";

export const wishButton = (handle: string, title: string): Html => {
  const on = shared.me.wishes.includes(handle);
  return html`<button type="button" class="wish" data-wish="${handle}" aria-pressed="${on ? "true" : "false"}" aria-label="Keep ${title} on your wishlist">
    ${icon("heart")}
  </button>`;
};

export const card = (p: Piece, eager = false): Html =>
  html`<article class="card">
    <a href="/products/${p.handle}">
      <div class="frame">${picture(p.image, "", eager)}</div>
      <h3>${p.title}</h3>
      <p class="by">${p.vendor}</p>
      <p class="price">${p.skus.length > 1 && "from "}${formatMoney(p.priceFrom)}</p>
      ${stars(p.rating)}
    </a>
    ${wishButton(p.handle, p.title)}
  </article>`;

export const cards = (products: readonly Piece[], eager = 0): Html =>
  html`<div class="cards">${products.map((p, i) => card(p, i < eager))}</div>`;

/** Workshops without a picture of their own show cloth in their craft's colour. */
const DRAWN = new Set([
  "kiln-and-kin",
  "threadwell",
  "ember-lane",
  "inkleaf-press",
  "saltmarsh-silver",
]);
export const makerPicture = (v: Vendor): Html =>
  DRAWN.has(v.slug)
    ? html`<img src="${makerArt(v.slug)}" alt="" width="1600" height="1000" loading="lazy" decoding="async" />`
    : html`<div class="cloth" data-craft="${v.craft}"></div>`;

export const makerCard = (v: Vendor, pieces: number): Html =>
  html`<a class="maker-card" href="/makers/${v.slug}">
    <div class="frame wide">${makerPicture(v)}</div>
    <p class="by">${v.craft}${v.craft && v.city && " · "}${v.city}</p>
    <h3>${v.name}</h3>
    <p>${v.tagline}</p>
    <p class="count">${pieces} ${pieces === 1 ? "piece" : "pieces"}</p>
  </a>`;

/** Hearts work the same on every screen: they change at once and go back if the shop refuses. */
export function listenForWishes(): void {
  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const button = e.target.closest<HTMLElement>("[data-wish]");
    const handle = button?.dataset.wish;
    if (!button || !handle) return;
    const before = shared.me.wishes;
    const on = !before.includes(handle);
    const show = (state: boolean): void => {
      for (const b of document.querySelectorAll(`[data-wish="${CSS.escape(handle)}"]`))
        b.setAttribute("aria-pressed", String(state));
    };
    shared.set({ wishes: on ? [...before, handle] : before.filter((h) => h !== handle) });
    show(on);
    void soon(
      send<{ wishes: string[] }>("PUT", `/wishlist/${encodeURIComponent(handle)}`, { on }),
      () => {
        shared.set({ wishes: before });
        show(!on);
      },
    );
  });
}
