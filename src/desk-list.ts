import type { DeskRow } from "./desk.ts";

/** Searching, narrowing and sorting the order list. The browser does it on rows it already has. */

const VIEWS = {
  all: () => true,
  waiting: (o: DeskRow) => o.waiting > 0,
  late: (o: DeskRow) => o.late,
  packing: (o: DeskRow) => o.status === "paid",
  sent: (o: DeskRow) => o.status === "shipped",
  arrived: (o: DeskRow) => o.status === "delivered",
  refunded: (o: DeskRow) => o.refunded > 0 && o.status !== "cancelled",
  cancelled: (o: DeskRow) => o.status === "cancelled",
} satisfies Record<string, (o: DeskRow) => boolean>;
export type DeskView = keyof typeof VIEWS;
export const DESK_VIEWS = Object.keys(VIEWS) as DeskView[];

const SORTS = {
  newest: (a: DeskRow, b: DeskRow) => b.placedAt - a.placedAt,
  oldest: (a: DeskRow, b: DeskRow) => a.placedAt - b.placedAt,
  total: (a: DeskRow, b: DeskRow) => b.total - a.total,
} satisfies Record<string, (a: DeskRow, b: DeskRow) => number>;
export type DeskSort = keyof typeof SORTS;

export interface DeskQuery {
  q: string;
  view: DeskView;
  maker: string;
  sort: DeskSort;
}

/** Reads the address of the page; a value it does not know counts as not given. */
export function readDeskQuery(query: URLSearchParams): DeskQuery {
  const view = query.get("view") ?? "";
  const sort = query.get("sort") ?? "";
  return {
    q: query.get("q") ?? "",
    view: Object.hasOwn(VIEWS, view) ? (view as DeskView) : "all",
    maker: query.get("maker") ?? "",
    sort: Object.hasOwn(SORTS, sort) ? (sort as DeskSort) : "newest",
  };
}

export function writeDeskQuery(query: DeskQuery): string {
  const out = new URLSearchParams();
  if (query.q) out.set("q", query.q);
  if (query.view !== "all") out.set("view", query.view);
  if (query.maker) out.set("maker", query.maker);
  if (query.sort !== "newest") out.set("sort", query.sort);
  return out.size > 0 ? `?${out}` : "";
}

/** Every word has to be somewhere in the order: number, buyer, city, maker, piece or tracking. */
function found(o: DeskRow, q: string): boolean {
  const text = [o.number, o.buyer, o.city, ...o.makers, ...o.titles, ...o.tracking]
    .join(" ")
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** The orders to show, and how many each view would hold under the same search and maker. */
export function deskList(rows: readonly DeskRow[], query: DeskQuery) {
  const fits = rows.filter(
    (o) => (!query.maker || o.makers.includes(query.maker)) && found(o, query.q.trim()),
  );
  return {
    rows: fits.filter(VIEWS[query.view]).sort(SORTS[query.sort]),
    counts: Object.fromEntries(
      DESK_VIEWS.map((view) => [view, fits.filter(VIEWS[view]).length]),
    ) as Record<DeskView, number>,
  };
}
