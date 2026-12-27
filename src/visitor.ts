import { z } from "zod";
import { DEMO_PARTS } from "./parts.ts";

export { DEMO_PARTS };

/** Who is visiting. The server makes every id; nothing a visitor types becomes one. */

export const VISITOR_KINDS = [
  "guest",
  "user",
  ...DEMO_PARTS.map((part) => `demo-${part}` as const),
] as const;
export const visitorSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(VISITOR_KINDS),
  name: z.string().max(200),
  email: z.string().max(320),
  /** Seconds since 1970. */
  exp: z.number(),
});
export type Visitor = z.infer<typeof visitorSchema>;

const DEMO = "demo_";
const GUEST = "guest_";

export const isDemo = (id: string): boolean => id.startsWith(DEMO);
export const isGuest = (id: string): boolean => id.startsWith(GUEST);
/** Both ids carry the time the visit started, so an old visit can be found and erased. */
const idFrom = (kind: string, now: number): string =>
  `${kind}${now.toString(36)}_${crypto.randomUUID()}`;
export const newDemoId = (now = Date.now()): string => idFrom(DEMO, now);
export const newGuestId = (now = Date.now()): string => idFrom(GUEST, now);
const DAY = 24 * 3_600_000;

/** When the visit began, read from its id. */
export const startedAt = (id: string): number =>
  parseInt(/^[a-z]+_([0-9a-z]+)_/.exec(id)?.[1] ?? "0", 36);

/** A demo visit is kept for a day; a guest's cart outlives the seven days of their cookie by one. */
const keptSince = (id: string, now: number): number => now - (isDemo(id) ? 1 : 8) * DAY;
export function isOldVisit(id: string, now: number): boolean {
  if (!isDemo(id) && !isGuest(id)) return false;
  return startedAt(id) < keptSince(id, now);
}
/** Ids of one kind sort by their start, so every id below this one is old. */
export const oldBefore = (kind: string, now: number): string =>
  `${kind}${keptSince(kind, now).toString(36)}`;
export const isMakerDemo = (v: Visitor): boolean => v.kind === "demo-maker";
