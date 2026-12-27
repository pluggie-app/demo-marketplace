import { isOverdue, OUTCOMES, PROBLEMS, type DisputeStatus } from "../../src/dispute-list.ts";
import type { Dispute, Message, Side } from "../../src/disputes.ts";
import { html, type Html } from "./html.ts";
import { send } from "./state.ts";
import { choose, day, field, named, onSubmit, text, toast } from "./ui.ts";

/** The thread of a dispute, as the buyer, the maker and the staff see it. */

export const STATUS: Record<DisputeStatus, string> = {
  open: "With Loomhaven staff",
  waiting_buyer: "Waiting for the buyer",
  waiting_maker: "Waiting for the maker",
  closed: "Closed",
};

const HOUR = 3_600_000;
export function dueFlag(
  d: { status: DisputeStatus; dueAt: number },
  now = Date.now(),
): Html | false {
  if (d.status === "closed") return false;
  const hours = Math.max(1, Math.round(Math.abs(d.dueAt - now) / HOUR));
  const span = hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
  return isOverdue(d, now)
    ? html`<span class="flag bad">Overdue by ${span}</span>`
    : html`<span class="flag quiet">Due in ${span}</span>`;
}

const SIDES: Record<Side, string> = { buyer: "Buyer", maker: "Maker", staff: "Loomhaven" };
export const talk = (messages: readonly Message[], me: Side): Html =>
  html`<ol class="talk">
    ${messages.map(
      (m) =>
        html`<li data-side="${m.side}" ${m.side === me ? "data-mine" : ""}>
          <p class="who"><b>${m.name}</b> <span>${SIDES[m.side]}, ${day(m.at)}</span></p>
          <p>${m.text}</p>
        </li>`,
    )}
  </ol>`;

/** A dispute under the parcel it is about. `at` is where an answer goes. */
export const disputeBox = (d: Dispute, me: "buyer" | "maker", at: string): Html =>
  html`<section class="dispute" data-dispute="${d.ref}">
    <header>
      <h3>${PROBLEMS[d.problem]}</h3>
      <span class="flag ${d.status === `waiting_${me}` ? "bad" : "quiet"}"
        >${d.status === `waiting_${me}` ? "Waiting for your answer" : STATUS[d.status]}</span
      >
    </header>
    ${talk(d.messages, me)}
    ${
      d.status === "closed"
        ? d.outcome && html`<p class="note">Closed: ${OUTCOMES[d.outcome].toLowerCase()}.</p>`
        : html`<form class="stack" data-answer="${at}">
            ${field({ name: "text", label: "Your answer", hint: me === "buyer" ? "The maker and Loomhaven staff read it." : "The buyer and Loomhaven staff read it.", rows: 2, problem: "Write a few words.", extra: 'minlength="3" maxlength="2000"' })}
            <div><button class="button plain" type="submit">Send</button></div>
          </form>`
    }
  </section>`;

export const reportBox = (number: string, parcel: string): Html =>
  html`<details class="review-box">
    <summary>Report a problem</summary>
    <form class="stack" data-report="${parcel}" data-number="${number}">
      ${choose("problem", "What is wrong", named(PROBLEMS), "damaged")}
      ${field({ name: "text", label: "What happened", hint: "The maker and Loomhaven staff read it. Staff answer within a day.", rows: 3, problem: "Say what happened, in a few words.", extra: 'minlength="3" maxlength="2000"' })}
      <div><button class="button" type="submit">Send report</button></div>
    </form>
  </details>`;

export function mountTalk(main: HTMLElement, again: () => void): void {
  for (const f of main.querySelectorAll<HTMLFormElement>("[data-answer]"))
    onSubmit(f, async (data) => {
      await send("POST", f.dataset.answer ?? "", {
        text: text(data, "text"),
      });
      toast("Sent.");
      again();
    });
  for (const f of main.querySelectorAll<HTMLFormElement>("[data-report]"))
    onSubmit(f, async (data) => {
      await send("POST", `/orders/${f.dataset.number}/disputes`, {
        parcel: f.dataset.report,
        problem: text(data, "problem"),
        text: text(data, "text"),
      });
      toast("Sent. Loomhaven staff and the maker have your report.");
      again();
    });
}
