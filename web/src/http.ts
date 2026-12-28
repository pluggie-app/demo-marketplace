import { z } from "zod";
import { ShopError, type ShopErrorCode } from "../../src/errors.ts";
import { McpError } from "../../src/mcp.ts";

/** Reading requests and answering them. */

const STATUS: Record<ShopErrorCode, number> = {
  not_found: 404,
  forbidden: 403,
  sign_in: 401,
  invalid: 422,
  conflict: 409,
  payment_failed: 402,
  empty_cart: 409,
  busy: 429,
  unavailable: 503,
};

/** A form the visitor can correct: one sentence for each field. */
export class InputError extends Error {
  constructor(readonly fields: Record<string, string>) {
    super("input refused");
  }
}

export function json(data: unknown, status = 200, cookies: readonly string[] = []): Response {
  const res = new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
  for (const c of cookies) res.headers.append("set-cookie", c);
  return res;
}

export function seeOther(to: string, cookies: readonly string[] = []): Response {
  const res = new Response(null, {
    status: 303,
    headers: { location: to, "cache-control": "no-store" },
  });
  for (const c of cookies) res.headers.append("set-cookie", c);
  return res;
}

const MAX_BODY = 2_500_000;

export async function readBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.infer<S>> {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new ShopError("invalid", "That request was not understood.");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new ShopError("invalid", "That is too large to send.");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ShopError("invalid", "That request was not understood.");
  }
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues) fields[issue.path.join(".")] ??= issue.message;
  throw new InputError(fields);
}

/** Turns a failure into one sentence for the visitor; the detail goes to the log only. */
export function failure(err: unknown, where: string): Response {
  if (err instanceof InputError)
    return json({ error: "Check the marked fields.", code: "invalid", fields: err.fields }, 422);
  if (err instanceof ShopError)
    return json({ error: err.message, code: err.code }, STATUS[err.code]);
  const id = crypto.randomUUID().slice(0, 8);
  const detail = err instanceof McpError ? `${err.tool}: ${err.detail}` : String(err);
  console.error(JSON.stringify({ level: "error", id, where, detail: detail.slice(0, 600) }));
  const busy = err instanceof McpError && err.detail.includes("E_RATE_LIMITED");
  return json(
    {
      error: busy
        ? "The shop is busy. Wait a moment, then try again."
        : "The shop did not answer. Nothing was changed on your side. Try again.",
      code: busy ? "busy" : "unavailable",
      ref: id,
    },
    503,
  );
}

export function cookieOf(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

export function setCookie(name: string, value: string, seconds: number, secure: boolean): string {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? "; Secure" : ""}`;
}
