import type { Permission } from "../../src/staff.ts";
import { askToSignIn } from "./account.ts";
import { html, must, put, type Html } from "./html.ts";
import type { Screen, View, Visit } from "./screens.ts";
import { shared, type Me } from "./state.ts";
import { empty, field, onSubmit } from "./ui.ts";

/** The staff area: the marketplace's back office. */

export type Staff = NonNullable<Me["staff"]>;

const LINKS: readonly { href: string; label: string; needs: Permission }[] = [
  { href: "/staff", label: "Overview", needs: "orders.read" },
  { href: "/staff/orders", label: "Orders", needs: "orders.read" },
  { href: "/staff/disputes", label: "Disputes", needs: "disputes.read" },
  { href: "/staff/makers", label: "Makers", needs: "makers.read" },
  { href: "/staff/reports", label: "Reports", needs: "reports.decide" },
  { href: "/staff/finance", label: "Finance", needs: "finance.read" },
  { href: "/staff/audit", label: "Audit trail", needs: "audit.read" },
];

/** Whether the address is this section or a page inside it; every section is inside the overview's. */
const isAt = (href: string, path: string): boolean =>
  path === href || (href !== "/staff" && path.startsWith(`${href}/`));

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
      <a class="rail-brand" href="/staff"
        ><img src="/favicon.svg" alt="" width="26" height="26" /><span
          >Loomhaven<small>Staff</small></span
        ></a
      >
      <nav aria-label="Staff">
        ${LINKS.filter((l) => staff.may.includes(l.needs)).map(
          (l) =>
            html`<a href="${l.href}" ${isAt(l.href, visit.path) ? "aria-current=page" : ""}
              >${l.label}</a
            >`,
        )}
      </nav>
      <p class="rail-me">
        <b>${staff.name}</b
        >${staff.roleName !== staff.name && html`<span>${staff.roleName}</span>`}<a href="/"
          >Open the shop</a
        >
      </p>
    </aside>
    <div class="desk-main">
      <header class="desk-head">
        <h1>${title}</h1>
        ${actions}
      </header>
      ${body}
    </div>
  </div>`;

/** A staff page; whoever has no staff role gets a way in, or a plain no. */
export function desk(
  title: string,
  draw: (visit: Visit, staff: Staff) => Promise<Screen & { actions?: Html }>,
): View {
  return async (visit) => {
    const { visitor, staff } = await shared.loadMe();
    if (!visitor) return askToSignIn(visit, "Staff");
    if (!staff)
      return {
        title,
        body: html`<h1 class="sr">Staff</h1>
          ${empty("This is the staff area", "Your account does not work at Loomhaven. In the demo you can enter as staff.", { href: "/demo", label: "Try the demo" })}`,
      };
    const here = LINKS.find((l) => isAt(l.href, visit.path));
    if (here && !staff.may.includes(here.needs))
      return {
        title,
        body: frame(
          visit,
          staff,
          title,
          empty(
            "Your role does not include this",
            `You are here as ${staff.roleName.toLowerCase()}. Another role works with this page.`,
            { href: "/staff", label: "Go to the overview" },
          ),
        ),
      };
    const screen = await draw(visit, staff);
    return {
      ...screen,
      body: frame(visit, staff, screen.title, screen.body, screen.actions),
      mount(main) {
        // On a phone the links scroll sideways; the current one must be in sight.
        const links = must(main, ".rail nav");
        const here = links.querySelector<HTMLElement>("[aria-current]");
        if (here) links.scrollLeft = here.offsetLeft - links.offsetLeft;
        screen.mount?.(main);
      },
    };
  };
}

/** A form in a dialog that closes when the server has said yes. */
export function ask(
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

export const reasonField = (hint: string): Html =>
  field({
    name: "reason",
    label: "Reason",
    hint,
    rows: 2,
    problem: "Say why, in a few words.",
    extra: 'minlength="3" maxlength="300"',
  });

export const cents = (value: string): number => Math.round(Number(value) * 100);

/** The whole row leads to its page; the link in it serves the keyboard. */
export function openRow(e: Event): void {
  if (!(e.target instanceof Element) || e.target.closest("a, button")) return;
  if (getSelection()?.isCollapsed) e.target.closest("tbody tr")?.querySelector("a")?.click();
}
