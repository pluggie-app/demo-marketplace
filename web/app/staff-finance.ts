import { PERIODS, type Books, type MakerMoney, type Period } from "../../src/finance.ts";
import { formatMoney } from "../../src/model.ts";
import { html, must, put, type Html } from "./html.ts";
import { desk } from "./staff-kit.ts";
import { get } from "./state.ts";
import { toast, wordsOf } from "./ui.ts";

const NAMES: Record<Period, string> = { "7": "7 days", "30": "30 days", all: "All time" };
const MONEY = ["Sales", "Refunded", "Fee", "Earned", "Arrived"];
const isPeriod = (v: unknown): v is Period => PERIODS.some((p) => p === v);

const cells = (m: Books["sums"]): Html =>
  html`<td data-label="Parcels" class="num">${m.parcels}</td>
    <td data-label="${MONEY[0] ?? ""}" class="num">${formatMoney(m.sales)}</td>
    <td data-label="${MONEY[1] ?? ""}" class="num">${formatMoney(m.refunded)}</td>
    <td data-label="${MONEY[2] ?? ""}" class="num">${formatMoney(m.fee)}</td>
    <td data-label="${MONEY[3] ?? ""}" class="num"><b>${formatMoney(m.earned)}</b></td>
    <td data-label="${MONEY[4] ?? ""}" class="num">${formatMoney(m.arrived)}</td>`;

const line = (name: string, cents: number, strong = false): Html =>
  html`<div class="${strong ? "sum" : ""}">
    <dt>${name}</dt>
    <dd>${formatMoney(cents)}</dd>
  </div>`;

const page = (b: Books): Html =>
  html`<div class="books">
    <div>
      <table class="grid phone-list">
        <thead>
          <tr>
            <th scope="col">Maker</th>
            <th scope="col" class="num">Parcels</th>
            ${MONEY.map((c) => html`<th scope="col" class="num">${c}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${b.makers.map((m) => html`<tr><th scope="row">${m.name}</th>${cells(m)}</tr>`)}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">All makers</th>
            ${cells(b.sums)}
          </tr>
        </tfoot>
      </table>
    </div>
    <aside class="slab">
        <h2>Where the money went</h2>
        <dl class="facts">
          ${line(`Buyers paid, ${b.orders} orders`, b.paid)}
          ${line("Given back", 0 - b.returned)}
          ${line("Kept", b.paid - b.returned, true)}
          ${line("Makers earned", b.sums.earned)} ${line("Loomhaven's fee", b.sums.fee)}
          ${line("Shipping", b.shipping)}
        </dl>
        ${
          b.difference === 0
            ? html`<p class="ok-note">The makers' earnings match the orders to the cent.</p>`
            : html`<p class="flag bad">${formatMoney(b.difference)} does not match</p>`
        }
        <p class="quiet-text">“Arrived” is the part of the earnings whose parcels have arrived. Payments are in test mode; nobody is paid out.</p>
    </aside>
  </div>`;

const quoted = (v: string | number): string => `"${String(v).replaceAll('"', '""')}"`;
const dollars = (cents: number): string => (cents / 100).toFixed(2);
const sheet = (makers: readonly MakerMoney[]): string =>
  [
    ["Maker", "Parcels", "Sales", "Refunded", "Fee", "Earned", "Arrived"],
    ...makers.map((m) => [
      m.name,
      m.parcels,
      ...[m.sales, m.refunded, m.fee, m.earned, m.arrived].map(dollars),
    ]),
  ]
    .map((row) => row.map(quoted).join(","))
    .join("\r\n");

export const finance = desk("Finance", async (visit) => {
  const asked = visit.query.get("days");
  let period: Period = isPeriod(asked) ? asked : "30";
  let shown = await get<Books>(`/staff/finance?days=${period}`);
  return {
    title: "Finance",
    actions: html`<button type="button" class="button plain push" id="csv">Download CSV</button>`,
    body: html`<div class="views" role="group" aria-label="Period">
        ${PERIODS.map((p) => html`<button type="button" data-days="${p}" aria-pressed="${String(p === period)}">${NAMES[p]}</button>`)}
      </div>
      <div id="books">${page(shown)}</div>`,
    mount(main) {
      const mark = (): void => {
        for (const b of main.querySelectorAll<HTMLElement>("[data-days]"))
          b.setAttribute("aria-pressed", String(b.dataset.days === period));
      };
      const change = async (next: Period): Promise<void> => {
        const before = period;
        period = next;
        mark();
        try {
          const books = await get<Books>(`/staff/finance?days=${next}`);
          if (period !== next) return;
          shown = books;
          history.replaceState(history.state, "", `${location.pathname}?days=${next}`);
          put(must(main, "#books"), page(shown));
        } catch (err) {
          if (period === next) period = before;
          mark();
          toast(wordsOf(err));
        }
      };
      main.addEventListener("click", (e) => {
        if (!(e.target instanceof Element)) return;
        const days = e.target.closest<HTMLElement>("[data-days]")?.dataset.days;
        if (isPeriod(days)) void change(days);
        if (!e.target.closest("#csv")) return;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([sheet(shown.makers)], { type: "text/csv" }));
        link.download = `loomhaven-earnings-${shown.period}.csv`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      });
    },
  };
});
