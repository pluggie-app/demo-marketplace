// Bundles functions/staff-action.ts and hands it to the shop, whose server holds the key that may deploy it.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const shop = process.env.SHOP_URL ?? "https://loomhaven.partners-0a6.workers.dev";
const key = readFileSync(".local/ops-key", "utf8").trim();

const { outputFiles } = await build({
  entryPoints: ["functions/staff-action.ts"],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  platform: "neutral",
  write: false,
});
const res = await fetch(`${shop}/ops/staff-action`, {
  method: "POST",
  headers: { "x-ops-key": key, "content-type": "text/javascript" },
  body: outputFiles[0].text,
});
const answer = await res.text();
if (!res.ok) throw new Error(`The shop answered ${res.status}: ${answer.slice(0, 400)}`);
console.log(answer);
