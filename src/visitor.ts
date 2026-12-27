import { z } from "zod";

/** Who is visiting. The server makes every id; nothing a visitor types becomes one. */

export const VISITOR_KINDS = ["guest", "user", "demo-shopper", "demo-maker"] as const;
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
/** Carries its start time, so old visits can be found and erased. */
export const newDemoId = (now = Date.now()): string =>
  `${DEMO}${now.toString(36)}_${crypto.randomUUID()}`;
export const newGuestId = (): string => GUEST + crypto.randomUUID();
export const isMakerDemo = (v: Visitor): boolean => v.kind === "demo-maker";
