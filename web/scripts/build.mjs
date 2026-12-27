import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/** Builds the browser's files into web/public, next to the pictures. */
const at = (path) => fileURLToPath(new URL(path, import.meta.url));

await build({
  entryPoints: { app: at("../app/main.ts"), theme: at("../app/theme.js") },
  outdir: at("../public"),
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  logLevel: "warning",
});
await build({
  entryPoints: [at("../app/app.css")],
  outdir: at("../public"),
  bundle: true,
  minify: true,
  external: ["/fonts/*"],
  logLevel: "warning",
});
await mkdir(at("../public/fonts"), { recursive: true });
const FONTS = {
  "young-serif": "@fontsource/young-serif/files/young-serif-latin-400-normal.woff2",
  "schibsted-grotesk":
    "@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2",
};
for (const [name, file] of Object.entries(FONTS))
  await copyFile(at(`../../node_modules/${file}`), at(`../public/fonts/${name}.woff2`));
