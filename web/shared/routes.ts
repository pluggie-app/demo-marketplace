/** Every address of the site: the Worker answers 404 for the rest, and the browser picks its screen here. */

export type Section = "public" | "private";
export interface Route {
  name: string;
  /** `:part` matches one path segment. */
  path: string;
  title: string;
  description?: string;
  section: Section;
}

const route = (name: string, path: string, title: string, description?: string): Route => ({
  name,
  path,
  title,
  section: "public",
  ...(description ? { description } : {}),
});
const own = (name: string, path: string, title: string): Route => ({
  name,
  path,
  title,
  section: "private",
});

export const ROUTES: readonly Route[] = [
  route(
    "home",
    "/",
    "Handmade goods, straight from the maker",
    "A market of independent workshops: ceramics, textiles, lighting, stationery and jewelry.",
  ),
  route(
    "shop",
    "/shop",
    "Shop everything",
    "Every handmade piece on Loomhaven, by craft and maker.",
  ),
  route("collection", "/collections/:slug", "Collection"),
  route("product", "/products/:handle", "Piece"),
  route("makers", "/makers", "The makers", "The workshops behind every piece on Loomhaven."),
  route("maker", "/makers/:slug", "Maker"),
  route("page", "/about", "About"),
  route("page", "/how-it-works", "How it works"),
  route("page", "/shipping", "Shipping and returns"),
  route("page", "/help", "Help"),
  route("page", "/privacy", "Privacy"),
  route("page", "/terms", "Terms"),
  route("sell", "/sell", "Sell on Loomhaven"),
  route("contact", "/contact", "Write to us"),
  route(
    "built",
    "/built-on-pluggie",
    "Built on Pluggie",
    "Which Pluggie service does what behind the Loomhaven shop.",
  ),
  route(
    "demo",
    "/demo",
    "Try the demo",
    "Walk through Loomhaven as a shopper, as a maker or as staff.",
  ),
  own("cart", "/cart", "Your cart"),
  own("checkout", "/checkout", "Checkout"),
  own("sign-in", "/sign-in", "Sign in"),
  own("sign-up", "/sign-up", "Create an account"),
  own("wishlist", "/wishlist", "Wishlist"),
  own("orders", "/account", "Your orders"),
  own("order", "/account/orders/:number", "Order"),
  own("addresses", "/account/addresses", "Addresses"),
  own("messages", "/account/messages", "Messages"),
  own("settings", "/account/settings", "Settings"),
  own("open-shop", "/sell/start", "Open your shop"),
  own("staff", "/staff", "Staff"),
  own("staff-orders", "/staff/orders", "Orders"),
  own("staff-order", "/staff/orders/:number", "Order"),
  own("staff-disputes", "/staff/disputes", "Disputes"),
  own("staff-dispute", "/staff/disputes/:ref", "Dispute"),
  own("staff-makers", "/staff/makers", "Makers"),
  own("staff-maker", "/staff/makers/:slug", "Maker"),
  own("staff-finance", "/staff/finance", "Finance"),
  own("staff-audit", "/staff/audit", "Audit trail"),
  own("staff-reports", "/staff/reports", "Reports"),
  own("workspace", "/workspace", "Workspace"),
  own("parcels", "/workspace/orders", "Orders to pack"),
  own("pieces", "/workspace/pieces", "Pieces"),
  own("new-piece", "/workspace/pieces/new", "Add a piece"),
  own("piece", "/workspace/pieces/:handle", "Edit piece"),
  own("earnings", "/workspace/earnings", "Earnings"),
  own("shop-details", "/workspace/shop", "Shop details"),
];

export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split("/");
  const have = path.split("/");
  if (want.length !== have.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    const value = have[i] ?? "";
    if (part.startsWith(":")) {
      if (value === "") return null;
      try {
        params[part.slice(1)] = decodeURIComponent(value);
      } catch {
        return null;
      }
    } else if (part !== value) return null;
  }
  return params;
}

export function matchRoute(path: string): { route: Route; params: Record<string, string> } | null {
  for (const r of ROUTES) {
    const params = matchPath(r.path, path);
    if (params) return { route: r, params };
  }
  return null;
}
