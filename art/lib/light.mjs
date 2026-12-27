/** The studio: one large softbox at upper left, a pale dome, and light bounced off the paper. */
import { add, clamp, cross, dot, mul, norm, step } from "./math.mjs";
import { blend } from "./colour.mjs";

const KEY = { standing: norm([-0.62, 0.68, 0.46]), flat: norm([-0.55, 0.74, -0.42]) };
const KEY_SAMPLES = 22;
const DOME_SAMPLES = 30;
const MAP = 420;

const basis = (d) => {
  const a = norm(cross(Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], d));
  return [a, cross(d, a)];
};

/** A depth picture of the scene seen from one light direction. */
class ShadowMap {
  constructor(d, triangles, centre, radius) {
    this.d = d;
    [this.a, this.b] = basis(d);
    this.k = MAP / (2 * radius);
    this.oa = MAP / 2 - dot(centre, this.a) * this.k;
    this.ob = MAP / 2 - dot(centre, this.b) * this.k;
    this.depth = new Float32Array(MAP * MAP).fill(-1e9);
    const n = triangles.length / 9;
    const { a, b, k, oa, ob, depth } = this;
    const x = [0, 0, 0], y = [0, 0, 0], z = [0, 0, 0];
    for (let t = 0; t < n; t++) {
      for (let c = 0; c < 3; c++) {
        const o = t * 9 + c * 3;
        const px = triangles[o], py = triangles[o + 1], pz = triangles[o + 2];
        x[c] = (px * a[0] + py * a[1] + pz * a[2]) * k + oa;
        y[c] = (px * b[0] + py * b[1] + pz * b[2]) * k + ob;
        z[c] = px * d[0] + py * d[1] + pz * d[2];
      }
      fillTriangle(x, y, z, MAP, MAP, (i, w) => {
        if (w > depth[i]) depth[i] = w;
      });
    }
  }
  /** 1 when the point sees the light, 0 when something is in the way. */
  sees(px, py, pz, bias) {
    const { a, b, d, k, depth } = this;
    const x = (px * a[0] + py * a[1] + pz * a[2]) * k + this.oa - 0.5;
    const y = (px * b[0] + py * b[1] + pz * b[2]) * k + this.ob - 0.5;
    const xi = Math.floor(x), yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= MAP - 1 || yi >= MAP - 1) return 1;
    const z = px * d[0] + py * d[1] + pz * d[2] + bias;
    const i = yi * MAP + xi;
    const fx = x - xi, fy = y - yi;
    return (
      (depth[i] > z ? 0 : (1 - fx) * (1 - fy)) +
      (depth[i + 1] > z ? 0 : fx * (1 - fy)) +
      (depth[i + MAP] > z ? 0 : (1 - fx) * fy) +
      (depth[i + MAP + 1] > z ? 0 : fx * fy)
    );
  }
}

export function fillTriangle(x, y, z, w, h, put) {
  const area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
  if (!area) return;
  const x0 = Math.max(0, Math.floor(Math.min(x[0], x[1], x[2])));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(x[0], x[1], x[2])));
  const y0 = Math.max(0, Math.floor(Math.min(y[0], y[1], y[2])));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(y[0], y[1], y[2])));
  for (let j = y0; j <= y1; j++)
    for (let i = x0; i <= x1; i++) {
      const px = i + 0.5, py = j + 0.5;
      const b = ((px - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (py - y[0])) / area;
      const c = ((x[1] - x[0]) * (py - y[0]) - (px - x[0]) * (y[1] - y[0])) / area;
      if (b < -0.001 || c < -0.001 || b + c > 1.001) continue;
      put(j * w + i, z[0] + b * (z[1] - z[0]) + c * (z[2] - z[0]));
    }
}

export class Studio {
  constructor({ flat, triangles, centre, radius, paper, points = [], key = 1 }) {
    this.l = flat ? KEY.flat : KEY.standing;
    this.paper = paper;
    this.points = points;
    this.texel = (2 * radius) / MAP;
    [this.la, this.lb] = basis(this.l);
    const map = (d) => new ShadowMap(d, triangles, centre, radius);
    this.keys = Array.from({ length: KEY_SAMPLES }, (_, i) => {
      const r = 0.2 * Math.sqrt((i + 0.5) / KEY_SAMPLES), t = i * 2.39996;
      return map(
        norm(add(this.l, add(mul(this.la, r * Math.cos(t)), mul(this.lb, r * Math.sin(t))))),
      );
    });
    this.dome = Array.from({ length: DOME_SAMPLES }, (_, i) => {
      const y = 0.06 + (0.94 * (i + 0.5)) / DOME_SAMPLES, t = i * 2.39996;
      const s = Math.sqrt(1 - y * y);
      return map([s * Math.cos(t), y, s * Math.sin(t)]);
    });
    this.sky = this.dome.map((m) => 0.55 + 0.75 * Math.max(0, dot(m.d, this.l)));
    const up = this.gather([0, 1, 0], () => 1, 0);
    this.keyGain = (0.66 * key) / up.key;
    this.domeGain = (1 - 0.66 * key) / up.dome;
  }

  gather(n, sees, wrap) {
    let key = 0, dome = 0, open = 0, total = 0;
    for (const m of this.keys) {
      const c = (dot(n, m.d) + wrap) / (1 + wrap);
      if (c > 0) key += c * sees(m);
    }
    for (let i = 0; i < this.dome.length; i++) {
      const m = this.dome[i];
      const c = (dot(n, m.d) + wrap) / (1 + wrap);
      if (c <= 0) continue;
      const s = sees(m);
      dome += c * s * this.sky[i];
      open += c * s;
      total += c;
    }
    return { key, dome, open: total ? open / total : 0.5 };
  }

  /** How much light reaches a point; an open, level surface gets 1. */
  at(p, n, wrap = 0) {
    const off = this.texel * 1.6;
    const x = p[0] + n[0] * off, y = p[1] + n[1] * off, z = p[2] + n[2] * off;
    const g = this.gather(n, (m) => m.sees(x, y, z, -this.texel * -1.2), wrap);
    return { key: g.key * this.keyGain, dome: g.dome * this.domeGain, open: g.open };
  }

  /** What a mirror sees in a direction: softbox, strip light, dark room and coloured paper. */
  reflect(r, rough, metal) {
    const soft = 0.03 + rough * 0.7;
    const front = dot(r, this.l);
    const box = (a, b, w, h) =>
      step(w + soft, w - soft, Math.abs(a)) * step(h + soft, h - soft, Math.abs(b));
    const key =
      front > 0 ? box(dot(r, this.la), dot(r, this.lb), 0.36, 0.42) * (2.6 / (1 + rough * 5)) : 0;
    const strip = box(r[0] - 0.86, r[1] - 0.25, 0.12, 0.5) * (0.8 / (1 + rough * 2));
    const sky = 0.16 + 0.5 * step(-0.1, 1, r[1]);
    const ground = step(0.12 + soft, -0.12 - soft, r[1]);
    const room = blend([sky, sky, sky * 1.03], this.paper.map((c) => (metal ? c * 0.34 + 0.09 : c * 0.72 + 0.05)), ground);
    return room.map((c) => c + key + strip);
  }

  shade(m, albedo, p, n, view) {
    const e = this.at(p, n, m.wrap ?? 0.12);
    const direct = e.key + e.dome;
    const up = clamp(0.5 - 0.5 * n[1]);
    const bounce = 0.5 * up * (0.35 + 0.65 * e.open);
    const cos = clamp(-dot(n, view));
    const r = add(view, mul(n, 2 * cos));
    const fresnel = (1 - cos) ** 5;
    const env = this.reflect(r, m.rough, m.metal);
    const seen = 0.25 + 0.75 * e.open;
    const sheen = m.sheen ? m.sheen * (1 - cos) ** 3 * (0.3 + direct) : 0;
    const out = [0, 0, 0];
    let lamp = [0, 0, 0];
    for (const q of this.points) {
      const d = [q.at[0] - p[0], q.at[1] - p[1], q.at[2] - p[2]];
      const l2 = dot(d, d);
      const c = clamp(dot(d, n) / Math.sqrt(l2) + 0.35, 0, 1.35) / 1.35;
      const fall = (c * q.power) / (l2 + q.soft);
      lamp = add(lamp, mul(q.colour, fall));
    }
    for (let i = 0; i < 3; i++) {
      const diffuse = albedo[i] * (direct + bounce * this.paper[i] + lamp[i]);
      const f0 = m.metal ? albedo[i] : (m.spec ?? 0.04);
      const f = f0 + (1 - f0) * fresnel * (1 - m.rough) ** 1.5;
      const mirror = env[i] * f * seen;
      out[i] = 1.12 * ((m.metal ? diffuse * 0.12 : diffuse * (1 - f)) + mirror + sheen * albedo[i]);
    }
    return out;
  }
}
