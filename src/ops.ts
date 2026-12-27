import { z } from "zod";
import { McpError, type Mcp } from "./mcp.ts";
import { CHANNEL, CURRENCY } from "./model.ts";

/** Operator steps, run inside the Worker because only the Worker holds the environment token. */

const anything = z.unknown();

const PROBES: [string, Record<string, unknown>][] = [
  ["get_project_info", {}],
  ["list_collections", {}],
  ["catalog_products_list", { status: "active", channel: CHANNEL, limit: 2 }],
  ["catalog_prices_resolve", { skus: ["harbour-mug"], channel: CHANNEL, currency: CURRENCY }],
  ["subscriptions_plans_public", {}],
  ["payments_merchant_get", {}],
  ["notify_templates_list", {}],
  ["auth_settings_get", {}],
  ["query_entries", { collection: "vendors", limit: 1 }],
  ["query_entries", { collection: "orders", limit: 1 }],
];

/** Calls each service once, reading only, and reports what it answered. */
export async function probe(mcp: Mcp): Promise<{ tool: string; ok: boolean; detail: string }[]> {
  return Promise.all(
    PROBES.map(async ([tool, args]) => {
      try {
        const out = await mcp.call(tool, args, anything);
        return { tool, ok: true, detail: JSON.stringify(out).slice(0, 1500) };
      } catch (err) {
        const detail = err instanceof McpError ? err.detail : String(err);
        return { tool, ok: false, detail: detail.slice(0, 400) };
      }
    }),
  );
}

const REST_PROBES = [
  ["auth", "/v1/settings"],
  ["auth", "/v1/users?limit=1"],
  ["subscriptions", "/plans/public"],
  ["subscriptions", "/plans"],
] as const;

/** The same check for services that only answer over REST. */
export async function probeRest(
  baseUrl: string,
  token: string,
): Promise<{ path: string; status: number; detail: string }[]> {
  return Promise.all(
    REST_PROBES.map(async ([service, path]) => {
      const res = await fetch(`${baseUrl}/api/v1/_svc/${service}${path}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      return { path: service + path, status: res.status, detail: (await res.text()).slice(0, 500) };
    }),
  );
}
