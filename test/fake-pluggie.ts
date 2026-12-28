import { z } from "zod";
import { artOf } from "../src/art.ts";
import { PRODUCTS, skusOf, VENDORS } from "../src/model.ts";
import { PAGES } from "../src/pages.ts";

/** Pluggie in memory, behind the same addresses the Worker calls. It keeps only what the shop relies on. */

type Data = Record<string, unknown>;
interface Entry {
  id: string;
  data: Data;
}
type Tool = (args: Data) => unknown;

const UNIQUE: Record<string, string> = {
  carts: "customer",
  wishlists: "customer",
  orders: "number",
  vendors: "slug",
  makers: "user",
  staff: "user",
  refunds: "key",
  disputes: "ref",
  order_notes: "ref",
  pages: "slug",
};

export class Refusal extends Error {}

const op = z.object({
  op: z.enum(["create", "update", "update_if", "delete"]),
  collection: z.string(),
  id: z.string().optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  if: z.unknown().optional(),
});
const text = (value: unknown): string => z.string().parse(value);
const record = z.record(z.string(), z.unknown());
const stockLines = z.array(z.object({ sku: z.string(), qty: z.number() }));

const clause = z.object({ field: z.string(), op: z.string(), value: z.unknown() });

function holds(data: Data, condition: unknown): boolean {
  const { not, any } = record.parse(condition);
  if (not) return !holds(data, not);
  if (any)
    return z
      .array(z.unknown())
      .parse(any)
      .some((c) => holds(data, c));
  const w = clause.parse(condition);
  const have = data[w.field] ?? undefined;
  if (w.op === "eq") return have === w.value;
  if (w.op === "exists") return (have !== undefined) === w.value;
  if (w.op === "lt") return typeof have === "number" && have < z.number().parse(w.value);
  if (w.op === "lte") return typeof have === "number" && have <= z.number().parse(w.value);
  if (w.op === "startsWith") return typeof have === "string" && have.startsWith(text(w.value));
  if (w.op === "in") return z.array(z.unknown()).parse(w.value).includes(have);
  throw new Refusal(`E_INVALID unknown operator ${w.op}`);
}
const matches = (data: Data, conditions: unknown): boolean =>
  z
    .array(z.unknown())
    .parse(conditions ?? [])
    .every((c) => holds(data, c));

const order = z.object({ field: z.string(), dir: z.enum(["asc", "desc"]) }).optional();
function by(
  input: unknown,
): (a: { data: Record<string, unknown> }, b: { data: Record<string, unknown> }) => number {
  const o = order.parse(input);
  if (!o) return () => 0;
  const sign = o.dir === "asc" ? 1 : -1;
  return (a, b) => sign * String(a.data[o.field]).localeCompare(String(b.data[o.field]));
}

export function createFakePluggie(environment = "env") {
  const entries = new Map<string, Entry[]>();
  const products = new Map<string, Data & { skus: { code: string }[]; status: string }>();
  const prices = new Map<string, number>();
  const stock = new Map<string, number>();
  const holds = new Map<string, z.infer<typeof stockLines>>();
  const refunds = new Set<string>();
  const payments = new Map<string, { id: string; amount: number; refunded: number }>();
  const messages: Data[] = [];
  const events: Data[] = [];
  const letters: Data[] = [];
  const people = new Map<string, { id: string; name: string; email: string; password: string }>();
  /** Tools that refuse, to show what the shop does when Pluggie is in trouble. */
  const broken = new Set<string>();
  /** A free project holds only so many rows. */
  const room = { rows: Number.POSITIVE_INFINITY };
  const ran = new Set<string>();
  let serial = 0;

  const rows = (collection: unknown): Entry[] => {
    const name = text(collection);
    const have = entries.get(name) ?? [];
    entries.set(name, have);
    return have;
  };
  const entry = (collection: unknown, id: unknown): Entry => {
    const found = rows(collection).find((e) => e.id === id);
    if (!found) throw new Refusal("E_NOT_FOUND no such entry");
    return found;
  };
  const checkUnique = (collection: string, data: Data): void => {
    const field = UNIQUE[collection];
    if (
      field &&
      data[field] !== undefined &&
      rows(collection).some((e) => e.data[field] === data[field])
    )
      throw new Refusal(`E_CONFLICT ${field} already exists`);
  };
  const add = (collection: string, data: Data): Entry => {
    checkUnique(collection, data);
    const made = { id: `${collection}-${++serial}`, data: structuredClone(data) };
    rows(collection).push(made);
    return made;
  };
  const drop = (collection: string, id: string): void => {
    entry(collection, id);
    entries.set(
      collection,
      rows(collection).filter((e) => e.id !== id),
    );
  };
  const free = (sku: string): number => {
    let held = 0;
    for (const lines of holds.values()) for (const l of lines) if (l.sku === sku) held += l.qty;
    return (stock.get(sku) ?? 0) - held;
  };
  const product = (ref: unknown) => {
    const found = products.get(text(ref));
    if (!found) throw new Refusal("E_NOT_FOUND no such product");
    return found;
  };

  const google = {
    offer: "off" as "off" | "own" | "shared",
    origins: [] as string[],
    /** One-time codes, each with the person who came back from Google. */
    codes: new Map<string, { id: string; email: string | null; name: string | null }>(),
  };
  const tools: Record<string, Tool> = {
    auth_settings_get: () => ({ allowedOrigins: google.origins, turnedOff: [] }),
    auth_settings_set: (a) => {
      google.origins = z.array(z.string()).parse(a.allowedOrigins);
      return { allowedOrigins: google.origins, turnedOff: [] };
    },
    auth_users_get: ({ id }) => {
      const found = [...people.values()].find((p) => p.id === id);
      if (!found) throw new Refusal("E_AUTH_USER_NOT_FOUND There is no such user.");
      return { id: found.id, email: found.email, createdAt: "2026-12-01T00:00:00.000Z" };
    },
    query_entries: (a) => ({
      entries: rows(a.collection)
        .filter((e) => matches(e.data, a.where))
        .sort(by(a.orderBy))
        .slice(0, z.number().parse(a.limit ?? 50)),
      nextCursor: null,
    }),
    get_entry: (a) => entry(a.collection, a.id),
    create_entry: (a) => add(text(a.collection), record.parse(a.data)),
    update_entry: (a) => Object.assign(entry(a.collection, a.id).data, record.parse(a.data)),
    update_entry_if(a) {
      const found = entry(a.collection, a.id);
      if (!matches(found.data, a.if)) throw new Refusal("E_CONFLICT the entry changed");
      return Object.assign(found.data, record.parse(a.data));
    },
    delete_entry(a) {
      drop(text(a.collection), text(a.id));
      return {};
    },
    transact(a) {
      if (typeof a.idempotencyKey === "string" && ran.has(a.idempotencyKey)) return {};
      const ops = z.array(op).max(25).parse(a.ops);
      // Everything is checked before anything is written, so a refused batch changes nothing.
      for (const o of ops) {
        if (o.op === "create") checkUnique(o.collection, o.data ?? {});
        else if (!matches(entry(o.collection, o.id).data, o.if))
          throw new Refusal(`E_CONFLICT update_if "${o.collection}": condition not met`);
      }
      const made = ops.filter((o) => o.op === "create").length;
      if (made > 0 && [...entries.values()].reduce((n, e) => n + e.length, made) > room.rows)
        throw new Refusal("E_CAP_REACHED sandbox cap reached: entries");
      for (const o of ops) {
        if (o.op === "create") add(o.collection, o.data ?? {});
        else if (o.op !== "delete") Object.assign(entry(o.collection, o.id).data, o.data);
        else drop(o.collection, text(o.id));
      }
      if (typeof a.idempotencyKey === "string") ran.add(a.idempotencyKey);
      return {};
    },
    catalog_products_list: () => ({
      items: [...products.values()].filter((p) => p.status === "active"),
      nextCursor: null,
    }),
    catalog_products_create(a) {
      const skus = z.array(z.object({ code: z.string() }).loose()).parse(a.skus);
      products.set(text(a.handle), { ...a, skus, status: "draft" });
      return {};
    },
    catalog_products_update(a) {
      const { ref, attributes, ...rest } = a;
      const found = product(ref);
      Object.assign(found, rest, {
        attributes: { ...record.parse(found.attributes), ...record.parse(attributes ?? {}) },
      });
      return {};
    },
    catalog_products_publish: (a) => Object.assign(product(a.ref), { status: "active" }),
    catalog_products_archive: (a) => Object.assign(product(a.ref), { status: "archived" }),
    catalog_prices_set(a) {
      const list = z.array(z.object({ sku: z.string(), amount: z.number() })).parse(a.entries);
      for (const e of list) prices.set(e.sku, e.amount);
      return {};
    },
    catalog_prices_resolve: (a) => ({
      items: z
        .array(z.string())
        .parse(a.skus)
        .flatMap((sku) => {
          const amount = prices.get(sku);
          return amount === undefined ? [] : [{ sku, amount }];
        }),
    }),
    catalog_stock_availability: (a) => ({
      items: z
        .array(z.string())
        .parse(a.skus)
        .map((sku) => ({ sku, available: free(sku) })),
    }),
    catalog_stock_adjust(a) {
      const sku = text(a.sku);
      const delta = z.number().parse(a.delta);
      if (typeof a.key === "string" && ran.has(a.key)) return {};
      if (free(sku) + delta < 0) throw new Refusal("E_INSUFFICIENT_STOCK");
      stock.set(sku, (stock.get(sku) ?? 0) + delta);
      if (typeof a.key === "string") ran.add(a.key);
      return {};
    },
    catalog_reservations_create(a) {
      const ref = text(a.ref);
      const lines = stockLines.parse(a.lines);
      if (holds.has(ref)) return {};
      if (lines.some((l) => free(l.sku) < l.qty)) throw new Refusal("E_INSUFFICIENT_STOCK");
      holds.set(ref, lines);
      return {};
    },
    catalog_reservations_commit(a) {
      const lines = holds.get(text(a.ref));
      if (!lines) throw new Refusal("E_NOT_FOUND no such hold");
      holds.delete(text(a.ref));
      for (const l of lines) stock.set(l.sku, (stock.get(l.sku) ?? 0) - l.qty);
      return {};
    },
    catalog_reservations_release(a) {
      if (!holds.delete(text(a.ref))) throw new Refusal("E_NOT_FOUND no such hold");
      return {};
    },
    payments_payments_create(a) {
      const key = text(a.idempotencyKey);
      if (/declin/i.test(text(a.method))) throw new Refusal("E_PAYMENT_DECLINED card declined");
      const made = payments.get(key) ?? {
        id: `pay-${++serial}`,
        amount: z.number().parse(a.amount),
        refunded: 0,
      };
      payments.set(key, made);
      return {
        payment: {
          id: made.id,
          status: /3ds/.test(text(a.method)) ? "requires_action" : "succeeded",
        },
      };
    },
    payments_refunds_create(a) {
      const p = [...payments.values()].find((one) => one.id === a.paymentId);
      if (!p) throw new Refusal("E_NOT_FOUND no such payment");
      const key = text(a.idempotencyKey);
      if (refunds.has(key)) return {};
      const amount = a.amount === undefined ? p.amount - p.refunded : z.number().parse(a.amount);
      if (amount <= 0 || p.refunded + amount > p.amount)
        throw new Refusal("E_VALIDATION more than was paid");
      refunds.add(key);
      p.refunded += amount;
      return {};
    },
    notify_send(a) {
      messages.push(a);
      return {};
    },
    webhooks_events_publish(a) {
      events.push(a);
      return {};
    },
    media_upload: (a) => ({
      id: `asset-${++serial}`,
      url: `https://pluggie.app/media/${text(a.filename)}`,
    }),
  };

  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

  function useTool(body: unknown): Response {
    const { params } = z
      .object({ params: z.object({ name: z.string(), arguments: record }) })
      .parse(body);
    const answer = (value: string, isError = false) =>
      json({
        jsonrpc: "2.0",
        id: 1,
        result: { isError, content: [{ type: "text", text: value }] },
      });
    const tool = tools[params.name];
    try {
      if (!tool) throw new Refusal(`E_UNKNOWN_TOOL ${params.name}`);
      if (broken.has(params.name)) throw new Refusal("E_INTERNAL the service is down");
      return answer(JSON.stringify(tool(params.arguments)));
    } catch (err) {
      if (err instanceof Refusal) return answer(err.message, true);
      throw err;
    }
  }

  const credentials = z.object({
    email: z.string(),
    password: z.string(),
    name: z.string().optional(),
  });
  function options(origin: string | null): Response {
    if (broken.has("auth_options")) return json({ code: "E_INTERNAL" }, 500);
    const shared = google.offer === "shared";
    const res = json({
      methods: { password: true, google: google.offer !== "off" },
      sharedConnections: shared ? ["google"] : [],
      notice: shared ? "Development sign-in by Pluggie. Not for production." : null,
    });
    if (origin && google.origins.includes(origin))
      res.headers.set("access-control-allow-origin", origin);
    return res;
  }
  function auth(path: string, body: unknown): Response {
    if (path === "/handoff") {
      const { code } = z.object({ code: z.string() }).parse(body);
      const user = google.codes.get(code);
      if (!google.codes.delete(code)) return json({ code: "E_AUTH_CODE_INVALID" }, 400);
      return json({ status: "signed_in", refreshToken: "refresh", user });
    }
    if (path === "/sign-out") return json({});
    const c = credentials.parse(body);
    const known = people.get(c.email);
    if (path === "/sign-up") {
      if (known) return json({ code: "E_AUTH_EMAIL_TAKEN" }, 409);
      const person = { ...c, id: `person-${++serial}`, name: c.name ?? "" };
      people.set(c.email, person);
      return json({ refreshToken: "refresh", user: person });
    }
    if (!known || known.password !== c.password)
      return json({ code: "E_AUTH_INVALID_CREDENTIALS" }, 401);
    return json({ refreshToken: "refresh", user: known });
  }

  const fetchFn: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    const body: unknown = request.method === "POST" ? await request.json() : null;
    if (path === "/api/mcp") return useTool(body);
    const door = `/api/v1/_svc/auth/id/${environment}`;
    if (path === `${door}/options`) return options(request.headers.get("origin"));
    if (path.startsWith(door)) return auth(path.slice(door.length), body);
    if (path.startsWith("/api/v1/_svc/auth/v1/users/") && request.method === "DELETE") {
      for (const [email, p] of people)
        if (p.id === decodeURIComponent(path.split("/").at(-1) ?? "")) people.delete(email);
      return json({});
    }
    if (path.endsWith("/_forms/contact")) {
      letters.push(record.parse(body));
      return json({});
    }
    if (path.startsWith("/api/v1/_svc/notify")) return json({ items: [], unread: 0 });
    return json({ code: "E_NOT_FOUND", error: path }, 404);
  };

  for (const v of VENDORS) add("vendors", { ...v, status: "sample" });
  for (const p of PAGES)
    add("pages", {
      slug: p.slug,
      title: p.title,
      body: p.body,
      status: "published",
      seo: { description: p.description },
    });
  for (const p of PRODUCTS) {
    const skus = skusOf(p);
    products.set(p.handle, {
      handle: p.handle,
      title: { en: p.title },
      description: { en: p.description },
      attributes: {
        vendor: VENDORS.find((v) => v.slug === p.vendor)?.name,
        kind: p.kind,
        material: p.material,
        image: artOf(p.handle, skus[0]?.options ?? {}),
        price_from: Math.min(...skus.map((s) => s.cents)),
      },
      options: p.axes.map((a) => ({ name: a.name, values: [...a.values] })),
      skus: skus.map((s) => ({ code: s.code, options: s.options })),
      status: "active",
    });
    for (const s of skus) {
      prices.set(s.code, s.cents);
      stock.set(s.code, p.stock);
    }
  }

  const userId = (email: string): string => {
    const person = [...people.values()].find((one) => one.email === email);
    if (!person) throw new Error(`nobody signed up as ${email}`);
    return person.id;
  };
  return {
    fetchFn,
    rows,
    free,
    prices,
    payments,
    messages,
    events,
    letters,
    people,
    google,
    broken,
    room,
    add,
    userId,
  };
}
export type FakePluggie = ReturnType<typeof createFakePluggie>;
