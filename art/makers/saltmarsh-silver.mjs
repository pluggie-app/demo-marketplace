/** Saltmarsh Silver: hammered rings, the pebble pendant and textured studs. */
import { lin, PALETTE as P, scale } from "../lib/colour.mjs";
import { cells, curve, fbm, noise, step, TAU } from "../lib/math.mjs";
import { oak, plain, silver } from "../lib/materials.mjs";
import { place, surface } from "../lib/scene.mjs";
import { chain, lathe, slab, tube } from "../lib/shapes.mjs";

const HAMMERED = silver({ hammer: 0.3, depth: 0.05, rough: 0.1 });

/** A wide band around the y axis: hammered outside, polished and slightly domed inside. */
export function ring(r) {
  const h = 0.42;
  const section = curve([[r, 0], [r + 0.02, h * 0.8], [r + 0.1, h], [r + 0.18, h * 0.85], [r + 0.21, 0], [r + 0.18, -h * 0.85], [r + 0.1, -h], [r + 0.02, -h * 0.8]], true);
  const inside = silver({ rough: 0.06 });
  return surface(
    (u, v) => {
      const [k, y] = section(v);
      const t = u * TAU;
      const lip = 1 + 0.06 * (noise(Math.cos(t) * 2 + 4, Math.sin(t) * 2 + 4) - 0.5);
      return [k * Math.cos(t), y * lip, k * Math.sin(t)];
    },
    {
      ...HAMMERED,
      at: (p) => (Math.hypot(p[0], p[2]) < r + 0.05 ? inside : HAMMERED),
      bump: (p) => HAMMERED.bump(p) * step(r + 0.04, r + 0.12, Math.hypot(p[0], p[2])),
    },
    { coarse: [90, 28], min: [120, 40], facet: 2.4 },
  );
}

/** A sea-worn stone, `w` by `h` by `d`, resting on the ground. */
const stone = (w, h, d, colour, seed = 1) => {
  const c = lin(colour);
  return surface(
    (u, v) => {
      const a = v * Math.PI, t = u * TAU;
      const n = [Math.sin(a) * Math.cos(t), Math.cos(a), Math.sin(a) * Math.sin(t)];
      const k = 0.9 + 0.2 * noise(n[0] * 1.1 + seed * 5, n[1] * 1.1 + 4, n[2] * 1.1 + 4);
      const y = Math.sign(n[1]) * Math.abs(n[1]) ** 0.85;
      return [n[0] * k * w, h * 0.94 + y * k * h, n[2] * k * d];
    },
    {
      rough: 0.7,
      spec: 0.03,
      colour: (p) => {
        const vein = step(0.035, 0.01, Math.abs(fbm(p[0] * 0.7 + seed, p[1] * 0.9, p[2] * 0.7) - 0.5));
        return scale(c, 0.78 + 0.34 * fbm(p[0] * 5, p[1] * 5, p[2] * 5) + 0.45 * vein);
      },
      bump: (p) => 0.012 * fbm(p[0] * 8, p[1] * 8, p[2] * 8),
    },
    { coarse: [40, 30] },
  );
};

const standing = (r, ry, at) => place(ring(r), { rx: 90, ry, at: [at[0], at[1] + r + 0.205, at[2]] });
const tight = { fill: 0.6, fillWidth: 0.72, centre: [0.49, 0.51] };

const SHAPE = silver({ rough: 0.07 });
function pebble() {
  return [
    surface(
      (u, v) => {
        const a = v * Math.PI, t = u * TAU;
        const s = Math.sin(a);
        const x = s * Math.cos(t), z = s * Math.sin(t);
        const k = 1 + 0.1 * Math.sin(t + 0.6) + 0.05 * Math.sin(2 * t + 2);
        return [x * 1.75 * k, 0.86 + 0.84 * Math.cos(a), z * 2.15 * k];
      },
      { ...SHAPE, bump: (p) => 0.05 * fbm(p[0] * 0.9, p[1] * 0.9, p[2] * 0.9, 2) },
      { coarse: [40, 28], facet: 2.2 },
    ),
    tube(Array.from({ length: 14 }, (_, i) => [0.34 * Math.cos((i / 14) * TAU), 0.95 + 0.4 * Math.sin((i / 14) * TAU), -2.35]), 0.1, SHAPE, { closed: true, side: [0, 0, 1], coarse: [8, 24] }),
  ];
}
const NECK = {
  "45cm": [[0, -2.7], [-1.6, -5.4], [-4.2, -9.6], [-5.2, -14], [-3.4, -17.6], [0, -18.8], [3.4, -17.6], [5.2, -14], [4.2, -9.6], [1.6, -5.4], [0, -2.7]],
  "60cm": [
    [0, -2.7], [-2.2, -5], [-6.2, -7.4], [-8.6, -11.4], [-7.8, -16.4], [-3.6, -19.6], [1.4, -19.4], [4.6, -16.4], [4.2, -12.4], [0.8, -10.8],
    [-2.4, -12.8], [-1.6, -16], [2.6, -16.6], [7, -14.6], [8.2, -10.4], [5.6, -6.8], [2, -4.8], [0, -2.7],
  ],
};
const pendant = (length) => [
  pebble(),
  chain(NECK[length].map(([x, z]) => [x, 0, z]), silver({ rough: 0.12 }), { link: 0.62, wire: 0.085 }),
];

const FINISH = { bright: { dark: 0 }, oxidised: { dark: 0.72, colour: "#B9B9BE" } };
/** A stud facing up: a thick little disc with rippled sand marks, and its post below. */
function stud(finish) {
  const metal = silver({ rough: finish.dark ? 0.24 : 0.12, ...finish });
  const ripple = (p) => {
    const d = p[0] * 0.8 + p[2] * 0.6 + 0.24 * Math.sin(p[2] * 3.2) + 0.35 * fbm(p[0] * 1.6, p[2] * 1.6);
    return Math.sin(d * 11);
  };
  const face = (p) => step(0.2, 0.26, p[1]);
  const disc = lathe(
    [[0, 0], [0.95, 0], [1.0, 0.03], [1.04, 0.14], [1.0, 0.26], [0.93, 0.3], [0.5, 0.34], [0, 0.35]],
    {
      ...metal,
      colour: (p) => {
        const low = finish.dark ? 1 : 0.35;
        return scale(metal.colour(p), 1 - face(p) * low * 0.55 * step(0.3, -0.7, ripple(p)) + (finish.dark ? face(p) * 1.5 * step(0.5, 1, ripple(p)) : 0));
      },
      bump: (p) => face(p) * 0.035 * ripple(p) + 0.03 * step(0.5, 0.1, cells(p[0] * 5, p[1] * 5, p[2] * 5)[0]) * (1 - face(p)),
    },
    { coarse: [44, 28], wobble: 0.025, facet: 2.2 },
  );
  const post = lathe([[0, -1.15], [0.045, -1.13], [0.055, -1.05], [0.04, -0.92], [0.055, -0.85], [0.055, 0.02]], silver({ rough: 0.1 }), { coarse: [10, 16] });
  return [disc, post];
}
const plaster = (colour) => plain(colour, 0.95, { bump: (p) => 0.02 * fbm(p[0] * 3, p[1] * 3, p[2] * 3) });

const studScene = (value, backdrop, block) => ({
  backdrop, camera: { pitch: 30 }, frame: { fill: 0.56, fillWidth: 0.76, centre: [0.49, 0.51] },
  meshes: [
    place(slab(3.5, 1.5, 2.5, 0.09, plaster(block)), { ry: -16, at: [-0.7, 0, -1.5] }),
    place(place(stud(FINISH[value]), { rx: 62 }), { ry: -16, at: [-0.95, 2.44, -1.2] }),
    place(place(stud(FINISH[value]), { rx: 58 }), { ry: 14, at: [1.15, 0.92, 0.75] }),
  ],
});

export const products = {
  "tideline-ring": {
    6: () => ({ backdrop: P.paleWeld, camera: { pitch: 24 }, frame: { ...tight, fill: 0.56, fillWidth: 0.6 }, meshes: standing(0.84, 38, [0, 0, 0]) }),
    7: () => ({
      backdrop: P.indigo, camera: { pitch: 34 }, frame: tight,
      meshes: [place(ring(0.88), { rz: 36, rx: 10, at: [0.15, 0.86, 0.5] }), place(stone(1.25, 0.6, 0.95, "#C9C2B4", 2), { at: [1.35, 0, -0.35] })],
    }),
    8: () => ({
      backdrop: P.madder, camera: { pitch: 24 }, frame: { ...tight, fill: 0.68 },
      meshes: [place(slab(2.9, 1.15, 2, 0.07, plaster(P.linen)), { ry: -18 }), standing(0.92, 40, [0, 1.15, 0])],
    }),
    9: () => ({
      backdrop: P.sage, camera: { pitch: 30 }, frame: { ...tight, fillWidth: 0.84 },
      meshes: [stone(2, 0.5, 1.6, "#5C6470", 3), place(ring(0.96), { rx: 6, rz: -4, at: [0, 1.3, 0.05] })],
    }),
    detail: () => ({ backdrop: P.paleWeld, camera: { pitch: 24, look: [-0.05, 1.05, 0.7], span: 1.35 }, facet: 2.6, meshes: standing(0.84, 38, [0, 0, 0]) }),
  },
  "pebble-pendant": {
    "45cm": () => ({ backdrop: P.indigo, camera: { pitch: 72 }, frame: { fill: 0.76, centre: [0.49, 0.5] }, meshes: pendant("45cm") }),
    "60cm": () => ({ backdrop: P.paleMadder, camera: { pitch: 72 }, frame: { fill: 0.76, fillWidth: 0.8, centre: [0.49, 0.5] }, meshes: pendant("60cm") }),
    detail: () => ({ backdrop: P.indigo, camera: { pitch: 72, look: [0, 0.7, -1], span: 5.6 }, facet: 2.4, meshes: pendant("45cm") }),
  },
  "sandbar-studs": {
    bright: () => studScene("bright", P.madder, P.linen),
    oxidised: () => studScene("oxidised", P.weld, P.linen),
    detail: () => {
      const { frame: _, ...scene } = studScene("bright", P.madder, P.linen);
      return { ...scene, camera: { pitch: 30, look: [1.15, 0.95, 1], span: 1.9 }, facet: 2.4 };
    },
  },
};

/** The bench: a ring mandrel, a planishing hammer, rings and a coil of wire. */
export function workshop() {
  const bench = place(slab(60, 4, 30, 0.5, oak("#A97B48", { axis: 0, dark: "#6B4424" }), { coarse: [60, 50] }), { at: [0, -4, 0] });
  const steel = { metal: true, rough: 0.16, colour: () => lin("#C3C6CC") };
  const handle = oak("#C99A62", { axis: 1 });
  const mandrel = place(
    [
      lathe([[0, 0], [0.7, 0], [0.8, 0.15], [1.75, 21], [1.7, 21.4], [0, 21.4]], steel, { coarse: [32, 40] }),
      lathe([[0, 21.2], [1.3, 21.2], [1.4, 21.6], [1.9, 24], [1.7, 29], [1.9, 31], [1.2, 32], [0, 32]], handle, { coarse: [32, 30] }),
      place(ring(1.2), { s: 1.12, at: [0, 11.6, 0] }), place(ring(1.2), { s: 1.02, at: [0, 8.9, 0] }),
    ],
    { rz: 90, ry: 14, at: [19, 1.95, -5] },
  );
  const hammer = place(
    [
      lathe([[0, 0], [1, 0], [1.25, 0.8], [1.05, 3], [0.8, 10], [0.7, 19], [0, 19]], handle, { coarse: [24, 40] }),
      place(lathe([[0, -4.6], [1.5, -4.5], [1.85, -4.1], [1.85, -3.2], [1.2, -2.4], [1.15, -1.4], [1.45, -1], [1.45, 1], [1.15, 1.4], [1.05, 2.6], [1.5, 3.4], [1.45, 4.4], [0.8, 4.9], [0, 5]], steel, { coarse: [32, 40] }), { rx: 90, at: [0, 18, 0] }),
    ],
    { rz: -90, ry: 24, at: [-21, 1.55, 9.6] },
  );
  const anvil = [
    place(lathe([[0, 0], [6.6, 0], [6.8, 0.3], [6.6, 4.6], [6.2, 5], [0, 5]], oak("#8A5E36", { axis: 1 }), { coarse: [48, 24] }), {}),
    place(slab(7, 2.6, 7, 0.3, steel), { ry: 20, at: [0, 5, 0] }),
    place(standing(1.15, 34, [0, 0, 0]), { s: 1.6, at: [0, 7.6, 0] }),
  ];
  const wire = place(
    tube(Array.from({ length: 90 }, (_, i) => {
      const t = (i / 90) * TAU * 5;
      const r = 4 + 0.35 * Math.sin(i * 0.7);
      return [r * Math.cos(t), 0.3 + i * 0.013, r * Math.sin(t)];
    }), 0.17, silver({ rough: 0.14 }), { coarse: [6, 260] }),
    { at: [22, 0, 8] },
  );
  return {
    w: 1600, h: 1000, backdrop: P.madder, camera: { pitch: 27 }, frame: { fill: 0.8, fillWidth: 0.88 },
    meshes: [
      bench, mandrel, hammer, place(anvil, { at: [-19, 0, -4] }), wire,
      place(ring(1.2), { s: 1.6, at: [7, 0.72, 7.5] }), place(standing(1.2, 60, [0, 0, 0]), { s: 1.6, at: [12.6, 0, 5] }),
    ],
  };
}
