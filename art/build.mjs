/**
 * Draws every picture the shop uses.
 * `node build.mjs` makes them all; `node build.mjs mug detail` makes the files whose path has every word.
 */
import { fork } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { availableParallelism, freemem } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { PRODUCTS, VENDORS } from "../src/model.ts";
import { hash } from "./lib/math.mjs";
import { render } from "./lib/scene.mjs";
import { share, signature, wide } from "./share.mjs";

const PUBLIC = fileURLToPath(new URL("../web/public/", import.meta.url));
const LIMIT = 150_000;
const CARD_LIMIT = 120_000;
/** A worker holds a few hundred thousand facets, so memory limits the pool before processors do. */
const WORKER_MEMORY = 0.8e9;

function jobs() {
  const list = PRODUCTS.flatMap(({ handle, vendor, axes }) => {
    if (axes.length !== 1) throw new Error(`${handle}: pictures expect exactly one option axis`);
    return [...axes[0].values.map((v) => v.toLowerCase()), "detail"].map((name) => ({
      file: `art/${handle}/${name}.webp`, maker: vendor, handle, name,
    }));
  });
  for (const { slug } of VENDORS) list.push({ file: `art/makers/${slug}.webp`, maker: slug });
  for (const { handle, vendor, axes } of PRODUCTS)
    list.push({ file: `share/${handle}.jpg`, maker: vendor, handle, name: axes[0].values[0].toLowerCase(), card: true });
  list.push({ file: "share/default.png" });
  return list;
}

/** A trace of film grain; as an SVG filter it would take longer than the picture itself. */
function grain(data, w) {
  for (let i = 0; i < data.length; i += 3) {
    const shift = (hash((i / 3) % w, Math.floor(i / 3 / w)) - 0.5) * 5;
    for (let c = i; c < i + 3; c++) data[c] = Math.max(0, Math.min(255, Math.round(data[c] + shift)));
  }
}

async function draw({ file, maker, handle, name, card }) {
  const out = path.join(PUBLIC, file);
  await mkdir(path.dirname(out), { recursive: true });
  if (!maker) return (await share(out)).size;
  const { products, workshop } = await import(`./makers/${maker}.mjs`);
  const scene = handle ? products[handle]?.[name] : workshop;
  if (!scene) throw new Error(`No drawing for ${file}`);
  const spec = card ? wide(await scene()) : await scene();
  const { w, h } = card ? { w: 1200, h: 630 } : { w: 1200, h: 1500, ...spec };
  // Rasterised at twice the size and reduced, which smooths every edge.
  const { data, info } = await sharp(Buffer.from(render(spec)), { density: card ? 72 : 144, unlimited: true })
    .resize(w, h).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  grain(data, w);
  if (card) {
    const buffer = await sharp(data, { raw: info }).composite([{ input: signature(spec.backdrop) }]).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
    if (buffer.length >= CARD_LIMIT) throw new Error(`${file} does not fit in ${CARD_LIMIT} bytes`);
    await writeFile(out, buffer);
    return buffer.length;
  }
  for (const quality of [82, 76, 70, 62, 54]) {
    const buffer = await sharp(data, { raw: info }).webp({ quality, smartSubsample: true }).toBuffer();
    if (buffer.length >= LIMIT) continue;
    await writeFile(out, buffer);
    return buffer.length;
  }
  throw new Error(`${file} does not fit in ${LIMIT} bytes`);
}

async function main(words) {
  const queue = jobs().filter((j) => words.every((w) => j.file.includes(w)));
  if (!queue.length) throw new Error(`No picture matches: ${words.join(" ")}`);
  const started = Date.now();
  let total = 0, made = 0;
  const failed = [];
  const worker = () =>
    new Promise((resolve) => {
      const child = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, ART_WORKER: "1" } });
      let current;
      const next = () => {
        current = queue.shift();
        if (current) child.send(current);
        else child.disconnect();
      };
      child.on("message", ({ size, error }) => {
        if (error) failed.push(`${current.file}: ${error}`);
        else {
          made++;
          total += size;
        }
        next();
      });
      child.on("exit", (code) => {
        if (code) failed.push(`${current?.file}: worker stopped with code ${code}`);
        resolve();
      });
      next();
    });
  const room = Math.max(1, Math.floor(freemem() / WORKER_MEMORY));
  const size = Math.min(queue.length, room, Math.max(1, availableParallelism() - 2));
  await Promise.all(Array.from({ length: size }, worker));
  console.log(`${made} pictures, ${(total / 1e6).toFixed(2)} MB, ${((Date.now() - started) / 1000).toFixed(0)} s, ${size} workers`);
  if (failed.length) throw new Error(`Not drawn:\n${failed.join("\n")}`);
}

if (process.env.ART_WORKER) {
  sharp.concurrency(1);
  process.on("message", (job) =>
    draw(job).then((size) => process.send({ size }), (error) => process.send({ error: error.stack })),
  );
} else await main(process.argv.slice(2));
