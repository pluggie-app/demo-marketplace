/** The brand palette and conversion between sRGB hex and linear light. */

export const PALETTE = {
  linen: "#EDEFEA",
  indigo: "#2B3A8C",
  ink: "#1B2140",
  weld: "#F2C230",
  madder: "#C8402B",
  paleIndigo: "#C9D0EA",
  paleWeld: "#F6E3A1",
  paleMadder: "#EFC3B8",
  sage: "#A9B89A",
};

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

export const lin = (hex) =>
  [1, 3, 5].map((i) => toLinear(Number.parseInt(hex.slice(i, i + 2), 16) / 255));

/** Highlights roll off softly instead of clipping. */
const shoulder = (x) => (x < 0.6 ? x : 0.6 + 0.4 * (1 - Math.exp(-(x - 0.6) / 0.4)));

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
export const hex = (rgb) => {
  let out = "#";
  for (let i = 0; i < 3; i++)
    out += HEX[2 * Math.round(127 * Math.min(1, toSrgb(shoulder(Math.max(0, rgb[i])))))];
  return out;
};
export const blend = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
