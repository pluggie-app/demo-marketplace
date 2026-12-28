import { z } from "zod";
import { hmac } from "./hmac.ts";
import { McpError, type Mcp } from "./mcp.ts";
import { anything, find } from "./store.ts";

/** Puts the panel's Function in place, and presses its buttons for a test on the live shop. */

export const STAFF_FUNCTION = "staff-action";
const GROUP = "staff-action";

/** What the Function shows the Worker; made from the Worker's own secret, so nobody has to keep it. */
export const panelKey = (secret: string): Promise<string> => hmac(secret, "staff-action");

export async function deployStaffFunction(
  mcp: Mcp,
  input: { code: string; url: string; key: string },
): Promise<string> {
  await mcp.call("create_secret_group", { name: GROUP }, anything).catch((err: unknown) => {
    if (!(err instanceof McpError && /E_CONFLICT|exists/i.test(err.detail))) throw err;
  });
  const values = { STAFF_ACTION_URL: input.url, STAFF_ACTION_KEY: input.key };
  for (const [name, value] of Object.entries(values))
    await mcp.call("set_secret", { group: GROUP, name, value }, anything);
  await mcp.call(
    "deploy_function",
    {
      name: STAFF_FUNCTION,
      code: input.code,
      public: false,
      groups: [GROUP],
      timeoutMs: 60_000,
    },
    anything,
  );
  return `${STAFF_FUNCTION} deployed`;
}

const TESTER = "live-test";

/** Only a Function of the project may send the event headers, so a test needs one of its own. */
const PRESS_CODE = `export default { async fetch(request, vars) {
  const { run, event } = await request.json();
  const res = await fetch(vars.PLUGGIE_API_URL + "/api/v1/_fn/${STAFF_FUNCTION}", {
    method: "POST",
    headers: {
      authorization: "Bearer " + vars.PLUGGIE_FUNCTION_TOKEN,
      "content-type": "application/json",
      "x-pluggie-event": "panel.action",
      "x-pluggie-delivery-id": run,
    },
    body: JSON.stringify(event),
  });
  return Response.json({ status: res.status, answer: await res.text() });
} };`;

/** A press names its record by its id or by a field, because the staff pages show few ids. */
export const pressInput = z
  .array(
    z.object({
      run: z.uuid(),
      collection: z.string(),
      action: z.string(),
      record: z.union([
        z.object({ id: z.string() }),
        z.object({ field: z.string(), value: z.string() }),
      ]),
      input: z.record(z.string(), z.unknown()).optional(),
      reason: z.string().optional(),
    }),
  )
  .min(1)
  .max(8);

const invoked = z.object({ status: z.number(), body: z.string() });
const answered = z.object({ status: z.number(), answer: z.string() });

export async function press(
  mcp: Mcp,
  presses: z.infer<typeof pressInput>,
): Promise<{ answers: unknown[]; direct: unknown; failed?: string; trail: unknown[] }> {
  const invoke = (fn: string, body: unknown) =>
    mcp.call(
      "invoke_function",
      {
        name: fn,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
      invoked,
    );
  // A new name each time: a name used again just after its deletion runs with a dead token.
  const name = `staff-press-${Date.now().toString(36)}`;
  await mcp.call(
    "deploy_function",
    { name, code: PRESS_CODE, public: false, groups: [], timeoutMs: 60_000 },
    anything,
  );
  const answers: unknown[] = [];
  let direct: unknown;
  let failed: string | undefined;
  try {
    for (const { run, record, ...button } of presses) {
      const id =
        "id" in record
          ? record.id
          : (await find(mcp, button.collection, z.object({}), [{ op: "eq", ...record }]))[0]?.id;
      if (!id) throw new Error(`no such record in ${button.collection}`);
      const event = {
        event: "panel.action",
        ...button,
        record: { id, data: {} },
        person: { id: TESTER, email: null },
        revision: "1",
      };
      const { body } = await invoke(name, { run, event });
      answers.push(answered.parse(JSON.parse(body)));
    }
    direct = await invoke(STAFF_FUNCTION, {});
  } catch (err) {
    // The presses before this one did their work, so their answers are still told.
    failed = String(err);
  } finally {
    await mcp.call("delete_function", { name }, anything);
  }
  const lines = z.object({ action: z.string(), subject: z.string(), after: z.unknown() });
  const trail = await find(mcp, "staff_log", lines, [
    { field: "actor", op: "eq", value: `Panel member ${TESTER}` },
  ]);
  return { answers, direct, ...(failed ? { failed } : {}), trail };
}
