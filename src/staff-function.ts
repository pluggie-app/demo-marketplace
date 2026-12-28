import { z } from "zod";
import { hmac } from "./hmac.ts";
import type { Mcp } from "./mcp.ts";
import { anything } from "./store.ts";

/** Puts the panel's Function in place, and presses its buttons for a test on the live shop. */

export const STAFF_FUNCTION = "staff-action";
const GROUP = "staff-action";
const PRESS = "staff-press";

/** What the Function shows the Worker; made from the Worker's own secret, so nobody has to keep it. */
export const panelKey = (secret: string): Promise<string> => hmac(secret, "staff-action");

export async function deployStaffFunction(
  mcp: Mcp,
  input: { code: string; url: string; key: string },
): Promise<string> {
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

export const pressInput = z
  .array(z.object({ run: z.uuid(), event: z.record(z.string(), z.unknown()) }))
  .min(1)
  .max(8);

export async function press(
  mcp: Mcp,
  presses: z.infer<typeof pressInput>,
): Promise<{ direct: unknown; answers: unknown[] }> {
  await mcp.call(
    "deploy_function",
    { name: PRESS, code: PRESS_CODE, public: false, groups: [], timeoutMs: 60_000 },
    anything,
  );
  const invoke = (name: string, body: unknown) =>
    mcp.call(
      "invoke_function",
      {
        name,
        method: "POST",
        headers: { "content-type": "application/json", "x-pluggie-event": "panel.action" },
        body: JSON.stringify(body),
      },
      anything,
    );
  try {
    const answers: unknown[] = [];
    for (const one of presses) answers.push(await invoke(PRESS, one));
    return { direct: await invoke(STAFF_FUNCTION, presses[0]?.event), answers };
  } finally {
    await mcp.call("delete_function", { name: PRESS }, anything);
  }
}
