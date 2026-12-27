import {
  DESK_VIEWS,
  deskList,
  readDeskQuery,
  writeDeskQuery,
  type DeskQuery,
  type DeskView,
} from "../../src/desk-list.ts";
import type { DeskRow, Note, OrderFile } from "../../src/desk.ts";
import { formatMoney } from "../../src/model.ts";
import type { Refund } from "../../src/refunds.ts";
import type { Permission } from "../../src/staff.ts";
import { askToSignIn, badge } from "./account.ts";
import { html, must, put, type Html } from "./html.ts";
import { need, type Screen, type View, type Visit } from "./screens.ts";
import { ApiError, get, send, shared, type Me } from "./state.ts";
import { empty, field, onSubmit, optionText, picture, soon, text, toast, wordsOf } from "./ui.ts";

/** The staff area: the marketplace's back office. */

type Staff = NonNullable<Me["staff"]>;

const LINKS: readonly { href: string; label: string; needs: Permission }[] = [
  { href: "/staff/orders", label: "Orders", needs: "orders.read" },
];

const when = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
export const moment = (at: number): Html =>
  html`<time datetime="${new Date(at).toISOString()}">${when.format(at)}</time>`;

const frame = (visit: Visit, staff: Staff, title: string, body: Html, actions?: Html): Html =>
  html`<div class="desk">
    <aside class="rail">
      <a class="rail-brand" href="/staff/orders"><img src="/favicon.svg" alt="" width="26" height="26" /><span>Loomhaven<small>Staff</small></span></a>
      <nav aria-label="Staff">
        ${LINKS.filter((l) => staff.may.includes(l.needs)).map(
          (l) =>
            html`<a href="${l.href}" ${visit.path.startsWith(l.href) || (visit.path === "/staff" && l === LINKS[0]) ? "aria-current=page" : ""}>${l.label}</a>`,
        )}
      </nav>
      <p class="rail-me"><b>${staff.name}</b>${staff.roleName !== staff.name && html`<span>${staff.roleName}</span>`}<a href="/">Open the shop</a></p>
    </aside>
    <div class="desk-main">
      <header class="desk-head"><h1>${title}</h1>${actions}</header>
      ${body}
    </div>
  </div>`;

/** A staff page; whoever has no staff role gets a way in, or a plain no. */
function desk(
  title: string,
  draw: (visit: Visit, staff: Staff) => Promise<Screen & { actions?: Html }>,
): View {
  return async (visit) => {
    const { visitor, staff } = await shared.loadMe();
    if (!visitor) return askToSignIn(visit, "Staff");
    if (!staff)
      return {
        title,
        body: html`<h1 class="sr">Staff</h1>${empty("This is the staff area", "Your account does not work at Loomhaven. In the demo you can enter as staff.", { href: "/demo", label: "Try the demo" })}`,
      };
    const screen = await draw(visit, staff);
    return { ...screen, body: frame(visit, staff, screen.title, screen.body, screen.actions) };
  };
}

const VIEW_NAMES: Record<DeskView, string> = {
  all: "All",
  waiting: "Refund to approve",
  late: "Late",
  packing: "Being packed",
  sent: "On the way",
  arrived: "Arrived",
  refunded: "Refunded",
  cancelled: "Cancelled",
};
const ORDER_COLUMNS = ["Order", "Placed", "Buyer", "Makers", "Pieces", "Total", "Status"];

const flags = (o: DeskRow): Html =>
  html`${o.late && html`<span class="flag bad">Late</span>`}${o.waiting > 0 && html`<span class="flag">Refund to approve</span>`}${o.refunded > 0 && o.status !== "cancelled" && html`<span class="flag quiet">−${formatMoney(o.refunded)}</span>`}`;

const orderRow = (o: DeskRow): Html =>
  html`<tr>
    <th scope="row"><a href="/staff/orders/${o.number}">${o.number}</a></th>
    <td data-label="Placed">${moment(o.placedAt)}</td>
    <td data-label="Buyer">${o.buyer}<small>${o.city}</small></td>
    <td data-label="Makers">${o.makers.join(", ")}</td>
    <td data-label="Pieces" class="num">${o.pieces}</td>
    <td data-label="Total" class="num">${formatMoney(o.total)}</td>
    <td data-label="Status"><span class="marks">${badge(o.status)}${flags(o)}</span></td>
  </tr>`;

export const orders = desk("Orders", async (visit) => {
  const { orders: rows } = await get<{ orders: DeskRow[] }>("/staff/orders");
  const makers = [...new Set(rows.flatMap((o) => o.makers))].sort();
  let query = readDeskQuery(visit.query);
  return {
    title: "Orders",
    body: html`<form class="desk-filters" role="search" id="filters">
        <label class="sr" for="desk-q">Search orders</label>
        <input id="desk-q" name="q" type="search" value="${query.q}" placeholder="Order, buyer, piece or tracking number" autocomplete="off" />
        <label class="sr" for="desk-maker">Maker</label>
        <select id="desk-maker" name="maker">
          <option value="">Every maker</option>
          ${makers.map((m) => html`<option ${m === query.maker ? "selected" : ""}>${m}</option>`)}
        </select>
        <label class="sr" for="desk-sort">Sort</label>
        <select id="desk-sort" name="sort">
          ${(
            [
              ["newest", "Newest first"],
              ["oldest", "Oldest first"],
              ["total", "Highest total first"],
            ] as const
          ).map(([value, label]) => html`<option value="${value}" ${value === query.sort ? "selected" : ""}>${label}</option>`)}
        </select>
      </form>
      <div class="views" id="views" role="group" aria-label="Show"></div>
      <p class="sr" role="status" id="found"></p>
      <div id="list"></div>`,
    mount(main) {
      const form = must<HTMLFormElement>(main, "#filters");
      const draw = (): void => {
        const { rows: shown, counts } = deskList(rows, query);
        put(
          must(main, "#views"),
          html`${DESK_VIEWS.filter((v) => counts[v] > 0 || v === "all" || v === query.view).map(
            (v) =>
              html`<button type="button" data-view="${v}" aria-pressed="${String(v === query.view)}">${VIEW_NAMES[v]} <span>${counts[v]}</span></button>`,
          )}`,
        );
        must(main, "#found").textContent = `${shown.length} orders`;
        put(
          must(main, "#list"),
          shown.length > 0
            ? html`<table class="grid orders-grid">
                <thead><tr>${ORDER_COLUMNS.map((c) => html`<th scope="col" ${c === "Total" || c === "Pieces" ? "class=num" : ""}>${c}</th>`)}</tr></thead>
                <tbody>${shown.map(orderRow)}</tbody>
              </table>`
            : html`<div class="nothing"><p>No order fits.</p><button type="button" class="button plain" id="clear">Clear search and filters</button></div>`,
        );
      };
      const change = (next: Partial<DeskQuery>): void => {
        query = { ...query, ...next };
        history.replaceState(history.state, "", `${location.pathname}${writeDeskQuery(query)}`);
        draw();
      };
      const read = (): void => {
        const data = new FormData(form);
        const { sort } = readDeskQuery(new URLSearchParams({ sort: text(data, "sort") }));
        change({ q: text(data, "q"), maker: text(data, "maker"), sort });
      };
      form.addEventListener("input", read);
      form.addEventListener("submit", (e) => e.preventDefault());
      main.addEventListener("click", (e) => {
        if (!(e.target instanceof Element)) return;
        const view = e.target.closest<HTMLElement>("[data-view]")?.dataset.view;
        if (view) {
          change(readDeskQuery(new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(writeDeskQuery(query))), view })));
          must(main, `[data-view="${view}"]`).focus();
        }
        if (e.target.closest("#clear")) {
          form.reset();
          for (const el of form.querySelectorAll("input, select"))
            if (el instanceof HTMLInputElement) el.value = "";
            else if (el instanceof HTMLSelectElement) el.selectedIndex = 0;
          change({ q: "", view: "all", maker: "", sort: "newest" });
          must(main, "#desk-q").focus();
        }
        // The whole row leads to the order; the link in it serves the keyboard.
        const row = e.target.closest("tbody tr");
        if (row && !e.target.closest("a, button") && getSelection()?.isCollapsed)
          row.querySelector("a")?.click();
      });
      draw();
    },
  };
});

const REFUND_STATUS: Record<Refund["status"], string> = {
  waiting: "Waits for a manager",
  pending: "On its way",
  done: "Paid back",
  declined: "Declined",
};

const parcelBlock = (p: OrderFile["order"]["parcels"][number]): Html =>
  html`<section class="slab">
    <header>
      <h3>${p.maker}</h3>
      ${badge(p.status)}${p.late && html`<span class="flag bad">Late</span>`}
      <span class="push">${p.carrier && `${p.carrier} ${p.tracking}`}</span>
    </header>
    <table class="grid lines-grid">
      <thead class="sr"><tr><th scope="col">Piece</th><th scope="col">Quantity</th><th scope="col">Price</th></tr></thead>
      <tbody>
        ${p.lines.map(
          (l) =>
            html`<tr>
              <td><span class="thing"><span class="frame tiny">${picture(l.image, "")}</span><span><a href="/products/${l.handle}">${l.title}</a><small>${[optionText(l.options), l.sku].filter(Boolean).join(" · ")}</small></span></span></td>
              <td class="num">${l.qty} × ${formatMoney(l.unit)}</td>
              <td class="num">${formatMoney(l.total)}</td>
            </tr>`,
        )}
      </tbody>
    </table>
    ${p.refunded > 0 && html`<p class="slab-foot">Refunded from this parcel <b>${formatMoney(p.refunded)}</b></p>`}
  </section>`;

const waitingBlock = (r: Refund, mayDecide: boolean): Html =>
  html`<section class="decide" data-refund="${r.id}">
    <div>
      <h2>${r.cancels ? "Cancel and refund" : "Refund"} ${formatMoney(r.amount)}?</h2>
      <p>“${r.reason}”</p>
      <p class="hint">Asked by ${r.askedBy}, ${moment(r.askedAt)}</p>
    </div>
    ${
      mayDecide
        ? html`<div class="row"><button class="button" data-approve>Approve</button><button class="button plain" data-decline>Decline</button></div>`
        : html`<p class="flag">Waits for a marketplace manager</p>`
    }
  </section>`;

const noteItem = (n: Note): Html =>
  html`<li><p>${n.text}</p><p class="hint">${n.author}, ${moment(n.at)}</p></li>`;

export const order = desk("Order", async (visit, staff) => {
  const number = need(visit, "number");
  const path = `/staff/orders/${encodeURIComponent(number)}`;
  let file: OrderFile;
  try {
    file = await get<OrderFile>(path);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== "not_found") throw err;
    return {
      title: "Order",
      body: empty("No such order", `There is no order ${number}.`, { href: "/staff/orders", label: "All orders" }),
    };
  }
  return {
    title: `Order ${number}`,
    body: html`<div id="file"></div>`,
    mount(main) {
      const root = must(main, "#file");
      const draw = (next: OrderFile): void => {
        file = next;
        put(root, orderBody(file));
        const form = must<HTMLFormElement>(root, "#note");
        onSubmit(form, async (data) => {
          const note = { author: staff.name, role: staff.role, text: text(data, "text"), at: Date.now() };
          const before = file;
          draw({ ...file, notes: [note, ...file.notes] });
          must(root, "#f-text").focus();
          await soon(send("POST", `${path}/notes`, { text: note.text }), () => {
            draw(before);
            must<HTMLTextAreaElement>(root, "#f-text").value = note.text;
          });
        });
      };
      root.addEventListener("click", (e) => {
        const button = e.target instanceof Element ? e.target.closest("button") : null;
        if (!button) return;
        if (button.id === "refund") openRefund(file, staff, path, draw);
        if (button.id === "cancel") openCancel(file, staff, path, draw);
        const id = button.closest<HTMLElement>("[data-refund]")?.dataset.refund;
        if (id && button.matches("[data-approve]")) approve(button, `${path}/refunds/${id}/decision`, draw);
        if (id && button.matches("[data-decline]")) openDecline(`${path}/refunds/${id}/decision`, draw);
      });
      draw(file);
    },
  };
});

function approve(button: Element, path: string, done: (file: OrderFile) => void): void {
  if (button.getAttribute("aria-busy") === "true") return;
  button.setAttribute("aria-busy", "true");
  send<OrderFile>("POST", path, { approve: true })
    .then((file) => {
      done(file);
      toast("Approved. The money is on its way back.");
    })
    .catch((err: unknown) => {
      button.removeAttribute("aria-busy");
      toast(wordsOf(err));
    });
}

function orderBody(f: OrderFile): Html {
  const { order: o, buyer, payment, may } = f;
  const waiting = f.refunds.filter((r) => r.status === "waiting");
  const decided = f.refunds.filter((r) => r.status !== "waiting");
  return html`<div class="order-line">
      <a href="/staff/orders">All orders</a>
      ${badge(o.status)}
      <span>Placed ${moment(o.placedAt)}</span>
      <span class="row push">
        ${may.refund && html`<button type="button" class="button plain" id="refund">Refund</button>`}
        ${may.cancel && html`<button type="button" class="button danger" id="cancel">Cancel order</button>`}
      </span>
    </div>
    ${waiting.map((r) => waitingBlock(r, may.decide))}
    <div class="file">
      <div class="file-main">
        <h2>${o.parcels.length === 1 ? "One parcel" : `${o.parcels.length} parcels`}</h2>
        ${o.parcels.map(parcelBlock)}
        <h2>Payment</h2>
        <dl class="tally">
          <div><dt>Paid</dt><dd>${formatMoney(payment.paid)}</dd></div>
          <div><dt>of that, shipping</dt><dd>${formatMoney(o.shipping)}</dd></div>
          <div><dt>Refunded</dt><dd>${formatMoney(payment.refunded)}</dd></div>
          <div><dt>Kept</dt><dd>${formatMoney(payment.paid - payment.refunded)}</dd></div>
        </dl>
        <p class="hint">Test card. ${payment.reference && html`Payment <span class="code">${payment.reference}</span>`}</p>
        ${
          decided.length > 0 &&
          html`<table class="grid refunds-grid">
            <caption>Refunds</caption>
            <thead><tr><th scope="col">When</th><th scope="col">Why</th><th scope="col">Who</th><th scope="col">Status</th><th scope="col" class="num">Amount</th></tr></thead>
            <tbody>${decided.map(
              (r) =>
                html`<tr><td data-label="When">${moment(r.doneAt ?? r.askedAt)}</td><td data-label="Why">${r.reason}</td><td data-label="Who">${r.askedBy}${r.decidedBy && html`<small>${r.status === "declined" ? "declined" : "approved"} by ${r.decidedBy}</small>`}</td><td data-label="Status">${REFUND_STATUS[r.status]}</td><td data-label="Amount" class="num">${formatMoney(r.amount)}</td></tr>`,
            )}</tbody>
          </table>`
        }
      </div>
      <aside class="file-side">
        <section>
          <h2>Buyer</h2>
          <p><b>${buyer.name}</b>${o.shipTo && html`<br />${o.shipTo.address}<br />${o.shipTo.city} ${o.shipTo.postcode}`}</p>
          <p class="hint">${buyer.orders} ${buyer.orders === 1 ? "order" : "orders"}, ${formatMoney(buyer.spent)} spent${buyer.refunded > 0 && `, ${formatMoney(buyer.refunded)} refunded`}</p>
        </section>
        <section>
          <h2>Staff notes</h2>
          <form id="note" class="stack">
            ${field({ name: "text", label: "Add a note", hint: "The buyer and the makers never see it.", rows: 2, problem: "Write a note first." })}
            <div><button class="button plain" type="submit">Save note</button></div>
          </form>
          <ul class="notes">${f.notes.map(noteItem)}</ul>
        </section>
        <section>
          <h2>Timeline</h2>
          <ol class="thread">${f.timeline.map((m) => html`<li class="${m.tone}"><b>${m.what}</b>${m.detail && html`<span>${m.detail}</span>`}<span class="hint">${moment(m.at)}</span></li>`)}</ol>
        </section>
      </aside>
    </div>`;
}

/** A form in a dialog that closes when the server has said yes. */
function ask(
  title: string,
  inner: Html,
  yes: string,
  danger: boolean,
  run: (data: FormData) => Promise<void>,
): HTMLDialogElement {
  const dialog = document.createElement("dialog");
  dialog.className = "ask wide-ask";
  dialog.setAttribute("aria-labelledby", "ask-title");
  put(
    dialog,
    html`<form class="stack">
      <h2 id="ask-title">${title}</h2>
      ${inner}
      <div class="row end">
        <button type="button" class="button plain" data-close>Go back</button>
        <button type="submit" class="button ${danger ? "danger" : ""}">${yes}</button>
      </div>
    </form>`,
  );
  document.body.append(dialog);
  must(dialog, "[data-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  onSubmit(must<HTMLFormElement>(dialog, "form"), async (data) => {
    await run(data);
    dialog.close();
  });
  dialog.showModal();
  return dialog;
}

const reasonField = (hint: string): Html =>
  field({
    name: "reason",
    label: "Reason",
    hint,
    rows: 2,
    problem: "Say why, in a few words.",
    extra: 'minlength="3" maxlength="300"',
  });

const cents = (value: string): number => Math.round(Number(value) * 100);

function openRefund(f: OrderFile, staff: Staff, path: string, done: (f: OrderFile) => void): void {
  const { left } = f.payment;
  const names = new Map(f.order.parcels.map((p) => [p.id, `Parcel from ${p.maker}`]));
  const all = Object.values(left).reduce((sum, c) => sum + c, 0);
  const parts = [
    ["all", "Everything that is left", all] as const,
    ...Object.entries(left).map(([id, c]) => [id, names.get(id) ?? "Shipping", c] as const),
  ];
  const key = crypto.randomUUID();
  const dialog = ask(
    "Refund",
    html`<div class="field">
        <label for="f-part">What to refund</label>
        <select id="f-part" name="part">${parts.map(([id, name, c]) => html`<option value="${id}">${name}, ${formatMoney(c)}</option>`)}</select>
      </div>
      ${field({ name: "amount", label: "Amount in dollars", type: "number", value: (all / 100).toFixed(2), problem: "Write an amount up to what is left.", extra: 'inputmode="decimal" min="0.01" step="0.01"' })}
      ${reasonField("The buyer reads this in their messages and on the order.")}
      <p class="note" id="limit" hidden>This goes to a manager first: you can refund up to ${formatMoney(staff.refundLimit ?? 0)} of one order.</p>`,
    "Refund",
    false,
    async (data) => {
      const part = text(data, "part");
      const next = await send<OrderFile>("POST", `${path}/refunds`, {
        part,
        ...(part === "all" ? {} : { amount: cents(text(data, "amount")) }),
        reason: text(data, "reason"),
        key,
      });
      const waits = next.payment.refunded === f.payment.refunded;
      done(next);
      toast(waits ? "Sent to a manager to approve." : "Refunded. The buyer has a message.");
    },
  );
  const part = must<HTMLSelectElement>(dialog, "#f-part");
  const amount = must<HTMLInputElement>(dialog, "#f-amount");
  const yes = must(dialog, "[type=submit]");
  const label = (): void => {
    const c = cents(amount.value) || 0;
    const waits = staff.refundLimit !== null && f.payment.refunded + c > staff.refundLimit;
    must(dialog, "#limit").hidden = !waits;
    yes.textContent = `${waits ? "Ask for" : "Refund"} ${formatMoney(c)}`;
  };
  const choose = (): void => {
    const most = part.value === "all" ? all : (left[part.value] ?? 0);
    amount.value = (most / 100).toFixed(2);
    amount.max = amount.value;
    amount.readOnly = part.value === "all";
    label();
  };
  part.addEventListener("change", choose);
  amount.addEventListener("input", label);
  choose();
}

function openCancel(f: OrderFile, staff: Staff, path: string, done: (f: OrderFile) => void): void {
  const rest = f.payment.paid - f.payment.refunded;
  const key = crypto.randomUUID();
  ask(
    "Cancel this order?",
    html`<p>The makers stop packing and the buyer gets ${formatMoney(rest)} back. This cannot be undone.</p>
      ${f.may.cancelWaits && html`<p class="note">This goes to a manager first: you can refund up to ${formatMoney(staff.refundLimit ?? 0)} of one order.</p>`}
      ${reasonField("The buyer and the makers read this.")}`,
    f.may.cancelWaits ? "Ask to cancel" : "Cancel order",
    true,
    async (data) => {
      const next = await send<OrderFile>("POST", `${path}/cancel`, { reason: text(data, "reason"), key });
      done(next);
      toast(next.order.status === "cancelled" ? "Cancelled and refunded." : "Sent to a manager to approve.");
    },
  );
}

function openDecline(path: string, done: (f: OrderFile) => void): void {
  ask("Decline this refund?", reasonField("Only staff read this."), "Decline", true, async (data) => {
    done(await send<OrderFile>("POST", path, { approve: false, reason: text(data, "reason") }));
    toast("Declined. No money moved.");
  });
}
