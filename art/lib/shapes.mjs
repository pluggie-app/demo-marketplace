/** Building blocks: turned forms, tubes, soft slabs, chains and balls. */
import { add, clamp, cross, curve, mix, mul, norm, sub, TAU } from "./math.mjs";
import { surface } from "./scene.mjs";

/** A form turned on a wheel or lathe, from `[radius, height]` points. */
export function lathe(points, mat, { wobble = 0, coarse = [56, 72], ...options } = {}) {
  const path = curve(points);
  return surface(
    (u, v) => {
      const [r, y] = path(v);
      const t = u * TAU;
      const k = Math.max(0, r) * (1 + wobble * Math.sin(t * 2 + 1));
      return [k * Math.cos(t), y, k * Math.sin(t)];
    },
    mat,
    { coarse, min: [24, 12], ...options },
  );
}

/** A tube along points; `radius(t)` gives a number or `[side, up]` for a flattened section. */
export function tube(points, radius, mat, { closed = false, side = [0, 0, 1], coarse = [14, 40], ...options } = {}) {
  const path = curve(points, closed);
  const size = typeof radius === "function" ? radius : () => radius;
  return surface(
    (u, v) => {
      const p = path(v);
      const t = norm(sub(path(Math.min(1, v + 0.004)), path(Math.max(0, v - 0.004))));
      let a = cross(t, side);
      if (Math.hypot(...a) < 0.05) a = cross(t, [1, 0.3, 0]);
      a = norm(a);
      const b = cross(a, t);
      const s = size(v);
      const [ra, rb] = Array.isArray(s) ? s : [s, s];
      return add(p, add(mul(a, ra * Math.cos(u * TAU)), mul(b, rb * Math.sin(u * TAU))));
    },
    mat,
    { coarse, min: [10, 8], ...options },
  );
}

/** A box with soft edges, centred on x and z and resting on y = 0. `warp` can bend it. */
export function slab(w, h, d, r, mat, { warp, coarse = [40, 56], ...options } = {}) {
  const hy = h / 2, hz = d / 2, small = Math.min(hy, hz);
  r = Math.min(r, small * 0.999);
  const quarter = (Math.PI / 2) * r;
  const ends = quarter + (small - r);
  const length = w - 2 * r + 2 * ends;
  const along = (u) => {
    let s = u * length;
    const flip = s > length / 2;
    if (flip) s = length - s;
    let x, inset;
    if (s < small - r) [x, inset] = [0, small - s];
    else if (s < ends) {
      const a = (s - (small - r)) / r;
      [x, inset] = [r - r * Math.cos(a), r - r * Math.sin(a)];
    } else [x, inset] = [r + s - ends, 0];
    return [flip ? w / 2 - x : x - w / 2, inset];
  };
  return surface(
    (u, v) => {
      const [x, inset] = along(u);
      const a = hy - inset, b = hz - inset, c = Math.max(0, r - inset * 0.999);
      const [y, z] = roundedRect(v, a, b, Math.min(c, a, b), hy, hz, r);
      const p = [x, y + hy, z];
      return warp ? warp(p) : p;
    },
    mat,
    { coarse, min: [16, 24], solid: true, ...options },
  );
}

/** A point on a rounded rectangle; the split of `v` follows the outer size so rows stay aligned. */
function roundedRect(v, a, b, r, oa, ob, or) {
  const q = (Math.PI / 2) * or;
  const lb = 2 * (ob - or), la = 2 * (oa - or);
  const total = 2 * (la + lb) + 4 * q;
  let s = (((v % 1) + 1) % 1) * total;
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const lines = [lb, la, lb, la];
  for (let k = 0; k < 4; k++) {
    const flat = lines[k];
    const [cy, cz] = corners[k];
    if (s <= flat) {
      const f = flat ? s / flat : 0;
      if (k === 0) return [a, mix(-(b - r), b - r, f)];
      if (k === 1) return [mix(a - r, -(a - r), f), b];
      if (k === 2) return [-a, mix(b - r, -(b - r), f)];
      return [mix(-(a - r), a - r, f), -b];
    }
    s -= flat;
    if (s <= q) {
      const t = (s / q) * (Math.PI / 2);
      const [sy, sz] =
        k === 0 ? [Math.cos(t), Math.sin(t)]
        : k === 1 ? [-Math.sin(t), Math.cos(t)]
        : k === 2 ? [-Math.cos(t), -Math.sin(t)]
        : [Math.sin(t), -Math.cos(t)];
      return [cy * (a - r) + r * sy, cz * (b - r) + r * sz];
    }
    s -= q;
  }
  return [a, -(b - r)];
}

export function ball(r, mat, options = {}) {
  return surface(
    (u, v) => {
      const a = v * Math.PI, t = u * TAU;
      return [r * Math.sin(a) * Math.cos(t), r * Math.cos(a), r * Math.sin(a) * Math.sin(t)];
    },
    mat,
    { coarse: [20, 14], min: [12, 8], ...options },
  );
}

/** Cable-chain links along points: each link is turned a quarter against the last. */
export function chain(points, mat, { link = 0.32, wire = 0.05, lift = 0 } = {}) {
  const path = curve(points);
  const n = Math.round(path.total / (link * 0.78));
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n;
    const c = path(t);
    const dir = norm(sub(path(clamp(t + 0.002)), path(clamp(t - 0.002))));
    const flat = norm(cross(dir, [0, 1, 0]));
    const tip = i % 2 ? 0.95 : 0.25;
    const across = norm(add(mul(flat, Math.cos(tip)), [0, Math.sin(tip), 0]));
    const over = cross(dir, across);
    return surface(
      (u, v) => {
        const a = v * TAU, b = u * TAU;
        const ring = add(mul(dir, (link / 2) * Math.cos(a)), mul(across, link * 0.3 * Math.sin(a)));
        const out = norm(add(mul(dir, Math.cos(a) * 0.6), mul(across, Math.sin(a))));
        const q = add(mul(out, wire * Math.cos(b)), mul(over, wire * Math.sin(b)));
        return add(add(c, [0, lift + wire, 0]), add(ring, q));
      },
      mat,
      { coarse: [6, 12], min: [8, 18] },
    );
  });
}
