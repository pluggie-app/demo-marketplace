import { FEE_PERCENT } from "../../src/model.ts";
import { html, must, type Html } from "./html.ts";
import type { View, Visit } from "./screens.ts";
import { ApiError, get, send, shared } from "./state.ts";
import { empty, field, icon, onSubmit, text } from "./ui.ts";

interface Page {
  title: string;
  description: string;
  body: string;
}

const inline = (line: string): Html[] =>
  line.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? html`<b>${part}</b>` : html`${part}`));

/** Content is plain text with a few marks, so nothing written in Pluggie can become markup. */
export function prose(body: string): Html {
  return html`${body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block) => {
      const lines = block.split("\n");
      const first = lines[0] ?? "";
      if (first.startsWith("## ")) return html`<h2>${first.slice(3)}</h2>`;
      if (first.startsWith("? "))
        return html`<details><summary>${first.slice(2)}</summary><p>${inline(lines.slice(1).join(" "))}</p></details>`;
      if (lines.every((l) => l.startsWith("- ")))
        return html`<ul>${lines.map((l) => html`<li>${inline(l.slice(2))}</li>`)}</ul>`;
      return html`<p>${inline(lines.join(" "))}</p>`;
    })}`;
}

const load = (visit: Visit): Promise<Page> => get<Page>(`/pages${visit.path}`);

export const page: View = async (visit) => {
  const p = await load(visit);
  return {
    title: p.title,
    body: html`<article class="prose">
      <header><h1>${p.title}</h1><p class="lead">${p.description}</p></header>
      <div>${prose(p.body)}</div>
      <p class="after">
        ${visit.path === "/help" || visit.path === "/shipping"
          ? html`Something else? <a href="/contact">Write to us</a>.`
          : html`<a class="link" href="/shop">Shop everything ${icon("arrow")}</a>`}
      </p>
    </article>`,
  };
};

export const sell: View = async (visit) => {
  const [p, me] = await Promise.all([load(visit), shared.loadMe()]);
  return {
    title: p.title,
    body: html`<header class="page-head tall">
        <h1>${p.title}</h1>
        <p>${p.description}</p>
        <div class="row">
          <a class="button" href="${me.shop ? "/workspace" : "/sell/start"}">${me.shop ? "Go to your workspace" : "Open your shop"}</a>
          <a class="link" href="/demo">Try it as a maker ${icon("arrow")}</a>
        </div>
      </header>
      <figure class="screen">
        <img src="/screens/workspace.webp" alt="A maker's workspace: orders to pack, earnings and pieces on sale" width="1280" height="800" loading="lazy" />
      </figure>
      <section class="sum-line">
        <p><b>$100</b> piece sold</p><span aria-hidden="true">−</span>
        <p><b>$${FEE_PERCENT}</b> Loomhaven keeps</p><span aria-hidden="true">=</span>
        <p><b>$${100 - FEE_PERCENT}</b> you earn</p>
      </section>
      <article class="prose"><div>${prose(p.body)}</div></article>`,
  };
};

export const contact: View = async (visit) => {
  const [p, me] = await Promise.all([load(visit), shared.loadMe()]);
  return {
    title: p.title,
    body: html`<div class="split">
      <article class="prose plain-prose"><header><h1>${p.title}</h1><p class="lead">${p.description}</p></header><div>${prose(p.body)}</div></article>
      <form class="summary stack" id="contact">
        ${field({ name: "name", label: "Name", value: me.visitor?.name ?? "", autocomplete: "name", problem: "Tell us your name.", extra: 'maxlength="100"' })}
        ${field({ name: "email", label: "E-mail", type: "email", value: me.visitor?.email ?? "", autocomplete: "email", problem: "Enter your e-mail address, like you@example.com." })}
        ${field({ name: "message", label: "Message", rows: 6, problem: "Write a message.", extra: 'maxlength="2000"' })}
        <div><button class="button wide" type="submit">Send message</button></div>
      </form>
    </div>`,
    mount(main) {
      const form = must<HTMLFormElement>(main, "#contact");
      onSubmit(form, async (data) => {
        await send("POST", "/contact", {
          name: text(data, "name"),
          email: text(data, "email"),
          message: text(data, "message"),
        });
        const done = document.createElement("div");
        done.className = "summary";
        done.tabIndex = -1;
        done.innerHTML = html`<h2>We have your message</h2><p>Thank you. It is in our inbox.</p>`.text;
        form.replaceWith(done);
        done.focus();
      });
    },
  };
};

const SERVICES: readonly [service: string, does: string][] = [
  ["Catalog", "Holds every piece, its variants, prices and stock, and sets stock aside while somebody pays."],
  ["Collections", "Keep carts, wishlists, addresses, orders, parcels, reviews and workshops."],
  ["Content", "Holds the text of the about, help, shipping and terms pages."],
  ["Auth", "Signs people up and in. Loomhaven never stores a password."],
  ["Payments", "Takes the payment in test mode, and refuses the card that should be refused."],
  ["Media", "Stores the photos makers upload."],
  ["Forms", "Receives what people write on the contact page."],
  ["Notify", "Puts order news in the messages of your account."],
  ["Jobs", "Clears old demo visits and reminds people of a full cart, every hour."],
  ["Webhooks", "Tell other systems that an order was paid or a parcel was sent."],
];

export const built: View = async () => ({
  title: "Built on Pluggie",
  body: html`<article class="prose">
    <header>
      <h1>Built on Pluggie</h1>
      <p class="lead">Loomhaven is one small web app. Pluggie does the work behind it.</p>
    </header>
    <div>
      <dl class="services">${SERVICES.map(([s, does]) => html`<div><dt>${s}</dt><dd>${does}</dd></div>`)}</dl>
      <h2>How it fits together</h2>
      <p>
        Your browser talks only to Loomhaven. Loomhaven checks who you are, then asks Pluggie. The key
        to Pluggie stays on the server and never reaches this page.
      </p>
      <p class="row">
        <a class="link" href="https://pluggie.app" target="_blank" rel="noopener">Visit Pluggie</a>
        <a class="link" href="https://github.com/pluggie-app/demo-marketplace" target="_blank" rel="noopener">Read the code</a>
      </p>
    </div>
  </article>`,
});

export const missing: View = async () => ({
  title: "Page not found",
  body: html`<h1 class="sr">Page not found</h1>
    ${empty("This thread leads nowhere", "The page moved, or the address has a typo.", { href: "/shop", label: "Shop everything" })}`,
});

export const isGone = (err: unknown): boolean => err instanceof ApiError && err.code === "not_found";
