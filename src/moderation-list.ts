/** Words and shapes of moderation that the browser uses too. */

export const REPORT_REASONS = {
  copied: "Copied from another maker",
  misleading: "Not what it says it is",
  unsafe: "Not safe",
  rude: "Rude or insulting",
  other: "Something else",
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;
export const REPORT_REASON_KEYS = Object.keys(REPORT_REASONS) as [ReportReason, ...ReportReason[]];

export const MAKER_STATES = {
  review: "Waiting for review",
  open: "Open",
  suspended: "Suspended",
  declined: "Declined",
} as const;
export type MakerState = keyof typeof MAKER_STATES;

export interface MakerRow {
  slug: string;
  name: string;
  craft: string;
  city: string;
  state: MakerState;
  /** Why staff suspended or declined it. */
  reason: string;
  since: number | null;
  parcels: number;
  sales: number;
  refunded: number;
  late: number;
  disputes: number;
  openDisputes: number;
  reports: number;
}

export interface ReportRow {
  id: string;
  kind: "piece" | "review";
  target: string;
  /** The piece, or the piece the review is about. */
  handle: string;
  title: string;
  words: string;
  maker: string;
  reason: ReportReason;
  text: string;
  by: string;
  at: number;
  status: "open" | "hidden" | "kept";
  decidedBy: string;
  decidedAt: number | null;
  decision: string;
}
