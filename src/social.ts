import type { ShopErrorCode } from "./errors.ts";

/** Google sign-in leaves the shop and comes back, so what the browser must remember lives in one cookie. */

export const GOOGLE_START = "/api/google/start";
export const GOOGLE_RETURN = "/api/google/return";
export const TRIP_SECONDS = 600;

export interface Trip {
  /** Proves that the browser that comes back is the one that left. */
  state: string;
  next: string;
}

/** A path of this site, or the fallback for anything else. */
export function pathHere(next: string | null, origin: string, fallback: string): string {
  if (!next || next.length > 500 || !URL.canParse(next, origin)) return fallback;
  const url = new URL(next, origin);
  return url.origin === origin ? url.pathname + url.search + url.hash : fallback;
}

export const packTrip = (trip: Trip): string => `${trip.state}.${encodeURIComponent(trip.next)}`;

export function readTrip(cookie: string | undefined): Trip | null {
  const found = /^([0-9a-f-]{36})\.(.+)$/.exec(cookie ?? "");
  if (!found?.[1] || !found[2]) return null;
  try {
    return { state: found[1], next: decodeURIComponent(found[2]) };
  } catch {
    return null;
  }
}

const PROBLEMS: Partial<Record<ShopErrorCode, string>> = {
  sign_in: "That Google sign-in ran out of time or was used already. Start again.",
  forbidden: "This account cannot sign in here. Write to us if you think it should.",
  busy: "Too many attempts. Wait a minute, then try again.",
};

/** The sentence for the `problem` code the return address leaves in the page's address. */
export function problemText(code: string | null): string | null {
  if (!code) return null;
  const known = Object.entries(PROBLEMS).find(([name]) => name === code);
  return known?.[1] ?? "Google sign-in did not finish. Try again, or use your password.";
}
