import { expect, test } from "vitest";
import { deskList, readDeskQuery, writeDeskQuery } from "../src/desk-list.ts";
import type { DeskRow } from "../src/desk.ts";

const row = (number: string, change: Partial<DeskRow> = {}): DeskRow => ({
  number,
  buyer: "Ada Moss",
  city: "Ghent",
  status: "paid",
  placedAt: 1,
  total: 1000,
  refunded: 0,
  waiting: 0,
  pieces: 1,
  makers: ["Kiln & Kin"],
  titles: ["Salt bowl"],
  tracking: [],
  late: false,
  ...change,
});
const rows = [
  row("LH-1", { late: true }),
  row("LH-2", { buyer: "Bo Reed", placedAt: 2, waiting: 500, makers: ["Oakstem"] }),
  row("LH-3", { status: "cancelled", refunded: 1000, placedAt: 3, total: 9000 }),
];
const query = (text: string) => readDeskQuery(new URLSearchParams(text));

test("finds every word anywhere in the order", () => {
  expect(deskList(rows, query("q=bowl reed")).rows.map((o) => o.number)).toEqual(["LH-2"]);
  expect(deskList(rows, query("q=lh-3 kiln")).rows).toHaveLength(1);
  expect(deskList(rows, query("q=nobody")).rows).toHaveLength(0);
});

test("counts each view under the same search and maker", () => {
  const { counts } = deskList(rows, query("maker=Kiln %26 Kin&view=late"));
  expect(counts).toMatchObject({ all: 2, late: 1, waiting: 0, cancelled: 1, refunded: 0 });
});

test("sorts, and keeps what it shows in the address", () => {
  expect(deskList(rows, query("")).rows[0]?.number).toBe("LH-3");
  expect(deskList(rows, query("sort=oldest")).rows[0]?.number).toBe("LH-1");
  expect(writeDeskQuery(query("q=bowl&view=late&sort=total"))).toBe("?q=bowl&view=late&sort=total");
  expect(writeDeskQuery(query("view=toString&sort=x"))).toBe("");
});
