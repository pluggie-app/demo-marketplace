/** Surfaces: each has a colour, a roughness and, where it matters, a real relief in centimetres. */
import { cells, clamp, fbm, hash, noise, step, TAU } from "./math.mjs";
import { blend, lin, scale } from "./colour.mjs";

export const plain = (colour, rough = 0.6, more = {}) => {
  const c = lin(colour);
  return { rough, colour: () => c, ...more };
};

/** Stoneware glaze with iron speckle, throwing rings and a bare clay foot below `foot`. */
export function glaze(colour, { clay = "#B98F6B", foot = 0, rim, speckle = 1, rough = 0.17, rings = 0.007, edge = "#8A5A3A" } = {}) {
  const base = lin(colour), body = lin(clay), burnt = lin(edge), iron = lin("#4A3524");
  const line = (p) => foot + 0.12 * (noise(p[0] * 0.8, 3, p[2] * 0.8) - 0.5);
  const bare = (p) => step(line(p) + 0.03, line(p) - 0.03, p[1]);
  return {
    rough,
    spec: 0.07,
    at(p) {
      return bare(p) > 0.5 ? { ...this, rough: 0.85, spec: 0.02 } : this;
    },
    colour(p) {
      const cloud = fbm(p[0] * 0.5, p[1] * 0.35, p[2] * 0.5);
      let c = scale(base, 0.82 + 0.36 * cloud);
      const thin = rim ? step(rim - 0.32, rim - 0.02, p[1] + 0.14 * noise(p[0] * 2, 0, p[2] * 2)) : 0;
      c = blend(c, burnt, thin * 0.6);
      const [d, id] = cells(p[0] * 2.6, p[1] * 2.6, p[2] * 2.6);
      const dot = step(0.05 + 0.13 * id, 0.02 + 0.07 * id, d) * (id > 0.45 ? 1 : 0.25);
      c = blend(c, iron, dot * 0.72 * speckle);
      const grit = scale(body, 0.8 + 0.4 * noise(p[0] * 14, p[1] * 14, p[2] * 14));
      return blend(c, grit, bare(p));
    },
    bump(p) {
      const turn = Math.atan2(p[2], p[0]) / TAU;
      const ring = Math.sin((p[1] * 1.3 + turn) * TAU) + 0.35 * Math.sin(p[1] * 19 + 2) * noise(p[1] * 0.9, 5);
      return ring * rings + 0.05 * fbm(p[0] * 0.7, p[1] * 0.7, p[2] * 0.7) - 0.03 * bare(p);
    },
  };
}

/** Turned oak: growth rings seen along the length, open pores and darker rays. */
export function oak(colour = "#C99A62", { dark = "#8A5B30", axis = 1, rough = 0.42 } = {}) {
  const a = lin(colour), b = lin(dark), pore = lin("#3E2612");
  const turn = (p) => (axis === 1 ? p : axis === 0 ? [p[1], p[0], p[2]] : [p[0], p[2], p[1]]);
  const grain = (q) => {
    const [x, y, z] = turn(q);
    const drift = 0.9 * fbm(x * 0.35, y * 0.07, z * 0.35, 3);
    const r = Math.hypot(x + 2.6, z * 0.8 - 5.2) * 1.5 + drift * 3;
    const f = r - Math.floor(r);
    return step(0.1, 0.9, f) * step(1, 0.92, f);
  };
  const pores = (q) => {
    const [x, y, z] = turn(q);
    return step(0.66, 0.8, noise(x * 16, y * 0.9, z * 16)) * (0.35 + 0.65 * grain(q));
  };
  return {
    rough,
    colour: (p) => {
      const [x, y, z] = turn(p);
      let c = blend(a, b, 0.12 + 0.62 * grain(p));
      c = scale(c, 0.86 + 0.28 * fbm(x * 6, y * 0.25, z * 6, 2));
      return blend(c, pore, pores(p) * 0.42);
    },
    bump: (p) => -0.006 * pores(p),
  };
}

/** Plain weave. `map` gives thread coordinates in centimetres; `tint` can recolour a thread. */
export function linen(colour, { map = (p) => [p[0], p[2]], pitch = 0.16, tint, relief = 0.02, rough = 0.95 } = {}) {
  const base = lin(colour);
  const weave = (p, u, v) => {
    const [x, y] = map(p, u, v);
    const a = x / pitch, b = y / pitch;
    const i = Math.floor(a), j = Math.floor(b);
    const over = (i + j) & 1;
    const ca = Math.sin((a - i) * Math.PI), cb = Math.sin((b - j) * Math.PI);
    return { i, j, over, x, y, height: over ? cb * (0.45 + 0.55 * ca) : ca * (0.45 + 0.55 * cb) };
  };
  return {
    rough,
    spec: 0.015,
    sheen: 0.25,
    wrap: 0.25,
    colour(p, u, v) {
      const w = weave(p, u, v);
      const slub = w.over ? noise(w.j * 7.7, w.x * 0.8) : noise(w.i * 9.1 + 40, w.y * 0.8);
      const c = tint?.(w.x, w.y, w.over) ?? base;
      return scale(c, (0.62 + 0.5 * w.height) * (0.8 + 0.4 * slub));
    },
    bump: (p, u, v) => relief * weave(p, u, v).height,
  };
}

/** Herringbone wool: two yarns, twill lines that turn back every few threads, and a soft nap. */
export function herringbone(warp, weft, { map = (p) => [p[0], p[2]], yarn = 0.2, turn = 8, relief = 0.03 } = {}) {
  const a = lin(warp), b = lin(weft);
  const weave = (p, u, v) => {
    const [x, y] = map(p, u, v);
    const i = Math.floor(x / yarn);
    const half = i % (2 * turn) < 0 ? (i % (2 * turn)) + 2 * turn : i % (2 * turn);
    const zig = half < turn ? half : 2 * turn - 1 - half;
    const along = x / yarn - i;
    const slope = (half < turn ? 1 : -1) * (along - 0.5);
    const t = y / yarn + zig + slope + (half < turn ? 0 : 0.5);
    const f = (((t % 4) + 4) % 4) / 4;
    const on = f < 0.5;
    const g = on ? f * 2 : (f - 0.5) * 2;
    return { on, height: Math.sin(g * Math.PI) ** 0.7, id: hash(i, Math.floor(t / 4), on ? 1 : 2), x, y };
  };
  return {
    rough: 1,
    spec: 0.01,
    sheen: 0.5,
    wrap: 0.35,
    colour(p, u, v) {
      const w = weave(p, u, v);
      const fuzz = 0.82 + 0.36 * noise(w.x * 19, w.y * 19, 2);
      return scale(w.on ? a : b, (0.5 + 0.55 * w.height) * (0.86 + 0.28 * w.id) * fuzz);
    },
    bump(p, u, v) {
      const w = weave(p, u, v);
      return relief * (w.height * (w.on ? 1 : 0.75) + 0.3 * noise(w.x * 14, w.y * 14));
    },
  };
}

/** Wax lets light in, so its shadows stay warm and soft. */
export const wax = (colour, { rough = 0.38, relief = 0.012, glow } = {}) => {
  const c = lin(colour);
  return {
    rough,
    wrap: 0.55,
    spec: 0.05,
    glow,
    colour: (p) => scale(c, 0.9 + 0.2 * fbm(p[0] * 0.8, p[1] * 0.5, p[2] * 0.8, 3)),
    bump: (p) => relief * 3 * fbm(p[0] * 0.9, p[1] * 0.5, p[2] * 0.9, 3),
  };
};

/** Silver; `hammer` is the size of a hammer mark and `depth` how far it goes in. */
export function silver({ colour = "#EDEAE4", hammer = 0, depth = 0.02, rough = 0.12, dark = 0 } = {}) {
  const c = lin(colour), tarnish = lin("#26272B");
  const mark = (p) => cells(p[0] / hammer, p[1] / hammer, p[2] / hammer);
  const fine = (p) => fbm(p[0] * 9, p[1] * 9, p[2] * 9, 3);
  return {
    metal: true,
    rough,
    colour(p) {
      const grime = hammer ? step(0.42, 0.75, mark(p)[0]) : 0;
      const base = scale(c, 0.9 + 0.12 * fine(p));
      return blend(blend(base, tarnish, dark), tarnish, clamp(grime * (0.22 + dark)));
    },
    bump: (p) => {
      if (!hammer) return 0.0015 * fine(p);
      const d = mark(p)[0];
      return depth * d * d * 1.6 + depth * 0.12 * fine(p);
    },
  };
}

export const brass = ({ patina = 0.25, rough = 0.2, bump } = {}) => {
  const c = lin("#E3B65A"), old = lin("#7A4E22");
  return {
    metal: true,
    rough,
    colour: (p) => blend(c, old, patina * step(0.4, 0.75, fbm(p[0] * 1.6, p[1] * 1.6, p[2] * 1.6))),
    bump,
  };
};

/** Cotton paper: a soft tooth and a few long fibres. */
export function paper(colour, { print, tooth = 0.004, rough = 0.95 } = {}) {
  const c = lin(colour);
  return {
    rough,
    spec: 0.01,
    colour(p, u, v) {
      const base = scale(c, 0.93 + 0.12 * fbm(p[0] * 7, p[1] * 7, p[2] * 7, 3));
      return print ? print.colour(p, base, u, v) : base;
    },
    bump(p, u, v) {
      return tooth * fbm(p[0] * 9, p[1] * 9, p[2] * 9, 2) + (print?.relief ? print.relief(p, u, v) : 0);
    },
  };
}
