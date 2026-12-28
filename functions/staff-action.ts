/**
 * The one Function the staff panel's buttons call. It holds no rule of the shop: it hands the button's
 * event to the shop's own server, which runs the same code as the staff pages, and passes the answer back.
 */

/** Pluggie sets these two itself and removes them from any call that comes from outside. */
const EVENT_HEADER = "x-pluggie-event";
const RUN_HEADER = "x-pluggie-delivery-id";

const refuse = (error: string, status: number): Response => Response.json({ error }, { status });

function setting(vars: Record<string, unknown>, name: string): string {
  const value = vars[name];
  if (typeof value !== "string" || value === "") throw new Error(`${name} is not set`);
  return value;
}

export async function answer(
  request: Request,
  vars: Record<string, unknown>,
  send: typeof fetch = fetch,
): Promise<Response> {
  if (request.headers.get(EVENT_HEADER) !== "panel.action")
    return refuse("Only the staff panel can call this.", 403);
  const run = request.headers.get(RUN_HEADER);
  if (!run) return refuse("This request has no run id.", 400);
  try {
    const res = await send(setting(vars, "STAFF_ACTION_URL"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-panel-key": setting(vars, "STAFF_ACTION_KEY"),
        "x-panel-run": run,
      },
      body: await request.text(),
      signal: AbortSignal.timeout(50_000),
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json" },
    });
  } catch (err) {
    console.error(err instanceof Error ? err.message : "unknown failure");
    // The shop may have done it, so the panel must not call this a refusal.
    return refuse(
      "This did not finish. Reload the record and look before you press it again.",
      500,
    );
  }
}

export default {
  fetch: (request: Request, vars: Record<string, unknown>): Promise<Response> =>
    answer(request, vars),
};
