import type { Area, LogLine } from "../../src/audit.ts";
import { html, must, put, type Html } from "./html.ts";
import { desk, moment } from "./staff-kit.ts";
import { get } from "./state.ts";

const AREAS: Record<Area, string> = {
  orders: "Orders and refunds",
  disputes: "Disputes",
  makers: "Makers",
  reports: "Reports",
};
const isArea = (v: unknown): v is Area => typeof v === "string" && Object.hasOwn(AREAS, v);

const change = (c: LogLine["changes"][number]): Html =>
  html`<div>
    <dt>${c.name}</dt>
    <dd>
      ${c.before && html`<del><span class="sr">before: </span>${c.before}</del>`}
      ${c.before && c.after && html`<span aria-hidden="true">→</span>`}
      <ins><span class="sr">after: </span>${c.after || "none"}</ins>
    </dd>
  </div>`;

const row = (l: LogLine): Html =>
  html`<tr>
    <td data-label="When">${moment(l.at)}</td>
    <td data-label="Who">${l.actor}</td>
    <td data-label="What"><b>${l.action}</b></td>
    <th scope="row" data-label="On">
      ${l.href ? html`<a href="${l.href}">${l.subject}</a>` : l.subject}
    </th>
    <td data-label="Change">
      <dl class="change">${l.changes.filter((c) => c.before !== c.after).map(change)}</dl>
    </td>
    <td data-label="Reason">${l.reason || html`<span class="quiet-text">None given</span>`}</td>
  </tr>`;

const wordsIn = (l: LogLine): string =>
  [l.actor, l.action, l.subject, l.reason, ...l.changes.flatMap((c) => [c.before, c.after])]
    .join(" ")
    .toLowerCase();

export const audit = desk("Audit trail", async (visit) => {
  const { lines } = await get<{ lines: LogLine[] }>("/staff/audit");
  const people = [...new Set(lines.map((l) => l.actor))].sort();
  const asked = visit.query.get("area");
  let area: Area | "" = isArea(asked) ? asked : "";
  let q = visit.query.get("q") ?? "";
  let who = visit.query.get("who") ?? "";
  return {
    title: "Audit trail",
    body: html`<form class="desk-filters" role="search" id="filters">
        <label class="sr" for="log-q">Search the trail</label>
        <input
          id="log-q"
          name="q"
          type="search"
          value="${q}"
          placeholder="Order, dispute, maker or reason"
          autocomplete="off"
        />
        <label class="sr" for="log-who">Who</label>
        <select id="log-who" name="who">
          <option value="">Everybody</option>
          ${people.map((p) => html`<option ${p === who ? "selected" : ""}>${p}</option>`)}
        </select>
      </form>
      <div class="views" id="views" role="group" aria-label="Show"></div>
      <p class="sr" role="status" id="found"></p>
      <div id="list"></div>`,
    mount(main) {
      const draw = (): void => {
        const words = q.trim().toLowerCase();
        const found = lines.filter(
          (l) => (who === "" || l.actor === who) && (words === "" || wordsIn(l).includes(words)),
        );
        const of = (a: Area | ""): LogLine[] => found.filter((l) => a === "" || l.area === a);
        const shown = of(area);
        const view = (a: Area | "", label: string): Html =>
          html`<button type="button" data-view="${a}" aria-pressed="${String(a === area)}">
            ${label} <span>${of(a).length}</span>
          </button>`;
        put(
          must(main, "#views"),
          html`${view("", "All")}${Object.entries(AREAS).map(([a, label]) => isArea(a) && view(a, label))}`,
        );
        must(main, "#found").textContent = `${shown.length} actions`;
        put(
          must(main, "#list"),
          shown.length === 0
            ? html`<div class="nothing"><p>No staff action matches.</p></div>`
            : html`<table class="grid phone-list audit-grid">
                <thead>
                  <tr>
                    ${["When", "Who", "What", "On", "Change", "Reason"].map((h) => html`<th scope="col">${h}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${shown.map(row)}
                </tbody>
              </table>`,
        );
        const query = new URLSearchParams(
          Object.entries({ q, who, area }).filter(([, v]) => v !== ""),
        ).toString();
        history.replaceState(history.state, "", location.pathname + (query && `?${query}`));
      };
      const form = must<HTMLFormElement>(main, "#filters");
      form.addEventListener("submit", (e) => e.preventDefault());
      form.addEventListener("input", () => {
        const data = new FormData(form);
        q = String(data.get("q") ?? "");
        who = String(data.get("who") ?? "");
        draw();
      });
      main.addEventListener("click", (e) => {
        if (!(e.target instanceof Element)) return;
        const view = e.target.closest<HTMLElement>("[data-view]")?.dataset.view;
        if (view === undefined) return;
        area = isArea(view) ? view : "";
        draw();
        must(main, `[data-view="${view}"]`).focus();
      });
      draw();
    },
  };
});
