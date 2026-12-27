/** Inkleaf Press: stitched notebooks, letterpress cards and the brass pencil. */
import { blend, lin, PALETTE as P, scale } from "../lib/colour.mjs";
import { curve, fbm, mix, step, TAU } from "../lib/math.mjs";
import { brass, oak, paper, plain } from "../lib/materials.mjs";
import { lettering, plate, press } from "../lib/print.mjs";
import { place, surface } from "../lib/scene.mjs";
import { lathe, slab, tube } from "../lib/shapes.mjs";

const n2 = (n) => n.toFixed(2);

/** A leafy stem: `n` pairs of leaves that shrink towards the tip. */
function sprig(x, y, length, lean, n, leaf, fat = 0.36) {
  let out = `<path d="M${x} ${y}q${n2(lean * 0.2)} ${n2(-length * 0.5)} ${lean} ${-length}" fill="none" stroke="#000" stroke-width="0.07" stroke-linecap="round"/>`;
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 0.4);
    const px = x + 2 * t * (1 - t) * lean * 0.2 + t * t * lean, py = y - length * t;
    const l = leaf * (1.05 - 0.6 * t), f = l * fat;
    for (const s of [-1, 1])
      out += `<path transform="translate(${n2(px)} ${n2(py)}) rotate(${n2(s * (58 - 20 * t) + (lean / length) * 57 * t)})" d="M0 0C${n2(-f)} ${n2(-l * 0.35)} ${n2(-f * 0.8)} ${n2(-l * 0.8)} 0 ${n2(-l)}C${n2(f * 0.8)} ${n2(-l * 0.8)} ${n2(f)} ${n2(-l * 0.35)} 0 0ZM-0.02 ${n2(-l * 0.12)}L0 ${n2(-l * 0.86)}L0.02 ${n2(-l * 0.12)}Z" fill-rule="evenodd"/>`;
  }
  return out + `<ellipse cx="${n2(x + lean)}" cy="${n2(y - length - leaf * 0.22)}" rx="${n2(leaf * 0.12)}" ry="${n2(leaf * 0.3)}"/>`;
}

const COVER = { sage: "#8FA181", plum: "#6A3454", sand: "#DCC49C" };
const BW = 14.8, BD = 21;
const EMBLEM = await plate(
  BW, BD,
  `${sprig(BW / 2, 13.2, 6.6, 0, 6, 2.1)}${lettering("Field notes", BW / 2, 16.4, 1.7)}<rect x="1" y="1" width="${BW - 2}" height="${BD - 2}" fill="none" stroke="#000" stroke-width="0.09"/>`,
);

/** Lies on y = 0 with its stitched spine to the left and the fore edge to the right. */
export function notebook(colour) {
  const map = (p) => [p[0] + BW / 2, p[2] + BD / 2];
  const boards = (face) => ({
    ...paper(colour, { tooth: 0.02, print: press([{ plate: EMBLEM, ink: colour === COVER.plum ? "#E9C98A" : "#3A3F3A", cover: 0.72 }], map, { depth: 0.07, face: (p) => face && p[1] > 0.1 }) }),
    rough: 0.75, spec: 0.03,
  });
  const cream = lin("#F0E8D6");
  const leaves = { rough: 0.95, spec: 0.01, colour: (p) => scale(cream, 0.66 + 0.4 * Math.abs(Math.sin(p[1] * 21 + 0.5 * fbm(p[0], p[2])))) };
  const spine = surface(
    (u, v) => {
      const a = (0.5 + u) * Math.PI;
      return [-BW / 2 + 0.12 + 0.72 * Math.cos(a), 0.8 + 0.8 * Math.sin(a), mix(-BD / 2, BD / 2, v)];
    },
    boards(false),
    { coarse: [12, 24] },
  );
  const thread = [-6.6, -3.3, 0, 3.3, 6.6].map((z) =>
    tube([[-BW / 2 - 0.62, 0.86, z - 1.15], [-BW / 2 - 0.68, 0.9, z], [-BW / 2 - 0.62, 0.86, z + 1.15]], 0.1, plain("#FBF5E6", 0.8), { coarse: [6, 10], loose: true }),
  );
  return [
    slab(BW, 0.16, BD, 0.07, boards(false)),
    place(slab(BW - 0.35, 1.26, BD - 0.4, 0.04, leaves), { at: [-0.1, 0.17, 0] }),
    place(slab(BW, 0.17, BD, 0.075, boards(true), { facet: 1.8 }), { at: [0, 1.43, 0] }),
    spine, thread,
  ];
}

const CW = 11, CD = 15.4;
const wave = (y, a = 0.34, w = 1.55) =>
  `<path d="M0.9 ${n2(y)}${Array.from({ length: Math.round((CW - 1.8) / (w / 2)) }, (_, i) => `q${n2(w / 4)} ${n2(i % 2 ? a : -a)} ${n2(w / 2)} 0`).join("")}" fill="none" stroke="#000" stroke-width="0.13" stroke-linecap="round"/>`;
const scales = (y0, rows, r) => {
  let out = "";
  for (let j = 0; j < rows; j++)
    for (let i = -1; i < 8; i++) {
      const x = i * r * 2 + (j % 2 ? r : 0), y = y0 + j * r * 0.62;
      out += `<g transform="translate(${n2(x)} ${n2(y)})"><circle r="${r}" fill="#fff"/>${[1, 0.72, 0.44, 0.16].map((k) => `<circle r="${n2(r * k - 0.05)}" fill="none" stroke="#000" stroke-width="0.11"/>`).join("")}</g>`;
    }
  return `<clipPath id="c"><rect x="0.9" y="0.9" width="${CW - 1.8}" height="${CD - 1.8}"/></clipPath><g clip-path="url(#c)">${out}</g>`;
};
const card = (...plates) => Promise.all(plates.map(async ([art, ink]) => ({ plate: await plate(CW, CD, art), ink })));
const poppy = (x, y, r) =>
  Array.from({ length: 7 }, (_, i) => `<path transform="translate(${x} ${y}) rotate(${(i * 360) / 7})" d="M0 ${-r * 0.24}C${-r * 0.5} ${-r * 0.5} ${-r * 0.36} ${-r} 0 ${-r}C${r * 0.36} ${-r} ${r * 0.5} ${-r * 0.5} 0 ${-r * 0.24}Z"/>`).join("");
const CARDS = {
  botanical: await Promise.all([
    card([sprig(5.5, 13.6, 10, 0.5, 8, 3.1), "#2F5B45"]),
    card([`${sprig(5.5, 14, 6.4, -0.4, 3, 2.6, 0.3)}<circle cx="5.1" cy="5" r="0.42"/>`, "#2F5B45"], [poppy(5.1, 5, 2.9), P.madder]),
    card([`${sprig(4, 13.4, 8.6, -1, 6, 2.1)}${sprig(6.9, 13.4, 9.8, 1, 7, 2, 0.26)}`, P.indigo]),
  ]),
  tides: await Promise.all([
    card([scales(7.6, 12, 1.15), P.indigo], [`<circle cx="7.2" cy="3.9" r="1.75"/>`, P.madder]),
    card([Array.from({ length: 11 }, (_, i) => wave(5.6 + i * 0.8, 0.5)).join(""), P.indigo], [`<circle cx="5.5" cy="3.1" r="1.3"/>`, P.weld]),
    card([[0.4, 1.2, 2, 2.8, 3.6].map((r) => `<circle cx="4.7" cy="5" r="${r}" fill="none" stroke="#000" stroke-width="0.24"/>`).join(""), P.ink]),
  ]),
};
const sheet = (inks, w = CW, d = CD) =>
  slab(w, 0.09, d, 0.04, paper("#F6F1E4", { tooth: 0.012, print: press(inks, (p) => [p[0] + w / 2, p[2] + d / 2], { depth: 0.075, face: (p) => p[1] > 0.05 }) }), { facet: 1.8 });

/** An envelope seen from the back, with its pointed flap. */
function envelope(colour) {
  const w = 16.6, d = 11.8;
  const mat = paper(colour, { tooth: 0.012 });
  const flap = surface(
    (u, v) => {
      const z = v * 7.4;
      const half = (w / 2 - 0.05) * (1 - (z / 7.4) ** 1.12) + 0.3 * step(1, 0.8, v);
      return [(u * 2 - 1) * half, 0.13 + 0.5 * Math.sin(v * Math.PI * 0.55) ** 2, z - d / 2 + 0.05];
    },
    mat, { coarse: [16, 16] },
  );
  return [slab(w, 0.12, d, 0.05, mat), flap];
}

const BOW = 0.46;
const sharp6 = (t) => {
  const a = ((t * 6) % 1) - 0.5;
  return Math.cos(Math.PI / 6) / Math.cos((a * Math.PI) / 3);
};
/** A hexagonal brass pencil standing on its point at the origin. */
export function pencil(length) {
  const path = curve([[0.03, 0], [0.09, 0.3], [0.1, 0.42], [0.1, 0.42], [0.16, 0.44], [0.4, 1.9], [0.44, 2.0], [0.44, 2.0], [0.46, 2.06], [BOW, 3], [BOW, length - 0.3], [0.42, length - 0.05], [0.3, length], [0, length]]);
  const metal = brass({ patina: 0.3, rough: 0.16 });
  const lead = plain("#33343A", 0.35, { spec: 0.12 });
  const groove = (y) => (y > 2.2 && y < 3.9 ? 0.02 * Math.sin(y * 34) : 0) - 0.05 * step(0.09, 0.03, Math.abs(y - length + 1));
  return surface(
    (u, v) => {
      const [r, y] = path(v);
      const k = r * (y > 1.95 ? mix(1, sharp6(u) * 1.04, step(3.9, 4.3, y)) : 1) + groove(y);
      return [k * Math.cos(u * TAU), y, k * Math.sin(u * TAU)];
    },
    { ...metal, at: (p) => (p[1] < 0.43 ? lead : metal) },
    { coarse: [30, 90], min: [48, 60], facet: 2.2 },
  );
}

/** Lies along x, its point to the left at the origin. */
const lying = (length) => place(pencil(length), { rx: 30, rz: -90, at: [0, BOW * 0.92, 0] });

const NOTE = await plate(
  13, 17,
  `${Array.from({ length: 12 }, (_, i) => `<path d="M1.2 ${3 + i * 1.1}H11.8" stroke="#000" stroke-width="0.03" opacity="0.35"/>`).join("")}`,
);
const DOODLE = await plate(
  13, 17,
  `<g fill="none" stroke="#000" stroke-width="0.09" stroke-linecap="round" opacity="0.8"><path d="M2 5.6C2.6 3.4 3.4 3.2 3.4 4.6S2.8 6.4 3.6 5.6S5 3 5.2 4.4S4.6 6.4 5.6 5.4S7 3.2 7.2 4.4S6.8 6.2 7.8 5.4S9 4 9.6 4.6"/><path d="M2 8.3c1.4-.5 2.6.4 3.9 0s2.2-.3 3.4.1"/><path d="M2 10.5c1-.4 1.7.3 2.6 0"/></g>`,
);
const note = () =>
  slab(13, 0.1, 17, 0.04, paper("#F6F1E4", { print: press([{ plate: NOTE, ink: P.indigo }, { plate: DOODLE, ink: "#3A3B42" }], (p) => [p[0] + 6.5, p[2] + 8.5], { depth: 0.006, face: (p) => p[1] > 0.05 }) }), { facet: 2.4 });

const bookScene = (value, backdrop) => ({
  backdrop, camera: { pitch: 58 }, frame: { fill: 0.7, fillWidth: 0.8, centre: [0.49, 0.5] },
  meshes: [place(notebook(COVER[value]), { ry: 24 }), place(notebook(COVER[value]), { ry: 11, at: [0.6, 1.62, 0.2] })],
});
const cardScene = (value, backdrop, envelopeColour) => ({
  backdrop, camera: { pitch: 76 }, frame: { fill: 0.72, fillWidth: 0.84, centre: [0.49, 0.49] },
  meshes: [
    place(envelope(envelopeColour), { ry: -12, at: [1.5, 0, 6.6] }),
    place(sheet(CARDS[value][2]), { ry: 17, at: [-5.4, 0.75, -4.6] }),
    place(sheet(CARDS[value][1]), { ry: -13, at: [5.6, 0.85, -4.2] }),
    place(sheet(CARDS[value][0]), { ry: 3, at: [0, 1.0, 0.6] }),
  ],
});
const pencilScene = (length, backdrop, at) => ({
  backdrop, camera: { pitch: 64 }, frame: { fill: 0.68, fillWidth: 0.8, centre: [0.49, 0.5] },
  meshes: [place(note(), { ry: 9 }), place(lying(length), { ry: 52, at })],
});

export const products = {
  "fieldnotes-book": {
    sage: () => bookScene("sage", P.weld),
    plum: () => bookScene("plum", P.paleIndigo),
    sand: () => bookScene("sand", P.indigo),
    detail: () => ({ backdrop: P.weld, camera: { pitch: 50, look: [-3.4, 1.6, 4.2], span: 11 }, facet: 2.3, meshes: place(notebook(COVER.sage), { ry: 24 }) }),
  },
  "letterpress-cards": {
    botanical: () => cardScene("botanical", P.madder, P.paleWeld),
    tides: () => cardScene("tides", P.sage, P.weld),
    detail: () => ({ backdrop: P.madder, camera: { pitch: 62, look: [0.4, 0, -2.6], span: 7 }, facet: 2.3, meshes: place(sheet(CARDS.botanical[1]), { ry: 8 }) }),
  },
  "brass-pencil": {
    short: () => pencilScene(9, P.paleIndigo, [-2.4, 0.1, 3.6]),
    long: () => pencilScene(16.5, P.paleMadder, [-4, 0.1, 6]),
    detail: () => ({ backdrop: P.paleIndigo, camera: { pitch: 60, look: [-1.1, 0.5, 1.8], span: 4.6 }, facet: 2.4, meshes: [place(note(), { ry: 9 }), place(lying(9), { ry: 52, at: [-2.4, 0.1, 3.6] })] }),
  },
};

/** A proofing press: bed, inked roller and crank, with locked-up wood type and fresh prints. */
export async function workshop() {
  const iron = plain("#2E3A74", 0.26, { spec: 0.08 });
  const steel = { metal: true, rough: 0.25, colour: () => lin("#C6C8CC") };
  const turned = (r, l, mat) => place(lathe([[0, 0], [r - 0.2, 0], [r - 0.2, 0], [r, 0.2], [r, l - 0.2], [r - 0.2, l], [r - 0.2, l], [0, l]], mat, { coarse: [40, 30] }), { rx: 90, at: [0, 0, -l / 2] });
  const bed = [
    place(slab(92, 5, 40, 0.8, iron, { coarse: [50, 40] }), { at: [0, 7, 0] }),
    [-36, 36].flatMap((x) => [-14, 14].map((z) => place(lathe([[0, 0], [3.6, 0], [3.8, 0.6], [2.2, 2], [2, 6], [3, 7.4], [0, 7.4]], iron, { coarse: [24, 20] }), { at: [x, 0, z] }))),
    [-18.5, 18.5].map((z) => place(slab(92, 2, 2, 0.4, steel), { at: [0, 12, z] })),
    [-18.5, 18.5].map((z) => place(slab(9, 14, 2.4, 0.8, iron), { at: [22, 12, z * 1.12] })),
  ];
  const drum = place(turned(7.4, 36, { ...plain(P.madder, 0.22, { spec: 0.08 }) }), { at: [22, 21.6, 0] });
  const axle = place(turned(1.6, 48, steel), { at: [22, 21.6, 0] });
  const crank = [
    place(slab(2.6, 17, 1.5, 0.6, steel), { rz: -34, at: [22, 21.6, 24] }),
    place(turned(1.7, 8, oak("#C08E55", { axis: 1 })), { at: [31, 35, 28] }),
  ];
  const letters = await Promise.all([..."LOOMHAVEN"].map(async (c) => plate(9, 12, `<g transform="translate(9 0) scale(-1 1)">${lettering(c, 4.5, 9.7, 11)}</g>`, 40)));
  const maple = oak("#D9B273", { dark: "#A97840", axis: 2 });
  // Type is set from right to left, so that it prints from left to right.
  const type = letters.map((at, i) => {
    const block = slab(8.6, 4, 12, 0.25, {
      ...maple,
      colour: (p) => blend(maple.colour(p), lin(P.ink), p[1] > 2.4 ? 0.9 * at(p[0] + 4.5, p[2] + 6) : 0),
      bump: (p) => (p[1] > 2.4 ? 0.16 * at(p[0] + 4.5, p[2] + 6) : 0),
    }, { facet: 1.8 });
    return place(block, { s: 0.94, at: i < 4 ? [-7.6 - i * 8.4, 12, -4.4] : [-3.4 - (i - 4) * 8.4, 12, 8.4] });
  });
  const proof = (inks, x, z, ry) => place(sheet(inks), { s: 1.55, ry, at: [x, 0.1, z] });
  return {
    w: 1600, h: 1000, backdrop: P.weld, camera: { pitch: 34 }, facet: 2.8, frame: { fill: 0.8, fillWidth: 0.86 },
    meshes: [
      place([bed, drum, axle, crank, type], { ry: 10 }),
      proof(CARDS.botanical[1], 14, 40, 12), proof(CARDS.tides[0], 37, 34, -10), proof(CARDS.botanical[0], -10, 43, -5),
    ],
  };
}
