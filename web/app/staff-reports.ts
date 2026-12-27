import { REPORT_REASONS, type ReportRow } from "../../src/moderation-list.ts";
import { html, must, put, type Html } from "./html.ts";
import { ask, desk, moment, reasonField } from "./staff-kit.ts";
import { get, send, shared } from "./state.ts";
import { text, toast } from "./ui.ts";

export const reportWords = (r: ReportRow): string =>
  r.status === "open" ? "To decide" : r.status === "hidden" ? "Hidden" : "Kept";

const card = (r: ReportRow): Html =>
  html`<li class="slab report">
    <header>
      <h3>${r.kind === "piece" ? r.title : `Review of ${r.title}`}</h3>
      <span>${r.maker}</span>
      <span class="push ${r.status === "open" ? "flag" : r.status === "hidden" ? "flag bad" : "flag quiet"}">${reportWords(r)}</span>
    </header>
    <blockquote>${r.words || "No text."}</blockquote>
    <p><b>${REPORT_REASONS[r.reason]}.</b> ${r.text}</p>
    <p class="quiet-text">${r.by}, ${moment(r.at)}</p>
    ${r.decidedAt && html`<p class="quiet-text">${reportWords(r)} by ${r.decidedBy}, ${moment(r.decidedAt)}: ${r.decision}</p>`}
    <div class="row">
      ${r.status !== "kept" && html`<button type="button" class="button plain" data-keep="${r.id}">${r.status === "hidden" ? "Show it again" : "Keep it"}</button>`}
      ${r.status !== "hidden" && html`<button type="button" class="button ${r.status === "open" ? "" : "plain"}" data-hide="${r.id}">Hide it</button>`}
      ${r.status !== "hidden" && html`<a href="/products/${r.handle}${r.kind === "review" ? "#reviews" : ""}">See it in the shop</a>`}
    </div>
  </li>`;

export const reportsDesk = desk("Reports", async (visit) => {
  let { reports } = await get<{ reports: ReportRow[] }>("/staff/reports");
  let decided = visit.query.get("view") === "decided";
  return {
    title: "Reports",
    body: html`<div class="views" id="views" role="group" aria-label="Show"></div>
      <p class="sr" role="status" id="found"></p>
      <div id="list"></div>`,
    mount(main) {
      const of = (d: boolean): ReportRow[] => reports.filter((r) => (r.status !== "open") === d);
      const draw = (): void => {
        const shown = of(decided);
        put(
          must(main, "#views"),
          html`${[false, true].map((d) => html`<button type="button" data-view="${d ? "decided" : "open"}" aria-pressed="${String(d === decided)}">${d ? "Decided" : "To decide"} <span>${of(d).length}</span></button>`)}`,
        );
        must(main, "#found").textContent = `${shown.length} reports`;
        put(
          must(main, "#list"),
          shown.length > 0
            ? html`<ul class="reports">
                ${shown.map(card)}
              </ul>`
            : html`<div class="nothing">
                <p>
                  ${decided ? "Nothing decided yet." : "Nothing to decide. Shoppers report a piece or a review on its page."}
                </p>
              </div>`,
        );
      };
      main.addEventListener("click", (e) => {
        if (!(e.target instanceof Element)) return;
        const view = e.target.closest<HTMLElement>("[data-view]")?.dataset.view;
        if (view) {
          decided = view === "decided";
          history.replaceState(
            history.state,
            "",
            `${location.pathname}${decided ? "?view=decided" : ""}`,
          );
          draw();
          must(main, `[data-view="${view}"]`).focus();
        }
        const button = e.target.closest<HTMLElement>("[data-keep], [data-hide]");
        if (!button) return;
        const hide = button.dataset.hide !== undefined;
        const report = reports.find((r) => r.id === (button.dataset.hide ?? button.dataset.keep));
        if (!report) return;
        const what = report.kind === "piece" ? report.title : "this review";
        ask(
          hide ? `Hide ${what}` : `Keep ${what}`,
          html`<p>
              ${hide ? (report.kind === "piece" ? "Shoppers no longer see it and cannot buy it." : "Nobody sees the review any more.") : "It stays, or comes back, for everybody."}
            </p>
            ${reasonField(report.kind === "piece" && hide ? "The maker reads this." : "Other staff read this.")}`,
          hide ? "Hide it" : "Keep it",
          hide,
          async (data) => {
            ({ reports } = await send<{ reports: ReportRow[] }>(
              "POST",
              `/staff/reports/${encodeURIComponent(report.id)}`,
              { hide, reason: text(data, "reason") },
            ));
            shared.forgetCatalogue();
            draw();
            toast(hide ? "Hidden from the shop." : "Kept in the shop.");
          },
        );
      });
      draw();
    },
  };
});
