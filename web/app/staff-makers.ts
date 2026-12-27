import { MAKER_STATES, type MakerRow, type MakerState } from "../../src/moderation-list.ts";
import type { MakerFile } from "../../src/moderation.ts";
import { formatMoney } from "../../src/model.ts";
import { html, must, put, type Html } from "./html.ts";
import { need } from "./screens.ts";
import { ask, desk, moment, openRow, reasonField } from "./staff-kit.ts";
import { reportWords } from "./staff-reports.ts";
import { ApiError, get, send, shared } from "./state.ts";
import { dueFlag, STATUS } from "./talk.ts";
import { empty, picture, text, toast } from "./ui.ts";

const VIEWS = ["all", ...(Object.keys(MAKER_STATES) as MakerState[])] as const;
type MakerView = (typeof VIEWS)[number];
const isView = (v: unknown): v is MakerView => VIEWS.some((x) => x === v);
const viewName = (v: MakerView): string => (v === "all" ? "All" : MAKER_STATES[v]);
const inView = (rows: readonly MakerRow[], v: MakerView): MakerRow[] =>
  v === "all" ? [...rows] : rows.filter((r) => r.state === v);

const TONE: Record<MakerState, string> = {
  review: "flag",
  open: "",
  suspended: "flag bad",
  declined: "flag quiet",
};
const stateFlag = (s: MakerState): Html =>
  html`<span class="${TONE[s]}">${MAKER_STATES[s]}</span>`;

const row = (m: MakerRow): Html =>
  html`<tr>
    <td data-label="Maker">
      <a href="/staff/makers/${m.slug}">${m.name}</a><small>${[m.craft, m.city].filter(Boolean).join(", ")}</small>
    </td>
    <td data-label="Status">${stateFlag(m.state)}</td>
    <td data-label="Parcels" class="num">
      <span>${m.late > 0 && html`<span class="flag bad">${m.late} late</span> `}${m.parcels}</span>
    </td>
    <td data-label="Sales" class="num">${formatMoney(m.sales)}</td>
    <td data-label="Refunded" class="num">${formatMoney(m.refunded)}</td>
    <td data-label="Disputes" class="num">
      <span>${m.openDisputes > 0 && html`<span class="flag">${m.openDisputes} open</span> `}${m.disputes}</span>
    </td>
    <td data-label="Reports" class="num">
      ${m.reports > 0 ? html`<span class="flag">${m.reports} to decide</span>` : "0"}
    </td>
  </tr>`;

export const makersDesk = desk("Makers", async (visit) => {
  const { makers } = await get<{ makers: MakerRow[] }>("/staff/makers");
  const asked = visit.query.get("view");
  let view: MakerView = isView(asked) ? asked : "all";
  return {
    title: "Makers",
    body: html`<div class="views" id="views" role="group" aria-label="Show"></div>
      <p class="sr" role="status" id="found"></p>
      <div id="list"></div>`,
    mount(main) {
      const draw = (): void => {
        const shown = inView(makers, view);
        put(
          must(main, "#views"),
          html`${VIEWS.map((v) => html`<button type="button" data-view="${v}" aria-pressed="${String(v === view)}">${viewName(v)} <span>${inView(makers, v).length}</span></button>`)}`,
        );
        must(main, "#found").textContent = `${shown.length} makers`;
        put(
          must(main, "#list"),
          shown.length > 0
            ? html`<table class="grid rows-open phone-list">
                <thead>
                  <tr>
                    <th scope="col">Maker</th>
                    <th scope="col">Status</th>
                    ${["Parcels", "Sales", "Refunded", "Disputes", "Reports"].map((c) => html`<th scope="col" class="num">${c}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${shown.map(row)}
                </tbody>
              </table>`
            : html`<div class="nothing"><p>No maker is in this list.</p></div>`,
        );
      };
      main.addEventListener("click", (e) => {
        const wanted =
          e.target instanceof Element
            ? e.target.closest<HTMLElement>("[data-view]")?.dataset.view
            : undefined;
        if (isView(wanted)) {
          view = wanted;
          history.replaceState(
            history.state,
            "",
            `${location.pathname}${view === "all" ? "" : `?view=${view}`}`,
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

type Move = "approve" | "decline" | "suspend" | "restore";
const MOVES: Record<
  Move,
  { yes: string; title: (n: string) => string; says: string; done: string; danger: boolean }
> = {
  approve: {
    yes: "Approve",
    title: (n) => `Approve ${n}`,
    says: "The shop opens to shoppers at once.",
    done: "Approved. The shop is open.",
    danger: false,
  },
  decline: {
    yes: "Decline",
    title: (n) => `Decline ${n}`,
    says: "The shop stays closed. The maker reads your reason and can change the details.",
    done: "Declined. The maker reads why.",
    danger: true,
  },
  suspend: {
    yes: "Suspend",
    title: (n) => `Suspend ${n}`,
    says: "The shop and its pieces leave the marketplace. Paid orders still have to be packed.",
    done: "Suspended. The shop is off the marketplace.",
    danger: true,
  },
  restore: {
    yes: "Restore",
    title: (n) => `Restore ${n}`,
    says: "The shop and its pieces come back at once.",
    done: "Restored. The shop is open again.",
    danger: false,
  },
};
const OPEN_TO: Record<MakerState, Move[]> = {
  review: ["decline", "approve"],
  open: ["suspend"],
  suspended: ["restore"],
  declined: ["approve"],
};
const isMove = (v: unknown): v is Move => typeof v === "string" && v in MOVES;

export const makerDeskFile = desk("Maker", async (visit) => {
  const slug = need(visit, "slug");
  const path = `/staff/makers/${encodeURIComponent(slug)}`;
  let file: MakerFile;
  try {
    file = await get<MakerFile>(path);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== "not_found") throw err;
    return {
      title: "Maker",
      body: empty("No such maker", "There is no maker at this address.", {
        href: "/staff/makers",
        label: "All makers",
      }),
    };
  }
  return {
    title: file.maker.name,
    body: html`<div id="file"></div>`,
    mount(main) {
      const root = must(main, "#file");
      put(root, body(file));
      root.addEventListener("click", (e) => {
        const move =
          e.target instanceof Element
            ? e.target.closest<HTMLElement>("[data-move]")?.dataset.move
            : undefined;
        if (!isMove(move)) return;
        const m = MOVES[move];
        ask(
          m.title(file.maker.name),
          html`<p>${m.says}</p>
            ${reasonField("The maker reads this.")}`,
          m.yes,
          m.danger,
          async (data) => {
            file = await send<MakerFile>("POST", path, { move, reason: text(data, "reason") });
            shared.forgetCatalogue();
            put(root, body(file));
            toast(m.done);
          },
        );
      });
    },
  };
});

const part = (title: string, rows: readonly Html[], none: string): Html =>
  html`<h2>${title}</h2>
    ${rows.length > 0 ? html`<ul class="trail">${rows}</ul>` : html`<p class="quiet-text">${none}</p>`}`;

function body(f: MakerFile): Html {
  const m = f.maker;
  const e = f.earnings;
  const waits = m.state === "review" || m.state === "declined";
  return html`<div class="order-line">
      <a href="/staff/makers">All makers</a>
      ${stateFlag(m.state)}
      ${m.since && html`<span>${m.state === "review" ? "Asked" : "Since"} ${moment(m.since)}</span>`}
      ${m.state === "open" && html`<a href="/makers/${m.slug}">Shop page</a>`}
      ${f.may.decide && html`<span class="row push">${OPEN_TO[m.state].map((move) => html`<button type="button" class="button ${move === "approve" || move === "restore" ? "" : "plain"}" data-move="${move}">${MOVES[move].yes}</button>`)}</span>`}
    </div>
    ${m.reason && html`<p class="note">${MAKER_STATES[m.state]}: ${m.reason}</p>`}
    ${m.state === "review" && !f.may.decide && html`<p class="note">A manager decides on applications.</p>`}
    <div class="file">
      <div class="file-main">
        <h2>${f.tagline || "No tagline yet"}</h2>
        <p>${f.about || "The maker has not written about the shop yet."}</p>
        ${part(
          "Pieces",
          f.pieces.map(
            (p) =>
              html`<li>
                <span class="thing"
                  >${p.image && html`<span class="frame tiny">${picture(p.image, "")}</span>`}<span
                    >${p.handle && !p.hidden && m.state === "open" ? html`<a href="/products/${p.handle}">${p.title}</a>` : p.title}${p.hidden && html`<small>${p.hidden}</small>`}</span
                  ></span
                >
                ${p.hidden && html`<span class="flag bad">Hidden</span>`}
                <span class="push">${formatMoney(p.price)}</span>
              </li>`,
          ),
          "No pieces yet.",
        )}
        ${
          !waits &&
          html`${part(
            "Complaints",
            [
              ...f.disputes.map(
                (d) =>
                  html`<li>
                    <a href="/staff/disputes/${d.ref}">Dispute ${d.ref}</a><span>${d.buyer}</span
                    ><span class="push">${STATUS[d.status]} ${d.status !== "closed" && dueFlag(d)}</span>
                  </li>`,
              ),
              ...f.reports.map(
                (r) =>
                  html`<li>
                    <a href="/staff/reports${r.status === "open" ? "" : "?view=decided"}"
                      >Report on ${r.title}</a
                    ><span>${r.by}</span><span class="push">${reportWords(r)}</span>
                  </li>`,
              ),
            ],
            "Nobody has complained.",
          )}
          ${part(
            "Orders",
            f.orders.slice(0, 12).map(
              (o) =>
                html`<li>
                  <a href="/staff/orders/${o.number}">${o.number}</a><span>${o.buyer}</span
                  ><span class="push">${formatMoney(o.parcel.subtotal)}</span>
                </li>`,
            ),
            "No orders yet.",
          )}
          ${f.orders.length > 12 && html`<p class="quiet-text">The newest 12 of ${f.orders.length}.</p>`}`
        }
      </div>
      <aside class="file-side">
        <section>
          <h2>${waits ? "Applicant" : "Earnings"}</h2>
          <dl class="facts">
            ${
              waits
                ? html`${f.applicant && html`<div><dt>Name</dt><dd>${f.applicant}</dd></div>`}
                    <div><dt>Craft</dt><dd>${m.craft || "Not said"}</dd></div>
                    <div><dt>City</dt><dd>${m.city || "Not said"}</dd></div>
                    <div><dt>Pieces ready</dt><dd>${f.pieces.length}</dd></div>`
                : html`<div><dt>Sales</dt><dd>${formatMoney(e.sales)}</dd></div>
                    <div><dt>Refunded</dt><dd>${formatMoney(e.refunded)}</dd></div>
                    <div><dt>Loomhaven's fee</dt><dd>${formatMoney(e.fee)}</dd></div>
                    <div><dt>Earned</dt><dd>${formatMoney(e.earned)}</dd></div>
                    <div><dt>Parcels</dt><dd>${e.parcels}</dd></div>
                    <div><dt>Still to pack</dt><dd>${e.toPack}</dd></div>`
            }
          </dl>
        </section>
      </aside>
    </div>`;
}
