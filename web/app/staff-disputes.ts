import {
  isQueueView,
  OUTCOMES,
  PROBLEMS,
  queue,
  QUEUE_VIEWS,
  queueName,
  type DisputeRow,
  type QueueView,
} from "../../src/dispute-list.ts";
import type { DisputeFile } from "../../src/disputes.ts";
import { formatMoney } from "../../src/model.ts";
import { html, must, put, type Html } from "./html.ts";
import { need } from "./screens.ts";
import { ask, cents, desk, moment, openRow, reasonField } from "./staff-kit.ts";
import { openDecline, parcelBlock, waitingBlock } from "./staff.ts";
import { ApiError, get, send } from "./state.ts";
import { dueFlag, STATUS, talk } from "./talk.ts";
import { choose, empty, field, named, onSubmit, text, toast, wordsOf } from "./ui.ts";

const row = (d: DisputeRow): Html =>
  html`<tr>
    <td data-label="Dispute">
      <a href="/staff/disputes/${d.ref}">${d.ref}</a><small>${PROBLEMS[d.problem]}</small>
    </td>
    <td data-label="Buyer">${d.buyer}</td>
    <td data-label="Maker">${d.maker}</td>
    <td data-label="Status">
      <div class="stack">${STATUS[d.status]}${d.toApprove && html` <span class="flag">Refund to approve</span>`}${d.outcome && d.status === "closed" && html`<small>${OUTCOMES[d.outcome]}</small>`}</div>
    </td>
    <td data-label="Owner">${d.owner || html`<span class="flag">Nobody</span>`}</td>
    <td data-label="${d.closedAt ? "Closed" : "Due"}">
      ${d.closedAt ? moment(d.closedAt) : dueFlag(d)}
    </td>
  </tr>`;

export const disputes = desk("Disputes", async (visit, staff) => {
  const { disputes: all } = await get<{ disputes: DisputeRow[] }>("/staff/disputes");
  const asked = visit.query.get("view");
  let view: QueueView = isQueueView(asked) ? asked : "open";
  return {
    title: "Disputes",
    body: html`<div class="views" id="views" role="group" aria-label="Show"></div>
      <p class="sr" role="status" id="found"></p>
      <div id="list"></div>`,
    mount(main) {
      const draw = (): void => {
        const now = Date.now();
        const shown = queue(all, view, staff.name, now);
        put(
          must(main, "#views"),
          html`${QUEUE_VIEWS.map((v) => html`<button type="button" data-view="${v}" aria-pressed="${String(v === view)}">${queueName(v)} <span>${queue(all, v, staff.name, now).length}</span></button>`)}`,
        );
        must(main, "#found").textContent = `${shown.length} disputes`;
        put(
          must(main, "#list"),
          shown.length > 0
            ? html`<table class="grid rows-open phone-list disputes-grid">
                <thead>
                  <tr>
                    ${["Dispute", "Buyer", "Maker", "Status", "Owner", view === "closed" ? "Closed" : "Due"].map((c) => html`<th scope="col">${c}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${shown.map(row)}
                </tbody>
              </table>`
            : html`<div class="nothing">
                <p>Nothing here. A dispute starts on an order, by staff or by the buyer.</p>
              </div>`,
        );
      };
      main.addEventListener("click", (e) => {
        const next =
          e.target instanceof Element ? e.target.closest<HTMLElement>("[data-view]") : null;
        const wanted = next?.dataset.view ?? null;
        if (isQueueView(wanted)) {
          view = wanted;
          history.replaceState(
            history.state,
            "",
            `${location.pathname}${view === "open" ? "" : `?view=${view}`}`,
          );
          draw();
          must(main, `[data-view="${view}"]`).focus();
        }
        openRow(e);
      });
      draw();
    },
  };
});

export const dispute = desk("Dispute", async (visit, staff) => {
  const ref = need(visit, "ref");
  const path = `/staff/disputes/${encodeURIComponent(ref)}`;
  let file: DisputeFile;
  try {
    file = await get<DisputeFile>(path);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== "not_found") throw err;
    return {
      title: "Dispute",
      body: empty("No such dispute", `There is no dispute ${ref}.`, {
        href: "/staff/disputes",
        label: "All disputes",
      }),
    };
  }
  return {
    title: `Dispute ${ref}`,
    body: html`<div id="file"></div>`,
    mount(main) {
      const root = must(main, "#file");
      const draw = (next: DisputeFile): void => {
        file = next;
        put(root, body(file, staff.name));
        const form = root.querySelector<HTMLFormElement>("#message");
        if (!form) return;
        onSubmit(form, async (data) => {
          draw(
            await send<DisputeFile>("POST", `${path}/messages`, {
              text: text(data, "text"),
              waitFor: text(data, "waitFor"),
            }),
          );
          toast("Sent. The buyer and the maker see it.");
        });
      };
      const reload = async (): Promise<void> => draw(await get<DisputeFile>(path));
      root.addEventListener("click", (e) => {
        const button = e.target instanceof Element ? e.target.closest("button") : null;
        if (!button || button.getAttribute("aria-busy") === "true") return;
        const act = (run: () => Promise<void>): void => {
          button.setAttribute("aria-busy", "true");
          run().catch((err: unknown) => {
            button.removeAttribute("aria-busy");
            toast(wordsOf(err));
          });
        };
        if (button.id === "end") openEnd(file, path, draw);
        if (button.dataset.own)
          act(async () =>
            draw(await send("POST", `${path}/owner`, { mine: button.dataset.own === "take" })),
          );
        const decision = `/staff/orders/${encodeURIComponent(file.dispute.number)}/refunds/${file.refund?.id}/decision`;
        if (button.matches("[data-approve]"))
          act(async () => {
            await send("POST", decision, { approve: true });
            await reload();
            toast("Approved. The money is on its way back.");
          });
        if (button.matches("[data-decline]"))
          openDecline(decision, () => void reload().catch((err: unknown) => toast(wordsOf(err))));
      });
      draw(file);
    },
  };
});

function body(f: DisputeFile, me: string): Html {
  const { dispute: d, parcel, refund } = f;
  const waits = refund?.status === "waiting" ? refund : null;
  const live = d.status !== "closed";
  return html`<div class="order-line">
      <a href="/staff/disputes">All disputes</a>
      <span>${STATUS[d.status]}</span>
      ${dueFlag(d)}
      <span>${d.owner ? (d.owner === me ? "Yours" : `With ${d.owner}`) : "Nobody has it yet"}</span>
      ${
        live &&
        html`<span class="row push">
          <button
            type="button"
            class="button plain"
            data-own="${d.owner === me ? "release" : "take"}"
          >
            ${d.owner === me ? "Give it back" : "Take it"}
          </button>
          ${!waits && html`<button type="button" class="button" id="end">End dispute</button>`}
        </span>`
      }
    </div>
    ${waits && waitingBlock(waits, f.may.decide)}
    ${!live && d.outcome && html`<p class="note">${OUTCOMES[d.outcome]}${refund?.status === "done" && html`: ${formatMoney(refund.amount)} went back to the buyer`}.</p>`}
    <div class="file">
      <div class="file-main">
        <h2>${PROBLEMS[d.problem]}</h2>
        ${talk(d.messages, "staff")}
        ${
          live &&
          html`<form id="message" class="stack">
            ${field({ name: "text", label: "Write to the buyer and the maker", rows: 3, problem: "Write a few words.", extra: 'minlength="3" maxlength="2000"' })}
            <div class="row wait-for">
              ${choose("waitFor", "Then wait for", named({ buyer: "The buyer, 48 hours", maker: "The maker, 48 hours", nobody: "Nobody, it stays with staff" }), "buyer")}
              <button class="button plain" type="submit">Send</button>
            </div>
          </form>`
        }
      </div>
      <aside class="file-side">
        <section>
          <h2>About</h2>
          <dl class="facts">
            <div>
              <dt>Order</dt>
              <dd><a href="/staff/orders/${d.number}">${d.number}</a></dd>
            </div>
            <div>
              <dt>Buyer</dt>
              <dd>${d.buyer}</dd>
            </div>
            <div>
              <dt>Opened by</dt>
              <dd>${d.openedBy}</dd>
            </div>
            <div>
              <dt>Opened</dt>
              <dd>${moment(d.openedAt)}</dd>
            </div>
            <div>
              <dt>Left to refund</dt>
              <dd>${formatMoney(f.left)}</dd>
            </div>
          </dl>
        </section>
        ${parcelBlock({ ...parcel, maker: d.maker })}
      </aside>
    </div>`;
}

function openEnd(f: DisputeFile, path: string, done: (f: DisputeFile) => void): void {
  const key = crypto.randomUUID();
  const { left, freeUpTo } = f;
  const dialog = ask(
    "End this dispute",
    html`${choose("outcome", "How it ends", named(OUTCOMES), "refund")}
      <div id="part" hidden>
        ${field({ name: "amount", label: "Amount in dollars", type: "number", value: (left / 200).toFixed(2), problem: `Write an amount up to ${formatMoney(left)}.`, extra: `inputmode="decimal" min="0.01" step="0.01" max="${(left / 100).toFixed(2)}"` })}
      </div>
      ${reasonField("The buyer and the maker read this as the last message.")}
      <p class="note" id="limit" hidden>
        This goes to a manager first: you can still refund ${formatMoney(freeUpTo ?? 0)} of this
        order.
      </p>`,
    "End dispute",
    false,
    async (data) => {
      const outcome = text(data, "outcome");
      const next = await send<DisputeFile>("POST", `${path}/outcome`, {
        outcome,
        ...(outcome === "part" ? { amount: cents(text(data, "amount")) } : {}),
        reason: text(data, "reason"),
        key,
      });
      done(next);
      toast(
        next.dispute.status !== "closed"
          ? "Sent to a manager to approve."
          : outcome === "none"
            ? "Closed without a refund."
            : "Closed. The buyer has the money back.",
      );
    },
  );
  const outcome = must<HTMLSelectElement>(dialog, '[name="outcome"]');
  const amount = must<HTMLInputElement>(dialog, '[name="amount"]');
  const show = (): void => {
    const part = outcome.value === "part";
    must(dialog, "#part").hidden = !part;
    amount.disabled = !part;
    const c = outcome.value === "none" ? 0 : part ? cents(amount.value) || 0 : left;
    const waits = freeUpTo !== null && c > freeUpTo;
    must(dialog, "#limit").hidden = !waits;
    must(dialog, "[type=submit]").textContent =
      c === 0 ? "Close without refund" : `${waits ? "Ask for" : "Refund"} ${formatMoney(c)}`;
  };
  outcome.addEventListener("change", show);
  amount.addEventListener("input", show);
  show();
}
