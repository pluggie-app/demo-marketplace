import { PROBLEMS } from "../../src/dispute-list.ts";
import { formatMoney } from "../../src/model.ts";
import type { Overview } from "../../src/overview.ts";
import { html, type Html } from "./html.ts";
import { desk, moment, openRow } from "./staff-kit.ts";
import { get } from "./state.ts";
import { dueFlag } from "./talk.ts";

const LONGEST_LIST = 6;
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const number = (name: string, now: string, before: string): Html =>
  html`<div>
    <dt>${name}</dt>
    <dd>${now}<small>${before} the day before</small></dd>
  </div>`;

/** Two weeks of sales. The same numbers are in a table for whoever cannot see the bars. */
function chart(days: Overview["days"]): Html {
  const most = Math.max(...days.map((d) => d.sales), 1);
  const total = days.reduce((sum, d) => sum + d.sales, 0);
  const orders = days.reduce((sum, d) => sum + d.orders, 0);
  return html`<section class="weeks" aria-labelledby="weeks">
    <h2 id="weeks">Sales in 14 days: ${formatMoney(total)}, ${count(orders, "order", "orders")}</h2>
    <div class="bars" aria-hidden="true">
      ${days.map((d, i) => {
        const tall = Math.round((d.sales / most) * 100);
        return html`<div title="${day.format(d.until)}: ${formatMoney(d.sales)}, ${count(d.orders, "order", "orders")}">
          <svg viewBox="0 0 10 100" preserveAspectRatio="none">
            <rect x="0" y="${100 - tall}" width="10" height="${tall}" />
          </svg>
          <span>${i % 2 === 1 && day.format(d.until)}</span>
        </div>`;
      })}
    </div>
    <table class="sr">
      <caption>
        Sales for each of the last 14 days
      </caption>
      <tbody>
        ${days.map((d) => html`<tr><th scope="row">${day.format(d.until)}</th><td>${formatMoney(d.sales)}</td><td>${count(d.orders, "order", "orders")}</td></tr>`)}
      </tbody>
    </table>
  </section>`;
}

const waits = (n: number, what: string, href: string, bad = false): Html | false =>
  n > 0 &&
  html`<li>
    <a href="${href}"><b class="${bad ? "bad" : ""}">${n}</b> ${what}</a>
  </li>`;

/** What somebody has to do, most pressing first. */
function attention(o: Overview): Html {
  const lines = [
    waits(
      o.disputes?.overdue ?? 0,
      o.disputes?.overdue === 1 ? "dispute is overdue" : "disputes are overdue",
      "/staff/disputes?view=overdue",
      true,
    ),
    waits(
      o.late.length,
      o.late.length === 1 ? "parcel is late" : "parcels are late",
      "/staff/orders?view=late",
      true,
    ),
    waits(
      o.refunds.length,
      o.refunds.length === 1 ? "refund waits for a manager" : "refunds wait for a manager",
      "/staff/orders?view=waiting",
    ),
    waits(
      o.disputes?.unowned ?? 0,
      o.disputes?.unowned === 1 ? "dispute has no owner" : "disputes have no owner",
      "/staff/disputes?view=unowned",
    ),
    waits(
      o.applications?.length ?? 0,
      o.applications?.length === 1 ? "maker asks to join" : "makers ask to join",
      "/staff/makers?view=review",
    ),
    waits(
      o.reports ?? 0,
      o.reports === 1 ? "report to decide" : "reports to decide",
      "/staff/reports",
    ),
  ].filter((l) => l !== false);
  return html`<section class="waits" aria-labelledby="waits">
    <h2 id="waits">Needs attention</h2>
    ${lines.length > 0 ? html`<ul>${lines}</ul>` : html`<p>Nothing is waiting.</p>`}
  </section>`;
}

const table = (title: string, columns: readonly string[], rows: readonly Html[]): Html | false =>
  rows.length > 0 &&
  html`<section>
    <table class="grid rows-open phone-list">
      <caption>
        ${title}
      </caption>
      <thead>
        <tr>
          ${columns.map((c) => html`<th scope="col" class="${c === "Amount" ? "num" : ""}">${c}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${rows}
      </tbody>
    </table>
  </section>`;

export const overview = desk("Overview", async () => {
  const o = await get<Overview>("/staff/overview");
  const before = o.dayBefore;
  const more = table(
          "Disputes, next due first",
          ["Dispute", "Problem", "Owner", "Due"],
          (o.disputes?.next ?? []).map(
            (d) =>
              html`<tr>
                <th scope="row"><a href="/staff/disputes/${d.ref}">${d.ref}</a></th>
                <td data-label="Problem">
                  <div class="stack">${PROBLEMS[d.problem]}<small>${d.maker}</small></div>
                </td>
                <td data-label="Owner">${d.owner || "Nobody"}</td>
                <td data-label="Due">${dueFlag(d)}</td>
              </tr>`,
          ),
        );
  return {
    title: "Overview",
    body: html`<h2>Last 24 hours</h2>
      <dl class="tally day">
        ${number("Orders", String(o.today.orders), String(before.orders))}
        ${number("Sales", formatMoney(o.today.sales), formatMoney(before.sales))}
        ${number("Refunded", formatMoney(o.today.refunded), formatMoney(before.refunded))}
        ${number("Parcels sent", String(o.today.sent), String(before.sent))}
      </dl>
      <div class="over">${chart(o.days)} ${attention(o)}</div>
      <div class="lists">
        ${more && html`<div>${more}</div>`}
        <div>
        ${table(
          "Refunds that wait for a manager",
          ["Order", "Asked by", "Asked", "Amount"],
          o.refunds.slice(0, LONGEST_LIST).map(
            (r) =>
              html`<tr>
                <th scope="row"><a href="/staff/orders/${r.number}">${r.number}</a></th>
                <td data-label="Asked by">${r.askedBy}</td>
                <td data-label="Asked">${moment(r.askedAt)}</td>
                <td data-label="Amount" class="num">${formatMoney(r.amount)}</td>
              </tr>`,
          ),
        )}
        ${table(
          "Late parcels, longest wait first",
          ["Order", "Maker", "Buyer", "Placed"],
          o.late.slice(0, LONGEST_LIST).map(
            (p) =>
              html`<tr>
                <th scope="row"><a href="/staff/orders/${p.number}">${p.number}</a></th>
                <td data-label="Maker">${p.maker}</td>
                <td data-label="Buyer">${p.buyer}</td>
                <td data-label="Placed">${moment(p.placedAt)}</td>
              </tr>`,
          ),
        )}
        ${table(
          "Makers who ask to join",
          ["Maker", "Craft", "City"],
          (o.applications ?? []).slice(0, LONGEST_LIST).map(
            (m) =>
              html`<tr>
                <th scope="row"><a href="/staff/makers/${m.slug}">${m.name}</a></th>
                <td data-label="Craft">${m.craft}</td>
                <td data-label="City">${m.city}</td>
              </tr>`,
          ),
        )}
        </div>
      </div>`,
    mount: (main) => main.addEventListener("click", openRow),
  };
});
