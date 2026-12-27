import type { Product } from "../../src/browse.ts";
import type { Vendor } from "../../src/catalogue.ts";
import type { Rating } from "../../src/reviews.ts";
import type { Line } from "../../src/shopper.ts";
import type { Permission, StaffRole } from "../../src/staff.ts";
import type { Visitor } from "../../src/visitor.ts";

export interface Me {
  visitor: { kind: Exclude<Visitor["kind"], "guest">; name: string; email: string } | null;
  cart: Line[];
  wishes: string[];
  shop: Pick<Vendor, "slug" | "name" | "status"> | null;
  staff: {
    name: string;
    role: StaffRole;
    roleName: string;
    may: Permission[];
    /** What this person may refund of one order without a manager, in cents. */
    refundLimit: number | null;
  } | null;
}
export type Piece = Product & { rating: Rating | null };
export interface Shop {
  products: Piece[];
  vendors: Vendor[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** Calls this site's own API; the Worker shares these types. */
export async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError("You seem to be offline. Check your connection, then try again.", "offline");
  }
  const data = await res.json().catch(() => null);
  if (res.ok && data !== null) return data;
  throw new ApiError(
    data?.error ?? "The shop did not answer. Try again.",
    data?.code ?? "unavailable",
    data?.fields,
  );
}
export const get = <T>(path: string): Promise<T> => send<T>("GET", path);

/** The visitor and the catalogue, loaded once and shared by every screen. */
class Shared {
  me: Me = { visitor: null, cart: [], wishes: [], shop: null, staff: null };
  private mine: Promise<Me> | undefined;
  private shop: { at: number; load: Promise<Shop> } | undefined;
  private readonly listeners: (() => void)[] = [];

  onChange(listener: () => void): void {
    this.listeners.push(listener);
  }
  set(change: Partial<Me>): void {
    this.me = { ...this.me, ...change };
    this.mine = Promise.resolve(this.me);
    for (const l of this.listeners) l();
  }
  loadMe(): Promise<Me> {
    this.mine ??= get<Me>("/me").then(
      (me) => {
        this.set(me);
        return me;
      },
      (err: unknown) => {
        this.mine = undefined;
        throw err;
      },
    );
    return this.mine;
  }
  catalogue(): Promise<Shop> {
    if (!this.shop || Date.now() - this.shop.at > 60_000) {
      const load = get<Shop>("/catalogue");
      this.shop = { at: Date.now(), load };
      load.catch(() => this.forgetCatalogue());
    }
    return this.shop.load;
  }
  forgetCatalogue(): void {
    this.shop = undefined;
  }
}
export const shared = new Shared();
export const cartCount = (): number => shared.me.cart.reduce((n, l) => n + l.qty, 0);
