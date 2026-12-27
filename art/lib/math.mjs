/** Vectors, easing, curves and noise. Units are centimetres; x is right, y is up, z is towards the viewer. */

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const step = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RANDOM = (() => {
  const r = rng(7);
  return Float32Array.from({ length: 65536 }, r);
})();
export const hash = (x, y = 0, z = 0) =>
  RANDOM[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & 65535];

/** Smooth value noise from 0 to 1. */
export function noise(x, y = 0, z = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let fx = x - xi, fy = y - yi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const plane = (k) =>
    mix(
      mix(hash(xi, yi, k), hash(xi + 1, yi, k), fx),
      mix(hash(xi, yi + 1, k), hash(xi + 1, yi + 1, k), fx),
      fy,
    );
  return mix(plane(zi), plane(zi + 1), fz);
}

export function fbm(x, y = 0, z = 0, octaves = 4) {
  let sum = 0, weight = 0.5, total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += weight * noise(x, y, z);
    total += weight;
    x = x * 2.03 + 11.3;
    y = y * 2.03 + 5.7;
    z = z * 2.03 + 3.1;
    weight *= 0.5;
  }
  return sum / total;
}

/** Distance to the nearest random point, and that cell's own random number. */
export function cells(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let best = 9, second = 9, id = 0;
  for (let i = -1; i < 2; i++)
    for (let j = -1; j < 2; j++)
      for (let k = -1; k < 2; k++) {
        const a = xi + i, b = yi + j, c = zi + k;
        const dx = a + hash(a, b, c) - x;
        const dy = b + hash(a + 57, b, c) - y;
        const dz = c + hash(a, b + 91, c) - z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) {
          second = best;
          best = d;
          id = hash(a, b, c + 33);
        } else if (d < second) second = d;
      }
  return [Math.sqrt(best), id, Math.sqrt(second)];
}

/** A smooth curve through points, travelled at even speed. Repeat a point to make a corner. */
export function curve(points, closed = false) {
  const n = points.length;
  const dims = points[0].length;
  const at = (i) => (closed ? points[(i + n) % n] : points[clamp(i, 0, n - 1)]);
  const segments = closed ? n : n - 1;
  const raw = (t) => {
    const s = clamp(t) * segments;
    const i = Math.min(Math.floor(s), segments - 1);
    const f = s - i;
    const out = [];
    for (let d = 0; d < dims; d++) {
      const a = at(i - 1)[d], b = at(i)[d], c = at(i + 1)[d], e = at(i + 2)[d];
      out.push(
        b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a))),
      );
    }
    return out;
  };
  const samples = segments * 24;
  const table = [raw(0)];
  const length = [0];
  for (let i = 1; i <= samples; i++) {
    table.push(raw(i / samples));
    length.push(length[i - 1] + Math.hypot(...table[i].map((x, d) => x - table[i - 1][d])));
  }
  const total = length[samples];
  const fn = (t) => {
    const want = clamp(t) * total;
    let lo = 0, hi = samples;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (length[mid] <= want) lo = mid;
      else hi = mid;
    }
    const f = (want - length[lo]) / (length[hi] - length[lo] || 1);
    return table[lo].map((x, d) => mix(x, table[hi][d], f));
  };
  fn.total = total;
  return fn;
}
