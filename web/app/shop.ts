import { detailOf, isOwnArt, pictureOf } from "../../src/art.ts";
import {
  applyQuery,
  facetCounts,
  FACETS,
  readQuery,
  SORTS,
  type BrowseQuery,
} from "../../src/browse.ts";
import type { Variant } from "../../src/catalogue.ts";
import { CARE, COLLECTIONS, formatMoney, KINDS, MAX_QTY, SHIPPING_CENTS } from "../../src/model.ts";
import { REPORT_REASONS } from "../../src/moderation-list.ts";
import type { Rating, Review } from "../../src/reviews.ts";
import type { Line } from "../../src/shopper.ts";
import { cards, makerCard, makerPicture, wishButton } from "./cards.ts";
import { html, must, put, type Html } from "./html.ts";
import { need, type Screen, type View } from "./screens.ts";
import { ApiError, get, send, shared, type Piece, type Shop } from "./state.ts";
import { ask } from "./staff-kit.ts";
import {
  choose,
  empty,
  field,
  icon,
  named,
  optionText,
  picture,
  soon,
  stars,
  text,
  toast,
} from "./ui.ts";

const inOrder = (shop: Shop, handles: readonly string[]): Piece[] =>
  handles.flatMap((h) => shop.products.find((p) => p.handle === h) ?? []);

const SAMPLER = ["harbour-mug", "hearth-throw", "oakstem-lamp", "tideline-ring", "fieldnotes-book"];

function sampler(shop: Shop): Html {
  const chosen = inOrder(shop, SAMPLER);
  for (const p of shop.products) if (chosen.length < 5 && !chosen.includes(p)) chosen.push(p);
  const patch = (name: string) => html`<div class="patch ${name}" aria-hidden="true"></div>`;
  const photo = (p: Piece | undefined, eager = false) =>
    p &&
    html`<a class="photo" href="/products/${p.handle}" aria-label="${p.title} by ${p.vendor}"
      >${picture(p.image, "", eager)}<span>${p.title}</span></a
    >`;
  return html`<div class="sampler">
    ${photo(chosen[0], true)}${patch("stripe")}${photo(chosen[1], true)}
    ${patch("twill")}${photo(chosen[2])}${patch("check")}
    ${photo(chosen[3])}${patch("rib")}${photo(chosen[4])}
  </div>`;
}

export const home: View = async () => {
  const shop = await shared.catalogue();
  const count = (slug: string) => shop.products.filter((p) => p.vendor === slug).length;
  return {
    title: "Handmade goods, straight from the maker",
    body: html`<section class="hero">
        <div class="hero-words">
          <h1>Handmade goods, straight from the maker.</h1>
          <p>
            ${shop.products.length} pieces from ${shop.vendors.length} small workshops. One cart, one
            payment, and each maker packs what they made.
          </p>
          <div class="row">
            <a class="button" href="/shop">Shop everything</a>
            <a class="link" href="/demo">Try the demo ${icon("arrow")}</a>
          </div>
        </div>
        ${sampler(shop)}
      </section>
      <nav class="crafts" aria-label="Shop by craft">
        ${KINDS.map((k) => html`<a href="/shop?kind=${k}">${k}</a>`)}
      </nav>
      ${COLLECTIONS.map((c) => {
        const pieces = inOrder(shop, c.handles);
        return (
          pieces.length > 0 &&
          html`<section class="collection">
            <header>
              <h2>${c.title}</h2>
              <p>${c.blurb}</p>
              <a class="link" href="/collections/${c.slug}">See the collection ${icon("arrow")}</a>
            </header>
            ${cards(pieces.slice(0, 3))}
          </section>`
        );
      })}
      <section class="band">
        <div>
          <h2>Every parcel leaves the bench it was made on.</h2>
          <p>
            An order from three makers comes as three parcels. You pay once, for a flat
            ${formatMoney(SHIPPING_CENTS)} of shipping, and follow each one from your account.
          </p>
          <a class="link" href="/how-it-works">How it works ${icon("arrow")}</a>
        </div>
      </section>
      <section>
        <div class="section-head">
          <h2>The makers</h2>
          <a class="link" href="/makers">Meet them all ${icon("arrow")}</a>
        </div>
        <div class="makers">
          ${shop.vendors.slice(0, 3).map((v) => makerCard(v, count(v.name)))}
        </div>
      </section>
      <section class="two-doors">
        <a href="/sell"
          ><h2>Make things?</h2>
          <p>Open a shop, set your own prices, and pack your own orders.</p>
          <span class="link">Sell on Loomhaven ${icon("arrow")}</span></a
        >
        <a href="/demo"
          ><h2>Looking around?</h2>
          <p>Walk through as a shopper or as a maker, with an account that is ready.</p>
          <span class="link">Try the demo ${icon("arrow")}</span></a
        >
      </section>`,
  };
};

const SORT_NAMES: Record<(typeof SORTS)[number], string> = {
  featured: "Our order",
  "price-asc": "Price, low to high",
  "price-desc": "Price, high to low",
  name: "Name",
};
const FACET_NAMES = { kind: "Craft", vendor: "Maker", material: "Material" } as const;

function filters(shop: Shop, q: BrowseQuery): Html {
  const counts = facetCounts(shop.products, q);
  return html`<form class="filters" id="filters">
    <input name="q" type="hidden" value="${q.q}" />
    ${FACETS.toSorted((a, b) => (a === "kind" ? -1 : b === "kind" ? 1 : 0)).map(
      (key) =>
        html`<fieldset>
          <legend>${FACET_NAMES[key]}</legend>
          <label
            ><input type="radio" name="${key}" value="" ${q[key] ? "" : "checked"} />
            <span>All</span></label
          >
          ${counts[key].map(
            (f) =>
              html`<label
                ><input type="radio" name="${key}" value="${f.value}" ${q[key] === f.value ? "checked" : ""} />
                <span>${f.value}</span> <small>${f.count}</small></label
              >`,
          )}
        </fieldset>`,
    )}
    <fieldset class="range">
      <legend>Price in dollars</legend>
      <label>From <input name="min" inputmode="numeric" size="4" value="${q.min === undefined ? "" : q.min / 100}" /></label>
      <label>to <input name="max" inputmode="numeric" size="4" value="${q.max === undefined ? "" : q.max / 100}" /></label>
    </fieldset>
  </form>`;
}

const results = (found: readonly Piece[]): Html =>
  found.length > 0
    ? cards(found, 4)
    : empty("Nothing matches that", "Take a filter away, or search for something else.", {
        href: "/shop",
        label: "Show everything",
      });

export const browse: View = async (visit) => {
  const shop = await shared.catalogue();
  const q = readQuery(visit.query);
  const found = applyQuery(shop.products, q);
  const byHandle = new Map(shop.products.map((p) => [p.handle, p]));
  const pieces = found.flatMap((p) => byHandle.get(p.handle) ?? []);
  const heading = q.q ? `Results for “${q.q}”` : (q.kind ?? q.vendor ?? "Everything");
  const chosen = [q.kind, q.vendor, q.material, q.min, q.max].filter((x) => x !== undefined).length;
  return {
    title: heading === "Everything" ? "Shop everything" : heading,
    body: html`<div class="shop">
      <header class="page-head">
        <h1>${heading}</h1>
        <p role="status">${pieces.length} ${pieces.length === 1 ? "piece" : "pieces"}</p>
      </header>
      <details class="filter-box" ${innerWidth > 860 ? "open" : ""}>
        <summary>Filter${chosen > 0 && ` (${chosen})`}</summary>
        ${filters(shop, q)}
      </details>
      <div>
        <div class="toolbar">
          ${chosen > 0 || q.q ? html`<a class="link" href="/shop">Clear filters</a>` : html`<span></span>`}
          <label
            >Sort by
            <select id="sort">
              ${SORTS.map((s) => html`<option value="${s}" ${s === q.sort ? "selected" : ""}>${SORT_NAMES[s]}</option>`)}
            </select></label
          >
        </div>
        ${results(pieces)}
      </div>
    </div>`,
    mount(main) {
      const form = must<HTMLFormElement>(main, "#filters");
      const sort = must<HTMLSelectElement>(main, "#sort");
      const apply = (): void => {
        const next = new URLSearchParams();
        for (const [k, v] of new FormData(form))
          if (typeof v === "string" && v.trim()) next.set(k, v.trim());
        if (sort.value !== "featured") next.set("sort", sort.value);
        const search = next.toString();
        visit.go(`/shop${search && `?${search}`}`, "replace");
      };
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        apply();
      });
      form.addEventListener("change", apply);
      sort.addEventListener("change", apply);
    },
  };
};

const lost = (title: string, text: string): Screen => ({
  title,
  body: html`<h1 class="sr">${title}</h1>
    ${empty(title, text, { href: "/shop", label: "Shop everything" })}`,
});

export const collection: View = async (visit) => {
  const c = COLLECTIONS.find((x) => x.slug === visit.params.slug);
  if (!c) return lost("No such collection", "It may have been taken down.");
  const shop = await shared.catalogue();
  return {
    title: c.title,
    body: html`<header class="page-head tall">
        <h1>${c.title}</h1>
        <p>${c.blurb}</p>
      </header>
      ${cards(inOrder(shop, c.handles), 4)}
      <nav class="crafts" aria-label="Other collections">
        ${COLLECTIONS.filter((x) => x !== c).map((x) => html`<a href="/collections/${x.slug}">${x.title}</a>`)}
      </nav>`,
  };
};

export const makers: View = async () => {
  const shop = await shared.catalogue();
  return {
    title: "The makers",
    body: html`<header class="page-head tall">
        <h1>The makers</h1>
        <p>Each piece names the workshop it came from. These are the people at the bench.</p>
      </header>
      <div class="makers">
        ${shop.vendors.map((v) => makerCard(v, shop.products.filter((p) => p.vendor === v.name).length))}
      </div>`,
  };
};

export const maker: View = async (visit) => {
  const shop = await shared.catalogue();
  const v = shop.vendors.find((x) => x.slug === visit.params.slug);
  if (!v) return lost("No such maker", "This workshop is not on Loomhaven.");
  const own = shop.products.filter((p) => p.vendor === v.name);
  return {
    title: v.name,
    body: html`<header class="maker-head">
        <div class="frame wide">${makerPicture(v)}</div>
        <div>
          <p class="by">${v.craft}${v.craft && v.city && " · "}${v.city}</p>
          <h1>${v.name}</h1>
          <p class="lead">${v.tagline}</p>
          <p>${v.about}</p>
          ${v.status === "sample" && html`<p class="note">Sample workshop, made up for this demonstration.</p>`}
        </div>
      </header>
      <h2>From this bench</h2>
      ${own.length > 0 ? cards(own) : empty("Nothing on the shelf yet", "Come back soon, or look at the other makers.")}`,
  };
};

interface ProductAnswer {
  product: Piece;
  variants: Variant[];
  rating: Rating | null;
  reviews: (Review & { mine: boolean })[];
}

const matches = (v: Variant, options: Record<string, string>): boolean =>
  Object.entries(options).every(([k, value]) => v.options[k] === value);

function stockWords(v: Variant): Html {
  if (v.available <= 0) return html`<p class="stock out">Sold out</p>`;
  if (v.available <= 3) return html`<p class="stock low">Only ${v.available} left</p>`;
  return html`<p class="stock">In stock, ready to pack</p>`;
}

function openReport(kind: string, target: string): void {
  ask(
    kind === "piece" ? "Report this piece" : "Report this review",
    html`${choose("reason", "What is wrong", named(REPORT_REASONS), kind === "piece" ? "copied" : "rude")}
    ${field({ name: "text", label: "Tell us more", rows: 3, optional: true, extra: 'maxlength="500"' })}`,
    "Send report",
    false,
    async (data) => {
      await send("POST", "/reports", {
        kind,
        target,
        reason: text(data, "reason"),
        text: text(data, "text"),
      });
      toast("Thank you. Loomhaven staff will look at it.");
    },
  );
}

export const product: View = async (visit) => {
  const handle = need(visit, "handle");
  let answer: ProductAnswer;
  let shop: Shop;
  try {
    [answer, shop] = await Promise.all([
      get<ProductAnswer>(`/products/${encodeURIComponent(handle)}`),
      shared.catalogue(),
    ]);
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_found")
      return lost("That piece is gone", "The maker may have sold the last one or taken it down.");
    throw err;
  }
  const { product: p, variants, reviews } = answer;
  const start = variants.find((v) => v.available > 0) ?? variants[0];
  if (!start) return lost("That piece is not ready", "The maker has not priced it yet.");
  const vendor = shop.vendors.find((v) => v.name === p.vendor);
  const more = shop.products.filter((x) => x.vendor === p.vendor && x.handle !== handle).slice(0, 4);
  const imageOf = (v: Variant): string => pictureOf(p, v.options);
  const choices = p.options.filter((o) => o.values.length > 1);
  const care = KINDS.find((k) => k === p.kind);
  const me = await shared.loadMe();
  const canReport = !!me.visitor && !me.staff;

  return {
    title: `${p.title} by ${p.vendor}`,
    body: html`<div class="product">
        <div class="gallery">
          <div class="frame" id="photo">${picture(imageOf(start), `${p.title}, ${optionText(start.options) || p.material}`, true)}</div>
          ${isOwnArt(p.image) && html`<div class="frame small">${picture(detailOf(p.handle), `Close view of the ${p.title.toLowerCase()}`)}</div>`}
        </div>
        <form class="buy" id="buy">
          <p class="by"><a href="/makers/${vendor?.slug ?? ""}">${p.vendor}</a></p>
          <h1>${p.title}</h1>
          ${answer.rating && html`<a class="quiet" href="#reviews">${stars(answer.rating)}</a>`}
          <p class="price big" id="price">${formatMoney(start.price)}</p>
          <p>${p.description}</p>
          ${choices.map(
            (o) =>
              html`<fieldset class="choices">
                <legend>${o.name}</legend>
                ${o.values.map(
                  (value) =>
                    html`<label
                      ><input type="radio" name="${o.name}" value="${value}" ${start.options[o.name] === value ? "checked" : ""} /><span>${value}</span></label
                    >`,
                )}
              </fieldset>`,
          )}
          <div id="stock" role="status">${stockWords(start)}</div>
          <div class="row buy-row">
            <label class="qty"
              ><span class="sr">How many</span>
              <select name="qty">
                ${Array.from({ length: 6 }, (_, i) => html`<option>${i + 1}</option>`)}
              </select></label
            >
            <button class="button wide" id="add" ${start.available > 0 ? "" : "disabled"}>Add to cart</button>
            ${wishButton(p.handle, p.title)}
          </div>
          <dl class="facts">
            <div><dt>Made of</dt><dd>${p.material}</dd></div>
            ${care && html`<div><dt>Care</dt><dd>${CARE[care]}</dd></div>`}
            <div>
              <dt>Delivery</dt>
              <dd>
                Packed by ${p.vendor}. ${formatMoney(SHIPPING_CENTS)} for the whole order.
                <a href="/shipping">Shipping and returns</a>
              </dd>
            </div>
          </dl>
          ${canReport && html`<p class="by"><button type="button" class="link" data-report="piece" data-target="${p.handle}">Report this piece</button></p>`}
        </form>
      </div>
      <section id="reviews" class="reviews">
        <h2>What buyers say</h2>
        ${
          reviews.length > 0
            ? html`<ul>
                ${reviews.map(
                  (r) =>
                    html`<li>
                      <span class="stars" style="--of:${r.rating / 5}" role="img" aria-label="${r.rating} out of 5"></span>
                      <h3>${r.title}</h3>
                      <p>${r.body}</p>
                      <p class="by">${r.name}${r.mine && " · your review"}${canReport && !r.mine && html` · <button type="button" class="link" data-report="review" data-target="${r.id}">Report</button>`}</p>
                    </li>`,
                )}
              </ul>`
            : html`<p class="quiet-text">
                No reviews yet. Only people who bought this piece can write one, so the first will be
                a real one.
              </p>`
        }
      </section>
      ${
        more.length > 0 &&
        html`<section>
          <div class="section-head">
            <h2>More from ${p.vendor}</h2>
            ${vendor && html`<a class="link" href="/makers/${vendor.slug}">Visit the workshop ${icon("arrow")}</a>`}
          </div>
          ${cards(more)}
        </section>`
      }`,
    mount(main) {
      const form = must<HTMLFormElement>(main, "#buy");
      const add = must<HTMLButtonElement>(main, "#add");
      let picked = start;
      main.addEventListener("click", (e) => {
        const button =
          e.target instanceof Element ? e.target.closest<HTMLElement>("[data-report]") : null;
        if (button) openReport(button.dataset.report ?? "", button.dataset.target ?? "");
      });
      form.addEventListener("change", () => {
        const data = new FormData(form);
        const options = Object.fromEntries(choices.map((o) => [o.name, String(data.get(o.name))]));
        const next = variants.find((v) => matches(v, options));
        if (!next || next === picked) return;
        const image = imageOf(next);
        if (image !== imageOf(picked))
          put(must(main, "#photo"), picture(image, `${p.title}, ${optionText(next.options)}`, true));
        picked = next;
        must(main, "#price").textContent = formatMoney(next.price);
        put(must(main, "#stock"), stockWords(next));
        add.disabled = next.available <= 0;
      });
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const qty = Number(new FormData(form).get("qty"));
        const before = shared.me.cart;
        const sku = picked.code;
        const have = before.find((l) => l.sku === sku)?.qty ?? 0;
        if (have + qty > Math.min(MAX_QTY, picked.available))
          return toast(
            have > 0
              ? `You already have ${have} in your cart, and ${picked.available} are in stock.`
              : `Only ${picked.available} in stock.`,
          );
        shared.set({ cart: [...before.filter((l) => l.sku !== sku), { sku, qty: have + qty }] });
        toast(`${p.title} is in your cart.`, { href: "/cart", label: "View cart" });
        void soon(
          send<{ cart: Line[] }>("POST", "/cart", { sku, qty }).then((r) => shared.set({ cart: r.cart })),
          () => shared.set({ cart: before }),
        );
      });
    },
  };
};

export const wishlist: View = async () => {
  const [shop, me] = await Promise.all([shared.catalogue(), shared.loadMe()]);
  const kept = inOrder(shop, me.wishes);
  return {
    title: "Wishlist",
    body: html`<header class="page-head"><h1>Wishlist</h1></header>
      ${
        kept.length > 0
          ? cards(kept)
          : empty("Nothing kept yet", "Press the heart on a piece to find it here again.", {
              href: "/shop",
              label: "Shop everything",
            })
      }`,
  };
};
