import type { Rating } from "../../src/reviews.ts";
import { html, Html, must, put } from "./html.ts";
import { ApiError } from "./state.ts";

/** Pieces every screen shares: icons, fields, forms, notices, dialogs. */

const ICONS = {
  heart:
    '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10Z"/>',
  bag: '<path d="M5 8.500h14l-1 11.500H6L5 8.500Z"/><path d="M8.500 11V7a3.500 3.500 0 0 1 7 0v4"/>',
  person:
    '<circle cx="12" cy="8.500" r="3.800"/><path d="M4.500 20c.8-4 3.800-5.800 7.500-5.800s6.700 1.800 7.500 5.800"/>',
  search: '<circle cx="10.800" cy="10.800" r="6"/><path d="m15.300 15.300 4.700 4.700"/>',
  home: '<path d="M4 11.500 12 4.500l8 7V20h-5.500v-5h-5v5H4v-8.500Z"/>',
  grid: '<path d="M4.500 4.500h6v6h-6zM13.500 4.500h6v6h-6zM4.500 13.500h6v6h-6zM13.500 13.500h6v6h-6z"/>',
  arrow: '<path d="M4.500 12h15M13.500 6l6 6-6 6"/>',
  minus: '<path d="M6 12h12"/>',
  plus: '<path d="M6 12h12M12 6v12"/>',
  bin: '<path d="M5 7h14M10 7V4.500h4V7M7 7l.8 12.500h8.400L17 7"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  parcel:
    '<path d="M4.500 8 12 4.500 19.500 8v8.500L12 20l-7.500-3.500V8Z"/><path d="M4.500 8 12 11.500 19.500 8M12 11.500V20"/>',
} as const;

export const icon = (name: keyof typeof ICONS): Html =>
  new Html(
    `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`,
  );

export const day = (ms: number): string =>
  new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(ms);

export const optionText = (options: Record<string, string>): string =>
  Object.values(options)
    .filter((v) => v !== "standard")
    .join(", ");

export const stars = (r: Rating | null): Html | null =>
  r &&
  html`<span class="rating"
    ><span
      class="stars"
      style="--of:${r.average / 5}"
      role="img"
      aria-label="${r.average} out of 5"
    ></span>
    ${r.count} ${r.count === 1 ? "review" : "reviews"}</span
  >`;

export const picture = (src: string, alt: string, eager = false): Html =>
  html`<img
    src="${src}"
    alt="${alt}"
    width="1200"
    height="1500"
    ${eager ? "fetchpriority=high" : "loading=lazy"}
    decoding="async"
  />`;

export const empty = (
  title: string,
  text: string,
  action?: { href: string; label: string },
): Html =>
  html`<div class="empty">
    <div class="empty-weave" aria-hidden="true"></div>
    <h2>${title}</h2>
    <p>${text}</p>
    ${action && html`<a class="button" href="${action.href}">${action.label}</a>`}
  </div>`;

interface FieldOptions {
  name: string;
  label: string;
  /** What to say when the browser finds the value wrong. */
  problem?: string;
  type?: string;
  value?: string | number;
  hint?: string;
  autocomplete?: string;
  rows?: number;
  optional?: boolean;
  /** More attributes, written by this app only. */
  extra?: string;
}

export function field(o: FieldOptions): Html {
  const id = `f-${o.name.replace(/\W/g, "-")}`;
  const attrs = new Html(
    [
      `id="${id}" name="${o.name}" aria-invalid="false" data-error="${id}-e"`,
      o.optional ? "" : "required",
      o.autocomplete ? `autocomplete="${o.autocomplete}"` : "",
      o.hint ? `aria-describedby="${id}-h"` : "",
      o.extra ?? "",
    ].join(" "),
  );
  return html`<div class="field">
    <label for="${id}">${o.label}${o.optional && html` <small>optional</small>`}</label>
    ${o.hint && html`<span class="hint" id="${id}-h">${o.hint}</span>`}
    ${
      o.rows
        ? html`<textarea ${attrs} rows="${o.rows}">${o.value ?? ""}</textarea>`
        : html`<input type="${o.type ?? "text"}" value="${o.value ?? ""}" ${attrs} />`
    }
    <p
      class="problem"
      id="${id}-e"
      data-say="${o.problem ?? `Fill in ${o.label.toLowerCase()}.`}"
      hidden
    ></p>
  </div>`;
}

/** The choices of a table of names, for `choose`. */
export const named = (names: Record<string, string>): { value: string; label: string }[] =>
  Object.entries(names).map(([value, label]) => ({ value, label }));

export const choose = (
  name: string,
  label: string,
  options: readonly { value: string; label: string }[],
  selected?: string,
): Html => {
  const id = `f-${name}`;
  return html`<div class="field">
    <label for="${id}">${label}</label>
    <select id="${id}" name="${name}" required aria-invalid="false" data-error="${id}-e">
      ${options.map(
        (o) =>
          html`<option value="${o.value}" ${o.value === selected ? "selected" : ""}>
            ${o.label}
          </option>`,
      )}
    </select>
    <p class="problem" id="${id}-e" data-say="Choose one." hidden></p>
  </div>`;
};

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const isControl = (el: unknown): el is Control =>
  el instanceof HTMLInputElement ||
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement;

function mark(el: Control, message: string | null): void {
  const problem = document.getElementById(el.dataset.error ?? "");
  el.setAttribute("aria-invalid", String(message !== null));
  if (!problem) return;
  problem.hidden = message === null;
  problem.textContent = message ?? "";
  const others = (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((id) => id && id !== problem.id);
  if (message !== null) others.push(problem.id);
  if (others.length > 0) el.setAttribute("aria-describedby", others.join(" "));
  else el.removeAttribute("aria-describedby");
}

const problemOf = (el: Control): string | null =>
  el.checkValidity()
    ? null
    : (document.getElementById(el.dataset.error ?? "")?.dataset.say ?? el.validationMessage);

/** Checks fields once they are left, then sends; server refusals land on the field they are about. */
export function onSubmit(form: HTMLFormElement, run: (data: FormData) => Promise<void>): void {
  form.noValidate = true;
  const controls = (): Control[] => [...form.elements].filter(isControl);
  form.addEventListener("focusout", (e) => {
    if (isControl(e.target) && e.target.value !== "" && e.target.dataset.error)
      mark(e.target, problemOf(e.target));
  });
  form.addEventListener("input", (e) => {
    if (isControl(e.target) && e.target.getAttribute("aria-invalid") === "true")
      mark(e.target, problemOf(e.target));
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void submit();
  });
  async function submit(): Promise<void> {
    const button = form.querySelector<HTMLButtonElement>("button[type=submit], button:not([type])");
    if (button?.getAttribute("aria-busy") === "true") return;
    const wrong = controls().filter((el) => {
      const problem = problemOf(el);
      if (el.dataset.error) mark(el, problem);
      return problem !== null;
    });
    say(form, "");
    if (wrong[0]) return wrong[0].focus();
    button?.setAttribute("aria-busy", "true");
    try {
      await run(new FormData(form));
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : {};
      const marked = controls().filter((el) => {
        const message = fields[el.name];
        if (message) mark(el, message);
        return message !== undefined;
      });
      if (marked[0]) marked[0].focus();
      else say(form, wordsOf(err));
    } finally {
      button?.removeAttribute("aria-busy");
    }
  }
}

function say(form: HTMLFormElement, message: string): void {
  let box = form.querySelector<HTMLElement>(".form-problem");
  if (!box) {
    box = document.createElement("p");
    box.className = "form-problem";
    box.setAttribute("role", "alert");
    const button = form.querySelector("button[type=submit]");
    if (button?.parentElement) button.parentElement.insertBefore(box, button);
    else form.append(box);
  }
  box.hidden = message === "";
  box.textContent = message;
}

export function wordsOf(err: unknown): string {
  if (err instanceof ApiError) return Object.values(err.fields)[0] ?? err.message;
  console.error(err);
  return "Something went wrong on this page. Reload it and try again.";
}

export const text = (data: FormData, name: string): string => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

let fading: ReturnType<typeof setTimeout> | undefined;
export function toast(message: string, link?: { href: string; label: string }): void {
  const box = must(document, "#toast");
  put(box, html`<span>${message}</span>${link && html`<a href="${link.href}">${link.label}</a>`}`);
  box.classList.add("up");
  clearTimeout(fading);
  fading = setTimeout(() => box.classList.remove("up"), 5000);
}

/** Runs an action whose result is already on screen; `undo` puts the screen back when it fails. */
export async function soon(work: Promise<unknown>, undo: () => void): Promise<void> {
  try {
    await work;
  } catch (err) {
    undo();
    toast(wordsOf(err));
  }
}

/** Asks in a dialog; resolves true only for the confirming button. */
export function confirmed(o: {
  title: string;
  text: string;
  yes: string;
  no?: string;
}): Promise<boolean> {
  const dialog = document.createElement("dialog");
  dialog.className = "ask";
  dialog.setAttribute("aria-labelledby", "ask-title");
  put(
    dialog,
    html`<form method="dialog">
      <h2 id="ask-title">${o.title}</h2>
      <p>${o.text}</p>
      <div class="row end">
        <button class="button plain" value="no">${o.no ?? "Keep it"}</button>
        <button class="button danger" value="yes">${o.yes}</button>
      </div>
    </form>`,
  );
  document.body.append(dialog);
  dialog.showModal();
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close("no");
  });
  return new Promise((resolve) =>
    dialog.addEventListener("close", () => {
      resolve(dialog.returnValue === "yes");
      dialog.remove();
    }),
  );
}
