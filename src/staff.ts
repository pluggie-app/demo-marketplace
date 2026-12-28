import { z } from "zod";
import { ShopError } from "./errors.ts";
import type { Mcp } from "./mcp.ts";
import { findOne, type Filter } from "./store.ts";
import { isDemo, type Visitor } from "./visitor.ts";

/** Who works here and what each role may do. Every staff operation asks `allow` first. */

export const STAFF_ROLES = ["support", "manager", "finance"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_NAMES: Record<StaffRole, string> = {
  support: "Support agent",
  manager: "Marketplace manager",
  finance: "Finance",
};

const EVERYONE = STAFF_ROLES;
const PERMISSIONS = {
  "orders.read": EVERYONE,
  "orders.note": EVERYONE,
  "orders.cancel": ["support", "manager"],
  "orders.refund": EVERYONE,
  "refunds.decide": ["manager"],
  "disputes.read": ["support", "manager"],
  "disputes.work": ["support", "manager"],
  "makers.read": ["support", "manager"],
  "makers.decide": ["manager"],
  "reports.decide": ["support", "manager"],
  "finance.read": ["manager", "finance"],
  "payouts.make": ["finance"],
  "stock.change": ["manager"],
  "audit.read": ["manager", "finance"],
} as const satisfies Record<string, readonly StaffRole[]>;
export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/** Support may give back this much in one refund; more waits for a manager. */
export const SUPPORT_REFUND_LIMIT = 10_000;

export interface Staff {
  /** The visit whose sample data a demo role works on; null for real staff, who see only real data. */
  visit: string | null;
  role: StaffRole;
  name: string;
}

export const can = (role: StaffRole, permission: Permission): boolean =>
  (PERMISSIONS[permission] as readonly StaffRole[]).includes(role);

export function allow(staff: Staff, permission: Permission): void {
  if (!can(staff.role, permission))
    throw new ShopError(
      "forbidden",
      `Your role, ${ROLE_NAMES[staff.role].toLowerCase()}, may not do this.`,
    );
}

const DEMO_ROLES: Partial<Record<Visitor["kind"], StaffRole>> = {
  "demo-support": "support",
  "demo-manager": "manager",
  "demo-finance": "finance",
};
export const demoRole = (kind: Visitor["kind"]): StaffRole | null => DEMO_ROLES[kind] ?? null;

const staffSchema = z.object({ user: z.string(), name: z.string(), role: z.enum(STAFF_ROLES) });

/** A real member of staff has a row in `staff`, written in Pluggie; no page or sign-up writes one. */
export async function staffOf(mcp: Mcp, visitor: Visitor | null): Promise<Staff | null> {
  if (!visitor) return null;
  const role = demoRole(visitor.kind);
  if (role) return { visit: visitor.id, role, name: `Sample ${ROLE_NAMES[role].toLowerCase()}` };
  if (visitor.kind !== "user") return null;
  const row = await findOne(mcp, "staff", staffSchema, "user", visitor.id);
  return row && { visit: null, role: row.role, name: row.name };
}

export async function requireStaff(mcp: Mcp, visitor: Visitor | null): Promise<Staff> {
  const staff = await staffOf(mcp, visitor);
  if (!staff)
    throw visitor?.kind === "user"
      ? new ShopError("forbidden", "This account does not work at Loomhaven.")
      : new ShopError("sign_in", "Sign in with a staff account.");
  return staff;
}

/** The sample buyers of a visit are `<visit>.b1`, `<visit>.b2`, …; the visitor is the visit itself. */
export const inVisit = (visit: string, customer: string): boolean =>
  customer === visit || customer.startsWith(`${visit}.`);

export const inScope = (staff: Staff, customer: string): boolean =>
  staff.visit === null ? !isDemo(customer) : inVisit(staff.visit, customer);

export const scopeFilter = (staff: Staff): Filter =>
  staff.visit === null
    ? { not: { field: "customer", op: "startsWith", value: "demo_" } }
    : { field: "customer", op: "startsWith", value: staff.visit };
