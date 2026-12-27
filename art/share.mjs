/** The share pictures: a woven band in the brand's dyes beside its name, and one card for each product. */
import sharp from "sharp";
import { lin, PALETTE as P } from "./lib/colour.mjs";
import { lettering } from "./lib/print.mjs";

const W = 1200, H = 630;

/** Twill diamonds: warp threads stand upright, weft threads carry the dye. */
function cloth(x0, x1) {
  const t = 14;
  const warp = [P.linen, P.linen, P.paleIndigo];
  const bands = [P.weld, P.weld, P.weld, P.madder, P.madder, P.madder, P.madder, P.weld, P.linen, P.linen];
  let out = `<rect x="${x0}" width="${x1 - x0}" height="${H}" fill="${P.ink}"/>`;
  const cols = Math.ceil((x1 - x0) / t);
  for (let j = 0; j < H / t; j++)
    for (let i = 0; i < cols; i++) {
      const zig = Math.abs((i % 20) - 10), zag = Math.abs((j % 20) - 10);
      const over = (zig + zag) % 4 < 2;
      const x = x0 + i * t, y = j * t;
      out += over
        ? `<rect x="${x + 0.5}" y="${y + 2}" width="${t - 1}" height="${t - 4}" rx="4" fill="${bands[(j >> 1) % 10]}"/><rect x="${x + 2}" y="${y + 3}" width="${t - 4}" height="2" rx="1" fill="#fff" opacity="0.28"/>`
        : `<rect x="${x + 2}" y="${y + 0.5}" width="${t - 4}" height="${t - 1}" rx="4" fill="${warp[i % 3]}"/><rect x="${x + 3}" y="${y + 2}" width="2" height="${t - 4}" rx="1" fill="#fff" opacity="0.4"/>`;
    }
  return out;
}

/** A product's own still life, framed again for a wide card and drawn at twice its size to keep fine weaves. */
export const wide = (scene) => ({ ...scene, w: W * 2, h: H * 2, frame: { fill: 0.82, fillWidth: 0.6, centre: [0.5, 0.51] } });

/** The shop's name for the corner of a card, in ink or linen, whichever reads better on the paper. */
export function signature(backdrop) {
  const [r, g, b] = lin(backdrop);
  const ink = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.25 ? P.ink : P.linen;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g fill="${ink}">${lettering("Loomhaven", W - 160, 82, 38)}</g></svg>`);
}

export async function share(file) {
  const split = 794;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${P.indigo}"/>
${cloth(split, W)}
<g fill="${P.linen}">${lettering("Loomhaven", 72, 322, 112, { anchor: "start" })}</g>
<rect x="76" y="366" width="92" height="8" rx="4" fill="${P.weld}"/>
<g fill="${P.paleIndigo}">${lettering("Handmade goods,", 74, 440, 42, { anchor: "start" })}${lettering("straight from the maker", 74, 494, 42, { anchor: "start" })}</g></svg>`;
  return sharp(Buffer.from(svg)).png({ palette: true, colours: 128, compressionLevel: 9 }).toFile(file);
}
