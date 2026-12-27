import type { Html } from "./html.ts";

export interface Visit {
  path: string;
  params: Record<string, string>;
  query: URLSearchParams;
  go(to: string, how?: "replace"): void;
  /** Draws the same screen again with fresh data. */
  again(): void;
}
export interface Screen {
  title: string;
  body: Html;
  mount?(main: HTMLElement): void;
}
export type View = (visit: Visit) => Promise<Screen>;

export const need = (visit: Visit, name: string): string => {
  const value = visit.params[name];
  if (value === undefined) throw new Error(`no :${name} in ${visit.path}`);
  return value;
};
