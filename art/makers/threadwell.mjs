/** Threadwell: herringbone throw, linen tote and striped towels. */
import { blend, lin, PALETTE as P, scale } from "../lib/colour.mjs";
import { clamp, fbm, mix, noise, rng, step, TAU } from "../lib/math.mjs";
import { herringbone, linen, oak, plain } from "../lib/materials.mjs";
import { place, surface } from "../lib/scene.mjs";
import { lathe, slab, tube } from "../lib/shapes.mjs";

const WOOL = { oatmeal: ["#EFE4CF", "#B79F7E"], charcoal: ["#77777A", "#28282C"], rust: ["#D2643C", "#7E2C1B"] };

/** One folded layer: a soft pad whose rounded front reads as the fold. */
const layer = (w, h, d, mat, seed, sag = 0.5) =>
  slab(w, h, d, h * 0.499, mat, {
    warp: ([x, y, z]) => [
      x + 0.7 * (noise(z * 0.12, seed) - 0.5),
      y + sag * (noise(x * 0.09 + seed, z * 0.09) - 0.5) * (y / h) - 0.4 * step(w * 0.36, w * 0.5, Math.abs(x)) * (y / h),
      z + 1.3 * (noise(x * 0.07, seed + 9) - 0.5),
    ],
    coarse: [48, 60],
  });

export function throwStack([a, b]) {
  const W = 40, D = 29, H = 3.1;
  const wool = herringbone(a, b, { yarn: 0.4, turn: 7, relief: 0.06, map: (p, u, v) => [p[0] + 100, v * 2 * (D + H - 1)] });
  const yarn = herringbone(a, b, { yarn: 0.18, turn: 3, relief: 0.03, map: (p, u, v) => [u * 2, v * 9] });
  const layers = [0, 1, 2, 3].map((i) =>
    place(layer(W, H, D, wool, i * 7 + 3), { ry: [0.8, -0.9, 0.5, -0.3][i], at: [[0.5, -0.4, 0.3, 0][i], i * (H - 0.14), [0, 0.5, -0.3, 0.2][i]] }),
  );
  const r = rng(5);
  const top = 4 * (H - 0.14);
  const fringe = Array.from({ length: 21 }, (_, i) => {
    const z = mix(-D / 2 + 1.2, D / 2 - 1.2, i / 20);
    const l = 6 + r() * 1.4, s = (r() - 0.5) * 1.2;
    return tube(
      [[W / 2 - 1.2, top - 1.7, z], [W / 2 + 0.5, top - 2.1, z], [W / 2 + 1.2, top - 3.6, z + s * 0.4], [W / 2 + 1.1, top - l, z + s]],
      (t) => 0.4 + 0.1 * Math.abs(Math.sin(t * 16)) + 0.12 * step(0.8, 1, t) - 0.3 * step(0.97, 1, t),
      yarn,
      { coarse: [8, 16] },
    );
  });
  return [layers, fringe];
}

const TOTE = { natural: ["#DCCDB0", "#B79A6E"], indigo: ["#3A4C9E", "#222F6E"] };

/** Laid flat: x across, z down the bag, y towards the viewer. */
export function tote([cloth, base]) {
  const W = 37, H = 40;
  const half = (z) => (W / 2) * (1 - 0.035 * (z / H)) + 0.35 * (noise(z * 0.2, 3) - 0.5);
  const main = lin(cloth), deep = lin(base), stitch = lin("#F3EBD8");
  const seams = [2.6, 30.4, 30.9];
  const swell = (x, z) => {
    const e = step(0, 7, half(z) - Math.abs(x)) * step(0, 5, H - z);
    const pull = [-8.5, 8.5].reduce((k, q) => k + 0.45 * Math.exp(-((x - q) ** 2) / 14) * step(22, 0, z), 0);
    // Long soft folds fall from the handles; broad hollows keep the cloth from looking pressed.
    const drape = Math.sin(x * 0.42 + 0.9 * Math.sin(z * 0.07) + 0.6) * 0.3 * step(36, 8, z);
    const hollow = 1.5 * (fbm(x * 0.06 + 3, z * 0.05, 4, 2) - 0.5);
    const crease = 0.22 * step(0.05, 0, Math.abs(fbm(x * 0.07 - z * 0.03 + 7, z * 0.05, 2, 2) - 0.5));
    return 0.35 + e * (1.5 + pull + drape + hollow - crease);
  };
  const dash = (x, z) =>
    Math.max(...seams.map((s) => step(0.13, 0.06, Math.abs(z - s)) * step(0.25, 0.35, Math.abs(((x / 0.8 + 50) % 1) - 0.5) * -1 + 0.6)));
  const weave = linen(cloth, {
    pitch: 0.27, relief: 0.035, map: (p) => [p[0] + 60, p[2] + 60], tint: (x, y) => (y - 60 > 30.6 ? deep : main),
  });
  const bag = surface(
    (u, v) => {
      const z = v * H;
      const x = (u * 2 - 1) * half(z);
      const edge = Math.sqrt(clamp((half(z) - Math.abs(x)) / 0.6)) * Math.sqrt(clamp((H - z) / 0.6));
      return [x * (1 - 0.02 * step(36, 40, z)), swell(x, z) * edge, z + 0.4 * (noise(x * 0.12, 8) - 0.5)];
    },
    {
      ...weave,
      colour: (p, u, v) => blend(weave.colour(p, u, v), stitch, 0.85 * dash(p[0], p[2])),
      bump: (p, u, v) => weave.bump(p, u, v) + (p[2] < 2.6 ? 0.12 : 0) + (p[2] > 30.6 ? 0.1 : 0),
    },
    { coarse: [64, 64], facet: 2.6 },
  );
  const strap = (spread, reach, lift, foot) => {
    const web = linen(cloth, { pitch: 0.27, relief: 0.035, map: (p, u, v) => [u * 5.4, v * 74] });
    const edged = {
      ...web,
      colour: (p, u, v) => blend(web.colour(p, u, v), stitch, 0.8 * step(0.03, 0.012, Math.abs(Math.abs(Math.sin(u * TAU)) - 0.72) * 0.35) * ((v * 90) % 1 > 0.4 ? 1 : 0)),
    };
    const h = (x, z) => (foot > 0 ? swell(x, z) + 0.32 : 0.1);
    return tube(
      [
        [-spread, h(-spread, foot), foot], [-spread, h(-spread, 3) + 0.1, 2], [-spread * 1.02, lift, -4], [-spread * 0.86, lift, -reach * 0.72],
        [-spread * 0.4, lift, -reach], [spread * 0.4, lift, -reach], [spread * 0.86, lift, -reach * 0.72], [spread * 1.02, lift, -4],
        [spread, h(spread, 3) + 0.1, 2], [spread, h(spread, foot), foot],
      ],
      () => [1.35, 0.2],
      edged,
      { side: [0, 1, 0], coarse: [14, 80], facet: 2.6 },
    );
  };
  return [bag, strap(8.5, 19, 1.1, 5.6), strap(7.6, 16.6, 0.45, -0.2)];
}

const STRIPES = [[2.2, 4.6, P.indigo], [5.2, 5.8, P.madder], [6.4, 7, P.indigo]];
const towelCloth = (w, map) => {
  const ground = lin("#F2EDE0");
  const bands = STRIPES.map(([a, b, c]) => [a, b, lin(c)]);
  return linen("#F2EDE0", {
    pitch: 0.36, relief: 0.05, map,
    tint: (x) => bands.find(([a, b]) => w / 2 - x > a && w / 2 - x < b)?.[2] ?? ground,
  });
};
const towelFold = (w, d, n, h = 1.7) => {
  const cloth = towelCloth(w, (p, u, v) => [p[0], v * 2 * (d + h)]);
  return Array.from({ length: n }, (_, i) =>
    place(layer(w, h, d, cloth, i * 5 + 2, 0.35), { ry: [0.7, -0.8, 0.4, -0.5, 0.6][i], at: [[0, 0.3, -0.2, 0.2, 0][i], i * (h - 0.1), [0.2, 0, 0.3, -0.1, 0][i]] }),
  );
};
/** A rolled towel: the spiral shows at the end. */
const towelRoll = (w, r) => {
  const cloth = towelCloth(w, (p) => [p[1] - w / 2, (Math.atan2(p[2], p[0]) + 4) * r]);
  const spiral = (p) => {
    const q = Math.hypot(p[0], p[2]) / 1.15 - Math.atan2(p[2], p[0]) / TAU;
    return Math.sin((q - Math.floor(q)) * Math.PI);
  };
  const end = (p) => Math.hypot(p[0], p[2]) < r - 0.35 && (p[1] < 1 || p[1] > w - 1);
  return lathe(
    [[0, 0], [r - 1, 0], [r - 1, 0], [r - 0.4, 0.2], [r - 0.08, 0.6], [r, 1.2], [r, 1.2], [r, w - 1.2], [r, w - 1.2], [r - 0.08, w - 0.6], [r - 0.4, w - 0.2], [r - 1, w], [r - 1, w], [0, w]],
    {
      ...cloth,
      colour: (p, u, v) => (end(p) ? scale(lin("#F2EDE0"), 0.35 + 0.7 * spiral(p) ** 0.6) : cloth.colour(p, u, v)),
      bump: (p, u, v) => (end(p) ? 0.12 * spiral(p) : cloth.bump(p, u, v) + 0.25 * fbm(p[0] * 0.4, p[1] * 0.25, p[2] * 0.4)),
    },
    { coarse: [48, 60] },
  );
};

const throwScene = (value, backdrop) => ({
  backdrop, camera: { pitch: 33 }, facet: 2.4, frame: { fill: 0.64, fillWidth: 0.88, centre: [0.49, 0.5] },
  meshes: place(throwStack(WOOL[value]), { ry: -36 }),
});
const toteScene = (value, backdrop) => ({
  backdrop, camera: { pitch: 88 }, frame: { fill: 0.8, fillWidth: 0.72, centre: [0.48, 0.49] }, meshes: place(tote(TOTE[value]), { ry: 5 }),
});

export const products = {
  "hearth-throw": {
    oatmeal: () => throwScene("oatmeal", P.paleIndigo),
    charcoal: () => throwScene("charcoal", P.weld),
    rust: () => throwScene("rust", P.sage),
    detail: () => ({
      backdrop: P.paleIndigo, camera: { pitch: 42, look: [15, 10.6, 7], span: 17 }, facet: 2.4, meshes: place(throwStack(WOOL.oatmeal), { ry: -36 }),
    }),
  },
  "market-tote": {
    natural: () => toteScene("natural", P.sage),
    indigo: () => toteScene("indigo", P.paleMadder),
    detail: () => ({ backdrop: P.sage, camera: { pitch: 74, look: [-7, 2, 4.5], span: 13 }, facet: 2.4, meshes: place(tote(TOTE.natural), { ry: 5 }) }),
  },
  "fieldday-towel": {
    hand: () => ({
      backdrop: P.paleWeld, camera: { pitch: 34 }, facet: 2.6, frame: { fill: 0.6, fillWidth: 0.78, centre: [0.49, 0.51] },
      meshes: place(towelFold(24, 17, 2), { ry: -32 }),
    }),
    bath: () => ({
      backdrop: P.madder, camera: { pitch: 26 }, facet: 2.6, frame: { fill: 0.66, fillWidth: 0.82, centre: [0.49, 0.51] },
      meshes: [
        place(towelFold(38, 27, 5, 2.1), { ry: -32 }),
        place(place(towelRoll(30, 4.6), { rz: -90, at: [-15, 4.4, 0] }), { ry: -26, at: [0.5, 10.1, -0.5] }),
      ],
    }),
    detail: () => ({
      backdrop: P.paleWeld, camera: { pitch: 44, look: [7, 3, 5.2], span: 11 }, facet: 2.4, meshes: place(towelFold(24, 17, 2), { ry: -32 }),
    }),
  },
};

/** A frame loom with cloth on it, a shuttle, and cones of dyed yarn. */
export function workshop() {
  const wood = oak("#C08E55"), wide = oak("#C08E55", { axis: 0 });
  const W = 62, H = 58;
  const beam = (y, z, r) => place(lathe([[0, -37], [r, -37], [r, -37], [r, 37], [r, 37], [0, 37]], wood, { coarse: [24, 30] }), { rz: 90, at: [0, y, z] });
  const post = (x) => place(slab(4, H + 5, 4.6, 0.5, wood), { at: [x, 0, 0] });
  const foot = (x) => place(slab(4, 4, 36, 0.6, oak("#B07E48", { axis: 2 })), { at: [x, 0, 5] });
  const warp = Array.from({ length: 78 }, (_, i) => {
    const x = mix(-W / 2 + 3, W / 2 - 3, i / 77);
    return tube([[x, 26, 2.2], [x, 42, 2.2], [x, H - 1, 2.2]], 0.17, plain("#EFE7D4", 0.9), { coarse: [4, 4], min: [5, 3] });
  });
  const bands = [[8, P.madder], [10, "#EFE4CF"], [11, P.weld], [15, "#EFE4CF"], [21, P.indigo], [23, "#EFE4CF"], [24, P.madder], [99, "#EFE4CF"]].map(([y, c]) => [y, lin(c)]);
  const weave = linen("#EFE4CF", { pitch: 0.62, relief: 0.1, map: (p) => [p[0] + 60, p[1]], tint: (x, y) => bands.find(([k]) => y < k)[1] });
  const cloth = surface((u, v) => [mix(-W / 2 + 2.6, W / 2 - 2.6, u), mix(5, 28 + 0.5 * Math.sin(u * 40), v), 2.4 + 0.2 * Math.sin(u * 9)], weave, { coarse: [30, 20] });
  const reed = [place(slab(68, 3, 3, 0.6, wide), { at: [0, 36, 3.4] })];
  const cone = (colour) => {
    const c = lin(colour);
    return [
      lathe([[0, 0.8], [6, 0.8], [6.4, 1.6], [6.2, 3], [3.5, 15], [2.8, 15.8], [0, 15.8]], {
        rough: 1, wrap: 0.3, sheen: 0.4,
        colour: (p) => scale(c, 0.62 + 0.5 * Math.abs(Math.sin(p[1] * 6 + 2 * Math.sin(Math.atan2(p[2], p[0]) * 2)))),
        bump: (p) => 0.16 * Math.abs(Math.sin(p[1] * 6 + 2 * Math.sin(Math.atan2(p[2], p[0]) * 2))),
      }, { coarse: [36, 30] }),
      lathe([[0, 0], [2.6, 0], [2.6, 0.8], [2.2, 17.6], [1.9, 17.9], [0, 17.4]], plain("#D8C7A6", 0.8), { coarse: [20, 16] }),
    ];
  };
  const shuttle = place(
    surface((u, v) => {
      const t = v * 2 - 1, r = Math.sqrt(clamp(1 - t * t)) ** 0.8;
      return [t * 13, 1.7 + 1.7 * r * Math.sin(u * TAU), 2.6 * r * Math.cos(u * TAU)];
    }, wide, { coarse: [20, 30] }),
    { ry: 18, at: [32, 0, 34] },
  );
  return {
    w: 1600, h: 1000, backdrop: P.sage, camera: { pitch: 16 }, facet: 2.8, frame: { fill: 0.8, fillWidth: 0.84, centre: [0.5, 0.5] },
    meshes: [
      place([post(-W / 2 - 3), post(W / 2 + 3), foot(-W / 2 - 3), foot(W / 2 + 3), beam(H, 0.2, 2.6), beam(5, 0.4, 2.8), warp, cloth, reed], { ry: 12, at: [-14, 0, 0] }),
      place(cone(P.indigo), { at: [43, 0, 6], s: 1.35 }), place(cone(P.madder), { at: [62, 0, 12], s: 1.2 }), place(cone(P.weld), { at: [51, 0, 23], s: 1.05 }),
      shuttle,
    ],
  };
}
