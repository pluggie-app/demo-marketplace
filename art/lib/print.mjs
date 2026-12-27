/** Lettering and printed artwork: SVG paths turned into a height and ink map that a surface can sample. */
import { readFileSync } from "node:fs";
import opentype from "opentype.js";
import sharp from "sharp";
import { clamp, mix } from "./math.mjs";
import { blend, lin } from "./colour.mjs";

const file = readFileSync(
  new URL("../node_modules/@fontsource/young-serif/files/young-serif-latin-400-normal.woff", import.meta.url),
);
const font = opentype.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));

/** One line of Young Serif as an SVG path, centred on x unless told otherwise. */
export function lettering(text, x, y, size, { anchor = "middle", spacing = 0 } = {}) {
  const options = { letterSpacing: spacing };
  const wide = font.getAdvanceWidth(text, size, options);
  const left = anchor === "middle" ? x - wide / 2 : x;
  return `<path d="${font.getPath(text, left, y, size, options).toPathData(2)}"/>`;
}

/** Rasterises black artwork of `w` by `h` centimetres and returns its darkness at a point. */
export async function plate(w, h, art, dpcm = 70) {
  const W = Math.round(w * dpcm), H = Math.round(h * dpcm);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/>${art}</svg>`;
  const data = await sharp(Buffer.from(svg)).greyscale().blur(0.8).raw().toBuffer();
  const px = (i, j) => 1 - data[clamp(j, 0, H - 1) * W + clamp(i, 0, W - 1)] / 255;
  return (x, y) => {
    if (x < 0 || y < 0 || x > w || y > h) return 0;
    const a = x * dpcm - 0.5, b = y * dpcm - 0.5;
    const i = Math.floor(a), j = Math.floor(b);
    return mix(mix(px(i, j), px(i + 1, j), a - i), mix(px(i, j + 1), px(i + 1, j + 1), a - i), b - j);
  };
}

/** Prints plates on a surface: each ink is pressed `depth` centimetres into the paper. */
export function press(inks, map, { depth = 0.03, face = () => true } = {}) {
  const list = inks.map(({ plate: at, ink, cover = 0.94 }) => ({ at, rgb: ink && lin(ink), cover }));
  return {
    colour(p, base, u, v) {
      if (!face(p)) return base;
      const [x, y] = map(p, u, v);
      return list.reduce((c, k) => (k.rgb ? blend(c, k.rgb, k.at(x, y) * k.cover) : c), base);
    },
    relief(p, u, v) {
      if (!face(p)) return 0;
      const [x, y] = map(p, u, v);
      return -depth * Math.min(1, list.reduce((s, k) => s + k.at(x, y), 0));
    },
  };
}
