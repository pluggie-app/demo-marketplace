import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import * as z from "zod";
import { PANEL_ACTIONS } from "../src/panel-actions";

const PREFIX = "core.content.";
const Names = z.array(z.string());
const Where = z.object({ field: z.string(), value: z.union([z.boolean(), z.string(), Names]) });
const Action = z.object({
  name: z.string(),
  when: z.array(Where).default([]),
  run: z.object({ kind: z.literal("function"), function: z.literal("staff-action") }),
});
const Resource = z.object({
  columns: Names,
  filters: Names,
  sort: z.object({ field: z.string() }),
  off: Names,
  form: z.object({ sections: z.array(z.object({ fields: Names })) }).optional(),
  actions: z.array(Action).default([]),
});
const Card = z.object({
  collection: z.string(),
  field: z.string().optional(),
  dateField: z.string().optional(),
  groupBy: z.string().optional(),
  where: z.array(Where).default([]),
});
const Leaf = z.object({
  page: z.string().optional(),
  url: z.url().optional(),
  resource: Resource.optional(),
  board: z.object({ cards: z.array(Card) }).optional(),
});
const Config = z.strictObject({
  version: z.literal(1),
  panels: z.strictObject({
    panelRoles: z.record(z.string(), z.object({ keys: Names })),
    panels: z.strictObject({
      staff: z.object({
        access: z.object({ roles: Names }),
        landing: z.object({ page: z.string() }),
        sidebar: z.array(z.object({ children: z.array(Leaf) })),
      }),
    }),
  }),
});
const Field = z.object({
  name: z.string(),
  type: z.string(),
  options: Names.optional(),
  indexed: z.boolean().optional(),
});
const Content = z.object({
  content: z.object({ collections: z.record(z.string(), z.object({ fields: z.array(Field) })) }),
});

const text = readFileSync("panel.yaml", "utf8");
const today = Config.parse(parse(text));
const later = Config.parse(parse(text.replace(/^( *)#\+ /gm, "$1")));
const { collections } = Content.parse(parse(readFileSync("pluggie.yaml", "utf8"))).content;

type Panel = z.infer<typeof Config>;
const leaves = (config: Panel) => config.panels.panels.staff.sidebar.flatMap((g) => g.children);
const keys = (config: Panel, role: string) => config.panels.panelRoles[role]?.keys ?? [];
const roles = Object.keys(later.panels.panelRoles);

function fieldOf(collection: string, name: string) {
  const field = collections[collection]?.fields.find((f) => f.name === name);
  if (!field) throw new Error(`${collection} has no field ${name}`);
  return field;
}

function checkWhere(collection: string, where: z.infer<typeof Where>[]) {
  for (const { field, value } of where) {
    const { options } = fieldOf(collection, field);
    if (typeof value === "boolean") continue;
    for (const one of [value].flat()) expect(options, `${collection}.${field}`).toContain(one);
  }
}

describe("panel.yaml", () => {
  it("names only fields the shop has", () => {
    for (const { page, resource } of leaves(later)) {
      if (!page?.startsWith(PREFIX)) continue;
      if (!resource) throw new Error(`${page} has no resource`);
      const collection = page.slice(PREFIX.length);
      const sections = resource.form?.sections.flatMap((s) => s.fields) ?? [];
      for (const name of [
        ...resource.columns,
        ...resource.filters,
        resource.sort.field,
        ...sections,
      ])
        fieldOf(collection, name);
      for (const action of resource.actions) checkWhere(collection, action.when);
    }
  });

  it("counts reports by real dates, numbers and groups", () => {
    const cards = leaves(later).flatMap((leaf) => leaf.board?.cards ?? []);
    expect(cards.length).toBeGreaterThan(0);
    for (const { collection, field, dateField, groupBy, where } of cards) {
      if (field) expect(fieldOf(collection, field).type).toBe("number");
      if (dateField) expect(fieldOf(collection, dateField).type).toBe("date");
      if (groupBy) {
        const group = fieldOf(collection, groupBy);
        expect(group.type === "enum" || group.indexed, groupBy).toBe(true);
      }
      checkWhere(collection, where);
    }
  });

  it("lets every role only look today, and nobody edit a record later", () => {
    for (const role of roles) {
      for (const key of keys(today, role)) expect(key).toMatch(/\.view$/);
      for (const key of keys(later, role)) expect(key).not.toMatch(/\.(create|edit|delete)$/);
    }
    for (const { resource } of leaves(today)) {
      if (!resource) continue;
      expect(resource.off).toEqual(["create", "edit", "delete"]);
      expect(resource.actions).toEqual([]);
    }
  });

  it("has one button for each rule in the shop, and a role that may press it", () => {
    const buttons = leaves(later).flatMap(({ page, resource }) =>
      (resource?.actions ?? []).map((a) => `${page?.slice(PREFIX.length)}.${a.name}`),
    );
    expect(buttons.toSorted()).toEqual([...PANEL_ACTIONS.keys()].toSorted());
    const granted = new Set(roles.flatMap((role) => keys(later, role)));
    for (const button of buttons) expect(granted, button).toContain(PREFIX + button);
  });

  it("keeps the manager's and finance's buttons from support, and each to its own role", () => {
    const holders = (button: string) =>
      roles.filter((role) => keys(later, role).includes(PREFIX + button));
    expect(holders("orders.refund")).toEqual(["support"]);
    for (const button of [
      "orders.refundAny",
      "refunds.approve",
      "refunds.decline",
      "vendors.stock",
    ])
      expect(holders(button), button).toEqual(["manager"]);
    expect(holders("vendors.payout")).toEqual(["finance"]);
    expect(keys(later, "support").join(" ")).not.toMatch(/audit|staff_log|boards/);
  });

  it("gives every page a reader, and opens on one every role may see", () => {
    for (const config of [today, later]) {
      const read = new Set(roles.flatMap((role) => keys(config, role)));
      for (const { page } of leaves(config)) if (page) expect(read).toContain(`${page}.view`);
      const { access, landing } = config.panels.panels.staff;
      expect(access.roles.toSorted()).toEqual(roles.toSorted());
      for (const role of access.roles) expect(keys(config, role)).toContain(`${landing.page}.view`);
    }
  });
});
