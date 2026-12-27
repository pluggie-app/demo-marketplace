/** Ember Lane: poured candles, a turned oak lamp and dipped tapers. */
import { lin, PALETTE as P } from "../lib/colour.mjs";
import { flame } from "../lib/flame.mjs";
import { fbm, mix, noise, step, TAU } from "../lib/math.mjs";
import { brass, linen, oak, paper, plain, wax } from "../lib/materials.mjs";
import { lettering, plate, press } from "../lib/print.mjs";
import { place, surface } from "../lib/scene.mjs";
import { ball, lathe, slab, tube } from "../lib/shapes.mjs";

const LABEL = await plate(
  5, 3.4,
  `<rect x="0.2" y="0.2" width="4.6" height="3" fill="none" stroke="#000" stroke-width="0.05"/>${lettering("Amber", 2.5, 1.75, 1.15)}${lettering("cedar & fig", 2.5, 2.55, 0.5)}`,
  120,
);

/** An amber glass jar of soy wax; `wicks` are lit unless `lit` is false. */
export function jar(r, h, { wicks = [[0, 0]], lit = true, at = [0, 0, 0], label = 1 } = {}) {
  const level = h * 0.74;
  const glass = lin("#A8500F");
  const shell = lathe(
    [[0, 0.02], [r - 0.6, 0.02], [r - 0.15, 0.12], [r, 0.6], [r, h * 0.5], [r, h - 0.15], [r - 0.1, h], [r - 0.24, h - 0.1], [r - 0.28, h * 0.8], [r - 0.28, level]],
    { rough: 0.05, spec: 0.1, colour: () => glass, alpha: (p, u, v, cos) => (0.46 + 0.4 * (1 - cos) ** 2) * (Math.hypot(p[0], p[2]) < r - 0.2 && p[1] > 1 ? step(level + 0.1, level + 0.9, p[1]) : 1) },
    { coarse: [48, 48], facet: 2.6, front: 0.6 },
  );
  const heart = (p) => {
    if (!lit) return [0, 0, 0];
    let g = 0;
    for (const [x, z] of wicks) g += Math.exp(-Math.hypot(p[0] - x, (p[1] - level) * 0.8, p[2] - z) / (r * 0.42));
    return [0.55 * g, 0.26 * g, 0.06 * g];
  };
  const fill = lathe(
    [[0, 0.5], [r - 0.7, 0.5], [r - 0.7, 0.5], [r - 0.42, 0.8], [r - 0.32, 1.4], [r - 0.3, level - 0.2], [r - 0.3, level], [r - 0.45, level + 0.02], [r * 0.6, level - 0.08], [0, level - 0.14]],
    { ...wax("#F4E6C8", { rough: 0.3, relief: 0.006 }), glow: heart },
    { coarse: [48, 40] },
  );
  const tall = 3.4 * label, wide = 5 * label;
  const tag = surface(
    (u, v) => {
      const a = ((u - 0.5) * wide) / r;
      return [(r + 0.03) * Math.sin(a), h * 0.4 + tall * (0.5 - v), (r + 0.03) * Math.cos(a)];
    },
    paper("#F1EBDC", { print: press([{ plate: LABEL, ink: P.ink }], (p, u, v) => [u * 5, v * 3.4], { depth: 0.012 }) }),
    { coarse: [20, 10], facet: 1.4, noShadow: true, front: 1.5 },
  );
  const cords = wicks.map(([x, z]) => tube([[x, level - 0.3, z], [x, level + 0.5, z], [x + 0.08, level + 0.75, z]], 0.07, plain("#3A2A1C", 0.9), { coarse: [6, 6] }));
  const flames = lit ? wicks.map(([x, z]) => flame([at[0] + x, level + 0.6 + at[1], at[2] + z], 0.95, 0.9)) : [];
  return { meshes: place([shell, fill, tag, cords], { at }), flames };
}

/** Puts lit candles in a scene. */
const glowing = (scene, ...lamps) => {
  const flames = lamps.flatMap((l) => l.flames);
  return {
    ...scene,
    meshes: [...lamps.map((l) => l.meshes), scene.meshes ?? []],
    points: flames.map((f) => f.light),
    over: (project) => flames.map((f) => f.over(project)).join(""),
  };
};

const match = (x, z, ry) =>
  place([place(slab(7, 0.36, 0.36, 0.05, oak("#E2C48E", { axis: 0 })), {}), place(ball(0.36, plain(P.madder, 0.8)), { at: [3.6, 0.3, 0] })], { ry, at: [x, 0.02, z] });

const OAK = { natural: ["#D2A468", "#96653A"], smoked: ["#6A4A34", "#2C1C14"] };
const STEM = [
  [0, 0], [8.6, 0], [9, 0.25], [9.1, 1.2], [8.7, 1.9], [7.6, 2.3], [7.4, 2.5], [6, 3], [3.4, 4.1], [2.3, 6], [2.1, 7.6], [2.7, 8.4],
  [3.1, 9.2], [2.7, 10], [2.1, 10.8], [2.4, 13], [3.5, 17], [3.7, 20], [3, 24], [1.9, 27.4], [1.7, 28.6], [2.2, 29.2], [2.2, 29.9], [1.5, 30.4], [0, 30.4],
];

export function lamp([colour, dark]) {
  const cloth = linen("#EFE3CB", { pitch: 0.32, relief: 0.03, map: (p) => [(Math.atan2(p[2], p[0]) + 4) * 11.5, p[1]] });
  const R = (y) => mix(13.6, 9.2, (y - 31) / 17);
  const shade = surface(
    (u, v) => {
      const y = 31 + 17 * v, t = u * TAU, r = R(y);
      return [r * Math.cos(t), y, r * Math.sin(t)];
    },
    {
      ...cloth,
      glow: (p) => {
        const lit = Math.exp(-(((p[1] - 38) / 7.5) ** 2));
        const k = (0.1 + 0.5 * lit) * (0.72 + 0.28 * Math.sin((p[1] / 0.32) * Math.PI) ** 2);
        const hem = p[1] < 31.8 || p[1] > 47.2 ? 0.45 : 1;
        return [0.95 * k * hem, 0.55 * k * hem, 0.2 * k * hem];
      },
    },
    { coarse: [60, 24], facet: 2.6 },
  );
  const socket = lathe([[0, 30.2], [1.3, 30.2], [1.3, 33], [1, 33.4], [0, 33.4]], brass(), { coarse: [20, 12] });
  const cord = tube([[-6, 0.7, -5], [-12, 0.35, -8], [-17, 0.35, -3], [-22, 0.35, -6], [-34, 0.35, -5], [-60, 0.35, -7], [-90, 0.35, -4]], 0.34, plain(P.madder, 0.8), { coarse: [8, 30], loose: true });
  return [lathe(STEM, oak(colour, { dark }), { coarse: [56, 90] }), shade, socket, cord];
}

const TAPER = { honey: "#E0A03A", ash: "#B9B4BF" };
/** A dipped taper in a small brass holder. */
export function taper(colour, h, x, z, lit = true) {
  const stick = lathe(
    [[0, 1], [1.12, 1], [1.12, 1], [1.12, 3], [1.06, h * 0.5], [0.86, h * 0.86], [0.7, h - 1.2], [0.5, h - 0.4], [0.2, h], [0, h]],
    {
      ...wax(colour, { rough: 0.32 }),
      bump: (p) => 0.05 * noise(p[1] * 0.9, x) + 0.05 * fbm(p[0], p[1] * 0.35, p[2]),
      glow: (p) => {
        const g = lit ? Math.exp((p[1] - h) / 2.4) : 0;
        return [0.7 * g, 0.34 * g, 0.08 * g];
      },
    },
    { coarse: [20, 60] },
  );
  const holder = lathe(
    [[0, 0], [3.6, 0], [3.9, 0.2], [3.9, 0.5], [3.5, 0.62], [2, 0.75], [1.5, 1.1], [1.45, 1.6], [1.75, 2.3], [1.8, 2.8], [1.6, 2.95], [1.3, 2.8], [1.15, 2.2]],
    brass({ patina: 0.15, rough: 0.14 }),
    { coarse: [40, 40] },
  );
  const wick = tube([[0, h - 0.2, 0], [0, h + 0.5, 0], [0.1, h + 0.9, 0]], 0.09, plain("#3A2A1C", 0.9), { coarse: [6, 6] });
  return { meshes: place([stick, holder, wick], { at: [x, 0, z] }), flames: lit ? [flame([x + 0.05, h + 0.6, z], 1.35, 0.9)] : [] };
}

const candleFrame = (fill, fillWidth) => ({ fill, fillWidth, centre: [0.5, 0.55] });
const lampScene = (value, backdrop) => ({
  backdrop, camera: { pitch: 13 }, frame: { fill: 0.78, centre: [0.51, 0.5] }, points: [{ at: [0, 30, 0], colour: [1, 0.62, 0.28], power: 60, soft: 30 }],
  meshes: lamp(OAK[value]),
});
const taperScene = (value, backdrop) =>
  glowing({ backdrop, camera: { pitch: 16 }, frame: { fill: 0.74, centre: [0.49, 0.54] } }, taper(TAPER[value], 25, -4.4, 0), taper(TAPER[value], 21, 4.6, 2.6));

export const products = {
  "amber-candle": {
    travel: () => glowing({ backdrop: P.ink, camera: { pitch: 27 }, frame: candleFrame(0.5, 0.66), meshes: [match(3.6, 3.9, 14), match(4.4, 5, -9)] }, jar(3.3, 5, { label: 0.82 })),
    classic: () => glowing({ backdrop: P.weld, camera: { pitch: 24 }, frame: candleFrame(0.62, 0.62) }, jar(4, 9.4)),
    grand: () =>
      glowing(
        { backdrop: P.paleMadder, camera: { pitch: 28 }, frame: candleFrame(0.6, 0.82) },
        jar(7.4, 10.4, { wicks: [[-2.9, 1.2], [2.9, 1.2], [0, -2.9]], label: 1.35 }),
        jar(3.3, 5, { label: 0.82, lit: false, at: [9.4, 0, 6.6] }),
      ),
    detail: () => glowing({ backdrop: P.weld, camera: { pitch: 36, look: [0, 7, 0.5], span: 7.6 }, facet: 2.6 }, jar(4, 9.4)),
  },
  "oakstem-lamp": {
    natural: () => lampScene("natural", P.paleMadder),
    smoked: () => lampScene("smoked", P.sage),
    detail: () => ({ ...lampScene("natural", P.paleMadder), frame: undefined, camera: { pitch: 16, look: [0, 9.4, 2], span: 14 }, facet: 2.6 }),
  },
  "dusk-taper": {
    honey: () => taperScene("honey", P.indigo),
    ash: () => taperScene("ash", P.madder),
    detail: () => ({ ...taperScene("honey", P.indigo), frame: undefined, camera: { pitch: 14, look: [0.4, 20.5, 1], span: 12.5 }, facet: 2.6 }),
  },
};

/** The pouring bench: an enamel jug, jars waiting to set, tapers and the lamp. */
export function workshop() {
  const top = place(slab(112, 4, 46, 0.6, oak("#B98850", { axis: 0 }), { coarse: [60, 50] }), { at: [0, -4, 0] });
  const enamel = plain(P.linen, 0.12, { spec: 0.08 });
  const rim = plain(P.indigo, 0.2, { spec: 0.08 });
  const jug = [
    surface((u, v) => {
      const t = u * TAU;
      const y = 15 * v;
      const r = mix(7, 5.4, v) + 2.6 * step(0.72, 1, v) * Math.max(0, Math.cos(t)) ** 8;
      return [r * Math.cos(t), y, r * Math.sin(t)];
    }, enamel, { coarse: [60, 24] }),
    tube(Array.from({ length: 40 }, (_, i) => {
      const t = (i / 40) * TAU;
      const r = 5.4 + 2.6 * Math.max(0, Math.cos(t)) ** 8;
      return [r * Math.cos(t), 15, r * Math.sin(t)];
    }), 0.28, rim, { closed: true, coarse: [8, 60] }),
    tube([[-5.4, 13, 0], [-8.6, 13.6, 0], [-10.4, 11, 0], [-9.6, 6.4, 0], [-6.4, 3.8, 0]], [0.5, 0.9], rim, { coarse: [12, 30] }),
    lathe([[0, 12.6], [5.6, 12.6]], wax("#F4E6C8"), { coarse: [30, 6] }),
  ];
  const lamps = [
    jar(4, 9.4, { at: [-8, 0, 9] }), jar(4, 9.4, { at: [3, 0, 12], lit: false }), jar(6.6, 9.4, { at: [17, 0, 7], wicks: [[-2.4, 1], [2.4, 1], [0, -2.4]] }),
    taper(TAPER.honey, 25, 33, 9), taper(TAPER.ash, 20, 43, 13),
  ];
  return glowing(
    {
      w: 1600, h: 1000, backdrop: P.indigo, camera: { pitch: 17 }, frame: { fill: 0.82, fillWidth: 0.86, centre: [0.5, 0.52] },
      meshes: place([top, place(jug, { s: 1.3, ry: -20, at: [-28, 0, 6] }), place(lamp(OAK.natural).slice(0, 3), { s: 1, at: [9, 0, -10] })], { at: [0, 0, 0] }),
    },
    ...lamps,
  );
}
