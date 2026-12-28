import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { createFakePluggie } from "../../test/fake-pluggie.ts";
import worker from "../src/worker.ts";

/** The real Worker on this computer, with Pluggie in memory: no token needed, and nothing is kept. */

const PORT = Number(process.env.PORT ?? 8788);
const PUBLIC = fileURLToPath(new URL("../public", import.meta.url));
const TYPES: Record<string, string> = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

const pluggie = createFakePluggie();
// GOOGLE=own or GOOGLE=shared shows the button; there is no Google here to go to.
pluggie.google.offer = z.enum(["off", "own", "shared"]).parse(process.env.GOOGLE ?? "off");
pluggie.google.origins.push(`http://localhost:${PORT}`);
globalThis.fetch = pluggie.fetchFn;
const env = {
  PLUGGIE_API_URL: "https://pluggie.invalid",
  PLUGGIE_PROJECT: "env",
  PLUGGIE_TOKEN: "none",
  SESSION_SECRET: randomUUID(),
  JOB_SECRET: randomUUID(),
};
const ctx = { waitUntil: (work: Promise<unknown>) => void work };

createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const type = TYPES[extname(url.pathname)];
    if (type) {
      const file = await readFile(join(PUBLIC, normalize(url.pathname))).catch(() => null);
      res.writeHead(file ? 200 : 404, { "content-type": type }).end(file ?? undefined);
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk as Uint8Array));
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers))
      if (value !== undefined) headers.set(name, String(value));
    const method = req.method ?? "GET";
    const answer = await worker.fetch(
      new Request(url, {
        method,
        headers,
        ...(method === "GET" || method === "HEAD" ? {} : { body: Buffer.concat(chunks) }),
      }),
      env,
      ctx,
    );
    const out: Record<string, string | string[]> = Object.fromEntries(answer.headers);
    const cookies = answer.headers.getSetCookie();
    if (cookies.length > 0) out["set-cookie"] = cookies;
    delete out["strict-transport-security"];
    res.writeHead(answer.status, out).end(Buffer.from(await answer.arrayBuffer()));
  })().catch((err: unknown) => {
    console.error(err);
    res.writeHead(500).end();
  });
}).listen(PORT, () => console.log(`Loomhaven runs at http://localhost:${PORT}`));
