/** Kiln & Kin: mug, bowl and vase, thrown on the wheel. */
import { blend, lin, PALETTE as P, scale } from "../lib/colour.mjs";
import { cells, curve, fbm, mix, noise, step, TAU } from "../lib/math.mjs";
import { glaze, oak, plain } from "../lib/materials.mjs";
import { place, surface } from "../lib/scene.mjs";
import { ball, lathe, slab, tube } from "../lib/shapes.mjs";

const MUG = { oat: "#EADFC8", slate: "#5B7087", moss: "#6F7446" };

export function mug(colour) {
  const mat = glaze(colour, { foot: 0.85, rim: 9.6 });
  const body = lathe(
    [
      [0, 0.25], [2.9, 0.25], [3.0, 0], [3.35, 0], [3.5, 0.1], [3.85, 0.7], [4.2, 1.8], [4.3, 3.6],
      [4.22, 5.6], [4.12, 7.6], [4.16, 9.1], [4.2, 9.5], [4.1, 9.66], [3.95, 9.62], [3.86, 9.3],
      [3.82, 7.6], [3.9, 5], [3.9, 2.6], [3.5, 1.3], [2.2, 0.85], [0, 0.8],
    ],
    mat,
    { coarse: [64, 90] },
  );
  // Both ends run inside the wall, so the handle grows out of the body.
  const handle = tube(
    [
      [3.95, 7.9, 0], [4.9, 8.2, 0], [5.9, 8.45, 0], [6.75, 8.1, 0], [7.05, 6.9, 0], [6.85, 5.3, 0],
      [6.1, 3.8, 0], [5.0, 2.9, 0], [3.95, 2.6, 0],
    ],
    (t) => {
      const root = 1 + 0.55 * step(0.16, 0, t) + 0.35 * step(0.88, 1, t);
      const thumb = 0.3 * step(0.18, 0.3, t) * step(0.46, 0.34, t);
      return [0.4 * root, (mix(0.86, 0.66, t) + thumb) * root];
    },
    { ...mat, bump: (p) => 0.03 * fbm(p[0], p[1], p[2]) },
    { coarse: [20, 60] },
  );
  return [body, handle];
}

const BOWL = [
  [0, 0.5], [3.4, 0.5], [3.6, 0], [4.3, 0], [4.5, 0.3], [5.2, 1.2], [7.2, 2.8], [8.9, 5.0], [9.7, 7.6],
  [9.9, 8.7], [9.75, 8.95], [9.5, 8.8], [9.2, 7.5], [8.3, 5.1], [6.6, 3.1], [4.2, 1.9], [2, 1.5], [0, 1.4],
];

/** Speckled cream outside; inside, the glaze pools from sea-green to deep indigo. */
export function bowl() {
  const outside = glaze("#EDE4D0", { foot: 1.1, rim: 8.9 });
  const inside = curve(BOWL.slice(0, 11)).total / curve(BOWL).total;
  const ramp = [[0, "#131E55"], [2.6, "#1D3C86"], [4.6, "#2E7F9A"], [6.6, "#7DBDB3"], [8.6, "#D5E0C8"], [9.8, "#C79A6B"]]
    .map(([r, c]) => [r, lin(c)]);
  const pool = (p) => {
    const a = Math.atan2(p[2], p[0]);
    const r = Math.hypot(p[0], p[2]);
    const edge = r + 1.5 * (fbm(Math.cos(a) * 2.2 + 9, Math.sin(a) * 2.2, r * 0.3) - 0.5);
    let k = 0;
    while (k < ramp.length - 2 && edge > ramp[k + 1][0]) k++;
    const c = blend(ramp[k][1], ramp[k + 1][1], step(ramp[k][0], ramp[k + 1][0], edge));
    const foam = step(0.12, 0.02, Math.abs(((edge * 0.62) % 1) - 0.5)) * step(1.5, 4, r);
    const [d] = cells(p[0] * 1.7, p[1] * 1.7, p[2] * 1.7);
    return scale(blend(c, lin("#E6F0E2"), 0.2 * foam + 0.22 * step(0.16, 0.05, d)), 0.85 + 0.3 * fbm(p[0], p[1], p[2]));
  };
  return lathe(
    BOWL,
    {
      rough: 0.1,
      spec: 0.08,
      at: (p, u, v) => (v > inside ? { rough: 0.08, spec: 0.08, colour: pool } : outside.at(p)),
      bump: (p) => outside.bump(p) * 1.2,
    },
    { coarse: [72, 90] },
  );
}

export function lemon() {
  const skin = lin(P.weld);
  return lathe(
    [[0, -4.1], [0.4, -4.0], [0.7, -3.6], [1.7, -2.7], [2.6, -1.1], [2.75, 0.4], [2.3, 1.9], [1.3, 3], [0.6, 3.5], [0.35, 3.75], [0, 3.8]],
    {
      rough: 0.34,
      spec: 0.05,
      wrap: 0.3,
      colour: (p) => blend(scale(skin, 0.86 + 0.24 * fbm(p[0], p[1], p[2])), lin("#9DA13A"), 0.5 * step(3, 3.9, Math.abs(p[1]))),
      bump: (p) => -0.035 * step(0.3, 0.05, cells(p[0] * 3.4, p[1] * 3.4, p[2] * 3.4)[0]),
    },
    { coarse: [28, 28] },
  );
}

const VASE = { bone: "#F1EADC", ink: "#27335F" };
const vaseLine = [
  [0, 0.3], [2.6, 0.3], [2.8, 0], [3.3, 0.05], [3.9, 0.7], [5.0, 3.2], [5.4, 6.2], [4.9, 9.4], [3.4, 12.2],
  [1.9, 14.2], [1.45, 16], [1.5, 17.6], [1.95, 18.7], [1.85, 18.95], [1.6, 18.8], [1.2, 17.6], [1.1, 16], [1.1, 13],
];

/** Porcelain with deep ribs that fade out at the neck. */
export function vase(colour, stems) {
  const path = curve(vaseLine);
  const base = lin(colour), dark = lin(colour === VASE.bone ? "#B9A88C" : "#0F1636"), body = lin("#E9DDCB");
  const ribs = 22;
  const crest = (t) => Math.abs(Math.sin((t * ribs) / 2));
  const depth = (y) => 0.34 * step(0.7, 2.6, y) * step(17.5, 11, y) + 0.04;
  const pot = surface(
    (u, v) => {
      const [r, y] = path(v);
      const t = u * TAU;
      const k = r + (v < 0.75 ? depth(y) * (crest(t) - 0.6) * Math.min(1, r / 3) : 0);
      return [k * Math.cos(t), y, k * Math.sin(t)];
    },
    {
      rough: 0.2,
      spec: 0.06,
      colour(p) {
        const c = crest(Math.atan2(p[2], p[0]));
        const glazed = blend(dark, base, 0.3 + 0.7 * step(0.05, 0.6, c));
        return blend(body, scale(glazed, 0.9 + 0.2 * fbm(p[0], p[1], p[2])), step(0.45, 0.55, p[1]));
      },
    },
    { coarse: [132, 90], min: [264, 40] },
  );
  const stalk = plain("#6F7B45", 0.7);
  const tips = [[-5.6, 26, 1.5], [0.9, 30, -1.2], [5.8, 23.6, 1]];
  const flowers = tips.map(([x, y, z], i) => [
    tube([[0.2 * (i - 1), 13, 0], [x * 0.1, 19, z * 0.2], [x * 0.55, y * 0.78, z * 0.7], [x, y, z]], 0.17, stalk, { coarse: [8, 24] }),
    place(ball(2.1 + 0.25 * (i === 1), {
      rough: 0.9,
      wrap: 0.25,
      colour: (p) => scale(lin(stems), 0.5 + 0.75 * step(0.6, 0.1, cells(p[0] * 3.4, p[1] * 3.4, p[2] * 3.4)[0])),
      bump: (p) => 0.2 * step(0.7, 0, cells(p[0] * 3.4, p[1] * 3.4, p[2] * 3.4)[0]),
    }, { coarse: [28, 20] }), { at: [x, y + 1.4, z] }),
  ]);
  return [pot, flowers];
}

const mugFrame = { fill: 0.62, fillWidth: 0.74, centre: [0.5, 0.52] };
const mugScene = (value, backdrop) => ({
  backdrop, camera: { pitch: 24 }, frame: mugFrame, meshes: place(mug(MUG[value]), { ry: 28 }),
});
const vaseScene = (value, backdrop, stems) => ({
  backdrop, camera: { pitch: 15 }, frame: { fill: 0.8, centre: [0.49, 0.5] }, meshes: vase(VASE[value], stems),
});

export const products = {
  "harbour-mug": {
    oat: () => mugScene("oat", P.indigo),
    slate: () => mugScene("slate", P.weld),
    moss: () => mugScene("moss", P.paleMadder),
    detail: () => ({
      backdrop: P.indigo, camera: { pitch: 26, look: [2.6, 7.2, 2], span: 7.4 }, facet: 2.6, meshes: place(mug(MUG.oat), { ry: 28 }),
    }),
  },
  "tidepool-bowl": {
    small: () => ({
      backdrop: P.madder, camera: { pitch: 38 }, frame: { fill: 0.6, fillWidth: 0.8, centre: [0.49, 0.51] },
      meshes: [place(bowl(), { s: 0.78 }), place(lemon(), { rz: 82, ry: -38, at: [8.6, 2.7, 6.4] })],
    }),
    large: () => ({
      backdrop: P.paleIndigo, camera: { pitch: 38 }, frame: { fill: 0.66, fillWidth: 0.86, centre: [0.49, 0.5] },
      meshes: [
        place(bowl(), { s: 1.25, ry: 60, at: [0, 0, 0] }),
        place(bowl(), { s: 0.62, ry: 200, at: [11.4, 0, 12.6] }),
        place(lemon(), { rz: 84, ry: 40, at: [-1, 2.7, 16.6] }),
      ],
    }),
    detail: () => ({ backdrop: P.madder, camera: { pitch: 48, look: [1, 3.4, 0], span: 13 }, facet: 2.6, meshes: bowl() }),
  },
  "ridge-vase": {
    bone: () => vaseScene("bone", P.weld, P.madder),
    ink: () => vaseScene("ink", P.paleMadder, P.weld),
    detail: () => ({
      backdrop: P.weld, camera: { pitch: 15, look: [-0.6, 8.6, 4], span: 9.4 }, facet: 2.6, meshes: vase(VASE.bone, P.madder),
    }),
  },
};

/** The wheel with a bowl still wet on it, and a shelf of finished pots. */
export function workshop() {
  const wood = oak("#C99A62", { axis: 0 });
  const metal = plain("#5B6270", 0.3, { spec: 0.12 });
  const pan = plain(P.indigo, 0.28, { spec: 0.08 });
  const clay = {
    rough: 0.3,
    spec: 0.06,
    colour: (p) => scale(lin("#A9826A"), 0.85 + 0.3 * noise(p[0] * 0.8, p[1] * 3, p[2] * 0.8)),
    bump: (p) => 0.09 * Math.sin((p[1] * 0.8 + Math.atan2(p[2], p[0]) / TAU) * TAU),
  };
  const wheel = [
    lathe([[0, 0], [15, 0], [15, 0], [15.4, 0.4], [15.4, 8], [16.6, 9.4], [21, 10], [22, 11], [22.4, 15.6], [22.2, 16.2], [21.7, 16], [21.2, 11.8], [20, 11], [0, 11]], pan, { coarse: [72, 60] }),
    lathe([[0, 13.4], [16.4, 13.4], [16.8, 13.7], [16.8, 14.8], [16.4, 15.2], [16.4, 15.2], [0, 15.2]], metal, { coarse: [72, 40] }),
    lathe([[0, 15.2], [6, 15.2], [6.4, 15.8], [8, 19], [10.4, 23.5], [11.6, 28], [11.5, 28.7], [10.8, 28.4], [9.4, 23.6], [6.6, 18.6], [0, 17.2]], clay, { coarse: [72, 60] }),
  ];
  const plank = (y) => place(slab(64, 2.2, 17, 0.35, wood), { at: [0, y, 0] });
  const post = (x) => place(slab(2.6, 46, 15, 0.35, oak("#C99A62")), { at: [x, 0, 0] });
  const row = (y, pots) => pots.map(([m, x, s = 1, ry = 25]) => place(m, { s, ry, at: [x, y, 0] }));
  const shelf = [
    plank(2), plank(27), post(-30), post(30),
    row(4.2, [[mug(MUG.slate), -21, 1.25], [bowl(), -3, 1], [mug(MUG.oat), 14.5, 1.25, 20]]),
    row(29.2, [[mug(MUG.moss), -22, 1.25], [mug(MUG.oat), -6, 1.25], [bowl(), 14, 0.95]]),
  ];
  return {
    w: 1600, h: 1000, backdrop: P.paleMadder, camera: { pitch: 17 }, facet: 3, frame: { fill: 0.76, fillWidth: 0.86 },
    meshes: [place(wheel, { at: [-41, 0, 15] }), place(shelf, { ry: -8, at: [20, 0, -6] })],
  };
}
