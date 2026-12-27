import { hmac } from "./hmac.ts";
import { visitorSchema, type Visitor } from "./visitor.ts";

export const SESSION_SECONDS = 7 * 24 * 3600;

function encode(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decode(text: string): string {
  const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)));
}

export async function signSession(secret: string, visitor: Visitor): Promise<string> {
  const body = encode(JSON.stringify(visitor));
  return `${body}.${await hmac(secret, body)}`;
}

/** The visitor a cookie names, or null when it is missing, changed or out of date. */
export async function readSession(
  secret: string,
  cookie: string | undefined,
  now = Date.now(),
): Promise<Visitor | null> {
  const [body, signature, ...rest] = cookie?.split(".") ?? [];
  if (!body || !signature || rest.length > 0) return null;
  if (!sameText(await hmac(secret, body), signature)) return null;
  const parsed = visitorSchema.safeParse(JSON.parse(decode(body)));
  return parsed.success && parsed.data.exp > now / 1000 ? parsed.data : null;
}

/** Compares in the same time wherever the texts differ. */
export function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
