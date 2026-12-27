import type { Identity } from "../../src/identity.ts";
import type { Mcp } from "../../src/mcp.ts";
import type { Visitor } from "../../src/visitor.ts";
import type { Inbox } from "./pluggie/inbox.ts";
import type { WaitUntil } from "./public-data.ts";

/** What every API handler starts from. */

export interface Services {
  mcp: Mcp;
  identity: Identity;
  inbox(userId: string): Inbox;
  sendContact(answers: { name: string; email: string; message: string }): Promise<void>;
  sessionSecret: string;
  secureCookies: boolean;
  waitUntil: WaitUntil;
}

export interface Ask extends Services {
  request: Request;
  visitor: Visitor | null;
  refreshToken: string | undefined;
  params: Record<string, string>;
}
export type Endpoint = readonly [
  method: string,
  path: string,
  handler: (ask: Ask) => Promise<Response>,
];

export function param(ask: Ask, name: string): string {
  const value = ask.params[name];
  if (value === undefined) throw new Error(`route has no :${name}`);
  return value;
}
