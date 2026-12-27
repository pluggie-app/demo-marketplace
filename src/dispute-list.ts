/** What a dispute can be about, how it can end, and the queue's views. Shared with the browser. */

export const DISPUTE_STATUSES = ["open", "waiting_buyer", "waiting_maker", "closed"] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const PROBLEMS = {
  damaged: "Arrived damaged",
  missing: "Did not arrive",
  different: "Not as described",
  late: "Not sent in time",
} as const;
export type Problem = keyof typeof PROBLEMS;
export const PROBLEM_KEYS = Object.keys(PROBLEMS) as [Problem, ...Problem[]];

export const OUTCOMES = {
  refund: "Full refund, buyer keeps the pieces",
  return: "Full refund, pieces go back on sale",
  part: "Part refund, buyer keeps the pieces",
  none: "No refund",
} as const;
export type Outcome = keyof typeof OUTCOMES;
export const OUTCOME_KEYS = Object.keys(OUTCOMES) as [Outcome, ...Outcome[]];

export interface DisputeRow {
  ref: string;
  number: string;
  buyer: string;
  maker: string;
  problem: Problem;
  status: DisputeStatus;
  owner: string;
  openedAt: number;
  dueAt: number;
  /** A refund that ends it waits for a manager. */
  toApprove: boolean;
  outcome: Outcome | null;
  closedAt: number | null;
}

export const isOverdue = (d: Pick<DisputeRow, "status" | "dueAt">, now: number): boolean =>
  d.status !== "closed" && d.dueAt < now;

const open = (d: DisputeRow): boolean => d.status !== "closed";
const VIEWS = {
  open: { name: "All open", fits: open },
  mine: { name: "Mine", fits: (d: DisputeRow, me: string) => open(d) && d.owner === me },
  unowned: { name: "Nobody's yet", fits: (d: DisputeRow) => open(d) && d.owner === "" },
  overdue: {
    name: "Overdue",
    fits: (d: DisputeRow, _me: string, now: number) => isOverdue(d, now),
  },
  approve: { name: "Refund to approve", fits: (d: DisputeRow) => open(d) && d.toApprove },
  closed: { name: "Closed", fits: (d: DisputeRow) => !open(d) },
} as const satisfies Record<
  string,
  { name: string; fits: (d: DisputeRow, me: string, now: number) => boolean }
>;
export type QueueView = keyof typeof VIEWS;
export const QUEUE_VIEWS = Object.keys(VIEWS) as QueueView[];
export const queueName = (view: QueueView): string => VIEWS[view].name;
export const isQueueView = (value: string | null): value is QueueView =>
  value !== null && Object.hasOwn(VIEWS, value);

/** The view's disputes, the one due soonest first; closed ones, the last closed first. */
export function queue(
  all: readonly DisputeRow[],
  view: QueueView,
  me: string,
  now: number,
): DisputeRow[] {
  return all
    .filter((d) => VIEWS[view].fits(d, me, now))
    .sort((a, b) =>
      view === "closed" ? (b.closedAt ?? 0) - (a.closedAt ?? 0) : a.dueAt - b.dueAt,
    );
}
