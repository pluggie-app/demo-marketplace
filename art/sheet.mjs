/** Contact sheet for review: node sheet.mjs out.jpg columns width file... */
import sharp from "sharp";
const [out, cols, width, ...files] = process.argv.slice(2);
const w = +width, n = +cols;
const cells = await Promise.all(files.map((f) => sharp(f).resize({ width: w }).toBuffer({ resolveWithObject: true })));
const h = Math.max(...cells.map((c) => c.info.height));
await sharp({ create: { width: n * w, height: Math.ceil(files.length / n) * h, channels: 3, background: "#ffffff" } })
  .composite(cells.map((c, i) => ({ input: c.data, left: (i % n) * w, top: Math.floor(i / n) * h }))).jpeg({ quality: 88 }).toFile(out);
