import type { Variant, Vendor } from "../../src/catalogue.ts";
import type { Dispute } from "../../src/disputes.ts";
import type { Earnings, ShopProduct } from "../../src/makers.ts";
import type { Standing } from "../../src/moderation.ts";
import { CARRIERS, FEE_PERCENT, formatMoney, KINDS } from "../../src/model.ts";
import type { Parcel } from "../../src/orders.ts";
import { askToSignIn, badge } from "./account.ts";
import { html, must, put, type Html } from "./html.ts";
import { need, type Screen, type View, type Visit } from "./screens.ts";
import { ApiError, get, send, shared } from "./state.ts";
import { disputeBox, mountTalk } from "./talk.ts";
import {
  choose,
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

interface Bench {
  shop: Vendor;
  products: ShopProduct[];
  parcels: Parcel[];
  earnings: Earnings;
  disputes: Dispute[];
  /** Pieces sent back to a sample workshop, by handle. */
  returned: Record<string, number>;
  /** What staff decided about the shop and its pieces. */
  standing: Standing;
}

const TABS = [
  ["/workspace", "Today"],
  ["/workspace/orders", "Orders"],
  ["/workspace/pieces", "Pieces"],
  ["/workspace/earnings", "Earnings"],
  ["/workspace/shop", "Shop details"],
] as const;

const LOW = 3;
const isDemoMaker = (): boolean => shared.me.visitor?.kind === "demo-maker";

/** Wraps a workspace screen: only somebody who runs a shop gets past here. */
const bench =
  (title: string, draw: (b: Bench, visit: Visit) => Omit<Screen, "title">): View =>
  async (visit) => {
    const me = await shared.loadMe();
    if (!me.visitor) return askToSignIn(visit, title);
    if (!me.shop)
      return {
        title,
        body: html`<h1 class="sr">${title}</h1>
          ${empty("You do not run a shop yet", "Open one, and your orders, stock and earnings live here.", { href: "/sell/start", label: "Open your shop" })}`,
      };
    const b = await get<Bench>("/workspace");
    const { body, mount } = draw(b, visit);
    const page = frame(visit, b.shop, title, body, standingNote(b.standing));
    return { title, body: page, ...(mount ? { mount } : {}) };
  };

const standingNote = ({ state, reason: said }: Pick<Standing, "state" | "reason">): string => {
  const reason = said.replace(/\.$/, "");
  if (state === "suspended")
    return `Loomhaven suspended your shop. The reason: “${reason}”. Shoppers do not see it now. Please still pack the orders you have.`;
  if (state === "declined")
    return `Loomhaven did not open your shop. The reason: “${reason}”. Change your shop details and we look again.`;
  return state === "review"
    ? "Your shop is waiting for a look by Loomhaven. Add pieces now; shoppers see them once it is open."
    : "";
};

const frame = (visit: Visit, shop: Pick<Vendor, "name">, title: string, inner: Html, note = "") =>
  html`<header class="page-head">
      <p class="by">${shop.name}</p>
      <h1>${title}</h1>
    </header>
    <nav class="tabs" aria-label="Workspace">
      ${TABS.map(([href, label]) => html`<a href="${href}" ${visit.path === href ? "aria-current=page" : ""}>${label}</a>`)}
    </nav>
    ${note && html`<p class="note">${note}</p>`}
    ${inner}`;

export const today = bench("Today", ({ products, parcels, earnings: e, disputes }) => {
  const waiting = parcels.filter((p) => p.status === "packing");
  const low = products.filter((p) => p.available <= LOW);
  const asked = disputes.filter((d) => d.status === "waiting_maker").length;
  return {
    body: html`<div class="figures">
        <a href="/workspace/orders"><b>${e.toPack}</b> to pack</a>
        ${asked > 0 && html`<a href="/workspace/orders"><b>${asked}</b> ${asked === 1 ? "buyer waits" : "buyers wait"} for your answer</a>`}
        <a href="/workspace/earnings"><b>${formatMoney(e.earned)}</b> earned</a>
        <a href="/workspace/pieces"
          ><b>${products.length}</b> ${products.length === 1 ? "piece" : "pieces"} on sale</a
        >
      </div>
      <div class="split even">
        <section>
          <h2>Pack next</h2>
          ${
            waiting.length > 0
              ? html`<ul class="rows">
                  ${waiting.slice(0, 5).map((p) => html`<li><a href="/workspace/orders">${p.lines.map((l) => `${l.qty} × ${l.title}`).join(", ")}</a><span class="by">${p.shipTo.city} · ${day(p.placedAt)}</span></li>`)}
                </ul>`
              : html`<p class="quiet-text">Nothing is waiting. New orders appear here.</p>`
          }
        </section>
        <section>
          <h2>Running low</h2>
          ${
            low.length > 0
              ? html`<ul class="rows">
                  ${low.map((p) => html`<li><a href="/workspace/pieces/${p.handle}">${p.title}</a><span class="by">${p.available} left</span></li>`)}
                </ul>`
              : html`<p class="quiet-text">
                  ${products.length > 0 ? `Every piece has more than ${LOW} in stock.` : "Add your first piece to start selling."}
                </p>`
          }
          ${products.length === 0 && html`<a class="button" href="/workspace/pieces/new">Add a piece</a>`}
        </section>
      </div>`,
  };
});

const parcelCard = (p: Parcel, disputes: readonly Dispute[]): Html =>
  html`<section class="parcel" data-parcel="${p.id}">
    <header>
      <h2>${icon("parcel")} ${p.number}</h2>
      ${badge(p.status)}
    </header>
    <div class="parcel-body">
      <ul class="lines">
        ${p.lines.map(
          (l) =>
            html`<li class="line">
              <span class="frame tiny">${picture(l.image, "")}</span>
              <div>
                <h3>${l.title}</h3>
                <p class="by">
                  ${[optionText(l.options), `${l.qty} × ${formatMoney(l.unit)}`].filter(Boolean).join(" · ")}
                </p>
              </div>
              <p class="price">${formatMoney(l.total)}</p>
            </li>`,
        )}
      </ul>
      <div>
        <h3>Send to</h3>
        <p>${p.shipTo.name}<br />${p.shipTo.address}<br />${p.shipTo.city} ${p.shipTo.postcode}</p>
        <p class="by">Ordered ${day(p.placedAt)}${p.shippedAt && `, sent ${day(p.shippedAt)}`}</p>
        ${p.carrier && html`<p class="by">${p.carrier}${p.tracking && ` · ${p.tracking}`}</p>`}
      </div>
    </div>
    ${p.refunded > 0 && html`<p class="note">Loomhaven refunded ${formatMoney(p.refunded)} of this parcel to the buyer.${p.status === "cancelled" && " Do not send it."}</p>`}
    ${
      p.status === "packing" &&
      html`<form class="ship" data-ship="${p.id}">
        <div class="field">
          <label for="c-${p.id}">Travels by</label>
          <select id="c-${p.id}" name="carrier">
            ${CARRIERS.map((c) => html`<option>${c}</option>`)}
          </select>
        </div>
        <div class="field">
          <label for="t-${p.id}">Tracking number <small>optional</small></label>
          <input id="t-${p.id}" name="tracking" maxlength="60" autocomplete="off" />
        </div>
        <button class="button" type="submit">Mark as sent</button>
      </form>`
    }
    ${disputes.filter((d) => d.number === p.number).map((d) => disputeBox(d, "maker", `/workspace/disputes/${d.ref}/messages`))}
  </section>`;

export const parcels = bench("Orders", ({ parcels: all, disputes }, visit) => {
  const card = (p: Parcel): Html => parcelCard(p, disputes);
  const open = all.filter((p) => p.status === "packing");
  const rest = all.filter((p) => p.status !== "packing");
  return {
    body: html`<div class="stack">
      ${isDemoMaker() && html`<p class="hint">In the demo you see your own sample orders only. <a href="/shop?vendor=Kiln+%26+Kin">Order something</a> and it lands here.</p>`}
      <h2>To pack</h2>
      ${open.length > 0 ? open.map(card) : html`<p class="quiet-text">Nothing is waiting. New orders appear here.</p>`}
      ${
        rest.length > 0 &&
        html`<h2>Sent</h2>
          ${rest.map(card)}`
      }
    </div>`,
    mount(main) {
      mountTalk(main, visit.again);
      for (const f of main.querySelectorAll<HTMLFormElement>("[data-ship]"))
        onSubmit(f, async (data) => {
          const parcel = open.find((p) => p.id === f.dataset.ship);
          const old = f.closest(".parcel");
          if (!parcel || !old) throw new Error("the form has no parcel");
          const carrier = text(data, "carrier");
          const tracking = text(data, "tracking");
          const sent = document.createElement("div");
          put(
            sent,
            card({ ...parcel, status: "shipped", carrier, tracking, shippedAt: Date.now() }),
          );
          old.replaceWith(sent);
          try {
            await send("POST", `/workspace/parcels/${parcel.id}/sent`, { carrier, tracking });
          } catch (err) {
            sent.replaceWith(old);
            throw err;
          }
          toast("Marked as sent. The shopper sees it now.");
          visit.again();
        });
    },
  };
});

export const pieces = bench("Pieces", ({ products, returned, standing }) => ({
  body: html`<div class="section-head">
      <p>${products.length} ${products.length === 1 ? "piece" : "pieces"}</p>
      ${!isDemoMaker() && html`<a class="button" href="/workspace/pieces/new">Add a piece</a>`}
    </div>
    ${
      products.length > 0
        ? html`<ul class="orders">
            ${products.map(
              (p) =>
                html`<li>
                  <a href="/workspace/pieces/${p.handle}">
                    <span class="frame tiny">${picture(p.image, "")}</span>
                    <div>
                      <h2>${p.title}</h2>
                      <p class="by">
                        ${p.kind}, ${p.skus.length} ${p.skus.length === 1 ? "variant" : "variants"}
                      </p>
                      ${standing.hidden[p.handle] && html`<p class="by">Hidden by Loomhaven: ${standing.hidden[p.handle]}</p>`}
                    </div>
                    <span class="badge" data-status="${p.available <= LOW ? "cancelled" : ""}"
                      >${p.available + (returned[p.handle] ?? 0)} in stock</span
                    >${returned[p.handle] && html` <small>${returned[p.handle]} came back</small>`}
                    <p class="price">${formatMoney(p.priceFrom)}</p>
                  </a>
                </li>`,
            )}
          </ul>`
        : empty(
            "Nothing on the shelf",
            "Add a piece with a photo, a price and how many you have.",
            { href: "/workspace/pieces/new", label: "Add a piece" },
          )
    }`,
}));

export const earned = bench("Earnings", ({ earnings: e }) => ({
  body: html`<div class="split">
    <section>
      <h2>By piece</h2>
      ${
        e.pieces.length > 0
          ? html`<table>
              <thead>
                <tr>
                  <th scope="col">Piece</th>
                  <th scope="col">Sold</th>
                  <th scope="col">Sales</th>
                </tr>
              </thead>
              <tbody>
                ${e.pieces.map(
                  (p) =>
                    html`<tr>
                      <th scope="row">${p.title}</th>
                      <td>${p.qty}</td>
                      <td>${formatMoney(p.total)}</td>
                    </tr>`,
                )}
              </tbody>
            </table>`
          : html`<p class="quiet-text">Your first sale shows up here.</p>`
      }
    </section>
    <aside class="summary">
      <dl class="sums">
        <div>
          <dt>Sales in ${e.parcels} ${e.parcels === 1 ? "parcel" : "parcels"}</dt>
          <dd>${formatMoney(e.sales)}</dd>
        </div>
        ${
          e.refunded > 0 &&
          html`<div>
            <dt>Refunded to buyers</dt>
            <dd>−${formatMoney(e.refunded)}</dd>
          </div>`
        }
        <div>
          <dt>Loomhaven keeps ${FEE_PERCENT}%</dt>
          <dd>−${formatMoney(e.fee)}</dd>
        </div>
        <div class="total">
          <dt>You earned</dt>
          <dd>${formatMoney(e.earned)}</dd>
        </div>
      </dl>
      <p class="hint">Payments run in test mode, so nothing is paid out.</p>
    </aside>
  </div>`,
}));

const detailFields = (v?: Pick<Vendor, "tagline" | "about" | "city">): Html =>
  html`${field({ name: "city", label: "Town or city", value: v?.city ?? "", autocomplete: "address-level2", problem: "Add your town or city.", extra: 'maxlength="80"' })}
  ${field({ name: "tagline", label: "What you make, in one line", value: v?.tagline ?? "", problem: "Say what you make in one line.", extra: 'maxlength="120"' })}
  ${field({ name: "about", label: "About your work", value: v?.about ?? "", rows: 6, hint: "How you work, with what, and since when.", problem: "Tell people about your work.", extra: 'maxlength="1200"' })}`;

const readDetails = (data: FormData) => ({
  city: text(data, "city"),
  tagline: text(data, "tagline"),
  about: text(data, "about"),
});

export const shopDetails = bench("Shop details", ({ shop, standing }, visit) => ({
  body: isDemoMaker()
    ? html`<div class="narrow left">
        <p class="note">
          The sample workshop keeps its own words. Open your own shop to write yours.
        </p>
        <p><b>${shop.tagline}</b></p>
        <p>${shop.about}</p>
        <a class="link" href="/makers/${shop.slug}">See its page ${icon("arrow")}</a>
      </div>`
    : html`<form class="narrow left stack" id="details">
        ${detailFields(shop)}
        <div class="row">
          <button class="button" type="submit">Save</button>
          ${standing.state === "open" && html`<a class="link" href="/makers/${shop.slug}">See your page ${icon("arrow")}</a>`}
        </div>
      </form>`,
  mount(main) {
    const form = main.querySelector<HTMLFormElement>("#details");
    if (form)
      onSubmit(form, async (data) => {
        await send("PUT", "/workspace/shop", readDetails(data));
        shared.forgetCatalogue();
        toast("Saved.");
        visit.again();
      });
  },
}));

export const openShop: View = async (visit) => {
  const me = await shared.loadMe();
  if (me.shop)
    return {
      title: "Open your shop",
      body: html`<h1 class="sr">Open your shop</h1>
        ${empty(`You run ${me.shop.name}`, "One account runs one shop.", { href: "/workspace", label: "Go to your workspace" })}`,
    };
  if (me.visitor?.kind !== "user")
    return {
      title: "Open your shop",
      body: html`<div class="narrow">
        <h1>Open your shop</h1>
        <p class="lead">A shop belongs to an account, so start with one. It takes a minute.</p>
        <div class="row">
          <a class="button" href="/sign-up?next=/sell/start">Create an account</a>
          <a class="button plain" href="/sign-in?next=/sell/start">Sign in</a>
        </div>
        <p class="hint">
          Want to see the workspace first? <a href="/demo">Try it as a sample maker</a>.
        </p>
      </div>`,
    };
  return {
    title: "Open your shop",
    body: html`<div class="narrow">
      <h1>Open your shop</h1>
      <p class="lead">
        Your shop is private until Loomhaven has looked at it. You can add pieces right away.
      </p>
      <form id="open" class="stack">
        ${field({ name: "name", label: "Shop name", problem: "Name your shop.", extra: 'maxlength="60"', autocomplete: "organization" })}
        ${choose(
          "craft",
          "Craft",
          KINDS.map((k) => ({ value: k, label: k })),
        )}
        ${detailFields()}
        <div><button class="button wide" type="submit">Open shop</button></div>
      </form>
    </div>`,
    mount(main) {
      onSubmit(must(main, "#open"), async (data) => {
        const shop = await send<Vendor>("POST", "/workspace/shop", {
          name: text(data, "name"),
          craft: text(data, "craft"),
          ...readDetails(data),
        });
        shared.set({ shop: { slug: shop.slug, name: shop.name, status: shop.status } });
        toast(`${shop.name} is yours. Add your first piece.`);
        visit.go("/workspace/pieces/new");
      });
    },
  };
};

const dollars = (cents: number): string => (cents / 100).toFixed(2);
const toCents = (value: string): number => Math.round(Number(value) * 100);

/** Scales a photo down in the browser, so a phone picture uploads quickly. */
async function shrink(file: File): Promise<{ type: "image/webp" | "image/jpeg"; data: string }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ApiError("That file could not be read as a photo.", "invalid", {
      photo: "That file could not be read as a photo. Use a JPEG, PNG or WebP.",
    });
  }
  const scale = Math.min(1, 1200 / bitmap.width, 1500 / bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("no canvas");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let url = canvas.toDataURL("image/webp", 0.82);
  if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", 0.82);
  return {
    type: url.startsWith("data:image/webp") ? "image/webp" : "image/jpeg",
    data: url.slice(url.indexOf(",") + 1),
  };
}

export const newPiece: View = async (visit) => {
  const me = await shared.loadMe();
  if (!me.visitor) return askToSignIn(visit, "Add a piece");
  if (!me.shop || isDemoMaker())
    return {
      title: "Add a piece",
      body: html`<h1 class="sr">Add a piece</h1>
        ${empty("Open your own shop first", isDemoMaker() ? "The sample workshop keeps its own pieces." : "Pieces belong to a shop.", { href: "/sell/start", label: "Open your shop" })}`,
    };
  return {
    title: "Add a piece",
    body: html`<p><a class="link" href="/workspace/pieces">All pieces</a></p>
      <h1>Add a piece</h1>
      <form id="piece" class="split">
        <div class="stack">
          ${field({ name: "title", label: "Name", problem: "Name the piece.", extra: 'maxlength="100"' })}
          ${field({ name: "description", label: "Description", rows: 5, hint: "Size, feel, how it is made.", problem: "Describe the piece.", extra: 'maxlength="2000"' })}
          <div class="pair">
            ${choose(
              "kind",
              "Craft",
              KINDS.map((k) => ({ value: k, label: k })),
            )}
            ${field({ name: "material", label: "Material", problem: "Say what it is made of.", extra: 'maxlength="60"' })}
          </div>
          <div class="pair">
            ${field({ name: "price", label: "Price in dollars", type: "number", problem: "Enter a price between 1 and 10,000.", extra: 'min="1" max="10000" step="0.01" inputmode="decimal"' })}
            ${field({ name: "stock", label: "How many of each", type: "number", problem: "Enter a whole number, 0 or more.", extra: 'min="0" max="9999" step="1" inputmode="numeric"' })}
          </div>
          <details class="quiet-box">
            <summary>It comes in several sizes or colours</summary>
            <div class="stack">
              ${field({ name: "optionName", label: "What differs", hint: "For example: colour", optional: true, extra: 'maxlength="30"' })}
              ${field({ name: "optionValues", label: "The choices", hint: "Separate them with commas: moss, clay, chalk", optional: true })}
            </div>
          </details>
        </div>
        <aside class="summary stack">
          <div class="field">
            <label for="f-photo">Photo</label>
            <span class="hint" id="f-photo-h">Upright photos look best.</span>
            <div class="frame" id="preview" hidden></div>
            <input
              id="f-photo"
              name="photo"
              type="file"
              accept="image/*"
              required
              aria-invalid="false"
              aria-describedby="f-photo-h"
              data-error="f-photo-e"
            />
            <p class="problem" id="f-photo-e" data-say="Add a photo of the piece." hidden></p>
          </div>
          <button class="button wide" type="submit">Put it on the shelf</button>
        </aside>
      </form>`,
    mount(main) {
      const file = must<HTMLInputElement>(main, "#f-photo");
      const preview = must(main, "#preview");
      let shown: string | undefined;
      file.addEventListener("change", () => {
        if (shown) URL.revokeObjectURL(shown);
        const chosen = file.files?.[0];
        shown = chosen && URL.createObjectURL(chosen);
        preview.hidden = !shown;
        put(preview, html`${shown && picture(shown, "The photo you chose")}`);
      });
      onSubmit(must(main, "#piece"), async (data) => {
        const photo = file.files?.[0];
        if (!photo) throw new ApiError("Add a photo.", "invalid", { photo: "Add a photo." });
        const name = text(data, "optionName").trim();
        const values = text(data, "optionValues")
          .split(",")
          .map((v) => v.trim())
          .filter(Boolean);
        const { handle } = await send<{ handle: string }>("POST", "/workspace/pieces", {
          title: text(data, "title"),
          description: text(data, "description"),
          kind: text(data, "kind"),
          material: text(data, "material"),
          price: toCents(text(data, "price")),
          stock: Number(text(data, "stock")),
          option: name || values.length > 0 ? { name, values } : null,
          photo: await shrink(photo),
        });
        shared.forgetCatalogue();
        toast("Your piece is on the shelf.");
        visit.go(`/workspace/pieces/${handle}`);
      });
    },
  };
};

export const piece: View = async (visit) => {
  const me = await shared.loadMe();
  if (!me.visitor) return askToSignIn(visit, "Edit piece");
  const handle = need(visit, "handle");
  let found: { product: ShopProduct; variants: Variant[] };
  try {
    found = await get(`/workspace/pieces/${encodeURIComponent(handle)}`);
  } catch (err) {
    if (!(err instanceof ApiError) || !["not_found", "forbidden"].includes(err.code)) throw err;
    return {
      title: "Edit piece",
      body: html`<h1 class="sr">Edit piece</h1>
        ${empty("Not one of your pieces", err.message, { href: "/workspace/pieces", label: "Your pieces" })}`,
    };
  }
  const { product: p, variants } = found;
  const demo = isDemoMaker();
  return {
    title: p.title,
    body: html`<p><a class="link" href="/workspace/pieces">All pieces</a></p>
      <header class="page-head">
        <h1>${p.title}</h1>
        <a class="link" href="/products/${handle}">See it in the shop ${icon("arrow")}</a>
      </header>
      <div class="split">
        <div class="stack">
          <form id="stock">
            <h2>Price and stock</h2>
            ${demo && html`<p class="hint">In the demo, a price stays within 20% of the usual one and stock between 1 and 99.</p>`}
            <table class="stock-table">
              <thead>
                <tr>
                  <th scope="col">Variant</th>
                  <th scope="col">Price in dollars</th>
                  <th scope="col">In stock</th>
                </tr>
              </thead>
              <tbody>
                ${variants.map((v, i) => {
                  const name = optionText(v.options) || "The piece";
                  return html`<tr>
                    <th scope="row">${name}</th>
                    <td>
                      <input
                        name="price-${i}"
                        type="number"
                        min="1"
                        max="10000"
                        step="0.01"
                        inputmode="decimal"
                        required
                        value="${dollars(v.price)}"
                        aria-label="Price of ${name} in dollars"
                      />
                    </td>
                    <td>
                      <input
                        name="stock-${i}"
                        type="number"
                        min="0"
                        max="9999"
                        step="1"
                        inputmode="numeric"
                        required
                        value="${v.available}"
                        aria-label="Stock of ${name}"
                      />
                    </td>
                  </tr>`;
                })}
              </tbody>
            </table>
            <div><button class="button" type="submit">Save price and stock</button></div>
          </form>
          ${
            !demo &&
            html`<form id="words" class="stack">
                <h2>Words</h2>
                ${field({ name: "title", label: "Name", value: p.title, problem: "Name the piece.", extra: 'maxlength="100"' })}
                ${field({ name: "description", label: "Description", value: p.description, rows: 5, problem: "Describe the piece.", extra: 'maxlength="2000"' })}
                ${field({ name: "material", label: "Material", value: p.material, problem: "Say what it is made of.", extra: 'maxlength="60"' })}
                <div><button class="button" type="submit">Save words</button></div>
              </form>
              <section>
                <h2>Take it off the shelf</h2>
                <p>Shoppers no longer see it. Orders already placed stay as they are.</p>
                <button class="button danger" id="retire">Take off the shelf</button>
              </section>`
          }
        </div>
        <aside><div class="frame">${picture(p.image, p.title)}</div></aside>
      </div>`,
    mount(main) {
      onSubmit(must(main, "#stock"), async (data) => {
        const rows = variants.map((v, i) => ({
          sku: v.code,
          price: toCents(text(data, `price-${i}`)),
          stock: Number(text(data, `stock-${i}`)),
        }));
        await send("PUT", `/workspace/pieces/${handle}/stock`, { rows });
        shared.forgetCatalogue();
        toast("Price and stock saved.");
      });
      const words = main.querySelector<HTMLFormElement>("#words");
      if (words)
        onSubmit(words, async (data) => {
          await send("PUT", `/workspace/pieces/${handle}`, {
            title: text(data, "title"),
            description: text(data, "description"),
            material: text(data, "material"),
          });
          shared.forgetCatalogue();
          toast("Saved.");
          visit.again();
        });
      main.querySelector("#retire")?.addEventListener("click", () => {
        void (async () => {
          const yes = await confirmed({
            title: `Take ${p.title} off the shelf?`,
            text: "Shoppers no longer see it, and it leaves your list of pieces.",
            yes: "Take it off",
          });
          if (!yes) return;
          await send("DELETE", `/workspace/pieces/${handle}`);
          shared.forgetCatalogue();
          toast(`${p.title} is off the shelf.`);
          visit.go("/workspace/pieces");
        })().catch((err: unknown) => toast(wordsOf(err)));
      });
    },
  };
};
