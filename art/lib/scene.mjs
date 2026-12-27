/** Turns meshes into one SVG: a camera, hidden-surface removal and one small shaded path per facet. */
import { add, cross, dot, hash, mul, norm, sub } from "./math.mjs";
import { hex, lin, scale } from "./colour.mjs";
import { fillTriangle, Studio } from "./light.mjs";

const SLICES = 200;
const IDENTITY = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
const apply = ({ m, t }, p) => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + t[0],
  m[3] * p[0] + m[4] * p[1] + m[5] * p[2] + t[1],
  m[6] * p[0] + m[7] * p[1] + m[8] * p[2] + t[2],
];
const multiply = (a, b) => {
  const m = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      m.push(a.m[r * 3] * b.m[c] + a.m[r * 3 + 1] * b.m[c + 3] + a.m[r * 3 + 2] * b.m[c + 6]);
  return { m, t: apply(a, b.t) };
};

/** A surface `f(u, v)` in its own space, with the material that covers it. */
export const surface = (f, mat, options = {}) => ({ f, mat, x: IDENTITY, coarse: [40, 40], ...options });

/** Rotates (degrees, x then y then z), scales and moves a group of meshes. */
export function place(meshes, { rx = 0, ry = 0, rz = 0, s = 1, at = [0, 0, 0] } = {}) {
  const [a, b, c] = [rx, ry, rz].map((d) => (d * Math.PI) / 180);
  const X = { m: [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)], t: [0, 0, 0] };
  const Y = { m: [Math.cos(b), 0, Math.sin(b), 0, 1, 0, -Math.sin(b), 0, Math.cos(b)], t: [0, 0, 0] };
  const Z = { m: [Math.cos(c), -Math.sin(c), 0, Math.sin(c), Math.cos(c), 0, 0, 0, 1], t: [0, 0, 0] };
  const S = { m: [s, 0, 0, 0, s, 0, 0, 0, s], t: at };
  const x = multiply(S, multiply(Z, multiply(Y, X)));
  return [meshes].flat(9).map((mesh) => ({ ...mesh, x: multiply(x, mesh.x) }));
}

class Camera {
  constructor({ pitch = 22, look, span, fov = 22 }, w, h) {
    const p = (pitch * Math.PI) / 180;
    this.w = w;
    this.h = h;
    this.up = [0, Math.cos(p), -Math.sin(p)];
    this.fwd = [0, -Math.sin(p), -Math.cos(p)];
    this.focal = h / 2 / Math.tan((fov * Math.PI) / 360);
    this.set(look ?? [0, 0, 0], span ? (this.focal * span) / w : 100);
  }
  set(target, dist) {
    this.target = target;
    this.dist = dist;
    this.eye = add(target, mul(this.fwd, -dist));
  }
  project(p) {
    const d = sub(p, this.eye);
    const z = dot(d, this.fwd);
    return [this.w / 2 + (this.focal * d[0]) / z, this.h / 2 - (this.focal * dot(d, this.up)) / z, z];
  }
  ray(x, y) {
    const a = (x - this.w / 2) / this.focal, b = (this.h / 2 - y) / this.focal;
    return norm([a + this.fwd[0], b * this.up[1] + this.fwd[1], b * this.up[2] + this.fwd[2]]);
  }
  /** Moves the camera until the points fill the wanted share of the frame. */
  fit(points, { fill = 0.7, fillWidth = fill + 0.06, centre = [0.5, 0.5] }) {
    const middle = mul(points.reduce(add, [0, 0, 0]), 1 / points.length);
    this.set(middle, Math.max(...points.map((p) => Math.hypot(...sub(p, middle)))) * 6);
    for (let i = 0; i < 14; i++) {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of points) {
        const [x, y] = this.project(p);
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      const k = this.dist / this.focal;
      const dx = ((x0 + x1) / 2 - centre[0] * this.w) * k;
      const dy = ((y0 + y1) / 2 - centre[1] * this.h) * k;
      const size = Math.max((x1 - x0) / (this.w * fillWidth), (y1 - y0) / (this.h * fill));
      this.set(add(this.target, add([dx, 0, 0], mul(this.up, -dy))), this.dist * size);
    }
  }
}

/** Evaluates a mesh over part of its surface; returns world and own-space positions. */
function sample(mesh, nu, nv, [u0, u1, v0, v1] = [0, 1, 0, 1]) {
  const n = nu * nv;
  const own = Array.from({ length: n });
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++)
      own[j * nu + i] = mesh.f(u0 + ((u1 - u0) * i) / (nu - 1), v0 + ((v1 - v0) * j) / (nv - 1));
  if (mesh.mat.bump) {
    const flat = own.slice();
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = flat[j * nu + Math.min(i + 1, nu - 1)], b = flat[j * nu + Math.max(i - 1, 0)];
        const c = flat[Math.min(j + 1, nv - 1) * nu + i], d = flat[Math.max(j - 1, 0) * nu + i];
        const p = flat[j * nu + i];
        let across = sub(a, b);
        // At a pole the whole row is one point, so the next row gives the direction.
        if (Math.hypot(...across) < 1e-9) {
          const row = (j ? j - 1 : 1) * nu;
          across = sub(flat[row + Math.min(i + 1, nu - 1)], flat[row + Math.max(i - 1, 0)]);
        }
        const q = mul(norm(cross(across, sub(c, d))), mesh.flip ? -1 : 1);
        const u = u0 + ((u1 - u0) * i) / (nu - 1), v = v0 + ((v1 - v0) * j) / (nv - 1);
        own[j * nu + i] = add(p, mul(q, mesh.mat.bump(p, u, v)));
      }
  }
  return { own, world: own.map((p) => apply(mesh.x, p)) };
}

/** Splits only the visible part of a mesh, into facets a few pixels wide. */
function tessellate(mesh, coarse, camera, facet) {
  const [cu, cv] = mesh.coarse;
  const s = coarse.world.map((p) => camera.project(p));
  let i0 = 1e9, i1 = -1, j0 = 1e9, j1 = -1, lu = 0, lv = 0;
  const across = new Float64Array(cv), along = new Float64Array(cu);
  for (let j = 0; j < cv - 1; j++)
    for (let i = 0; i < cu - 1; i++) {
      const q = [s[j * cu + i], s[j * cu + i + 1], s[(j + 1) * cu + i], s[(j + 1) * cu + i + 1]];
      const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
      const pad = 12;
      if (Math.max(...xs) < -pad || Math.min(...xs) > camera.w + pad) continue;
      if (Math.max(...ys) < -pad || Math.min(...ys) > camera.h + pad) continue;
      i0 = Math.min(i0, i);
      i1 = Math.max(i1, i + 1);
      j0 = Math.min(j0, j);
      j1 = Math.max(j1, j + 1);
      across[j] += Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]);
      along[i] += Math.hypot(q[2][0] - q[0][0], q[2][1] - q[0][1]);
    }
  if (i1 < 0) return null;
  lu = Math.max(...across);
  lv = Math.max(...along);
  const range = [i0 / (cu - 1), i1 / (cu - 1), j0 / (cv - 1), j1 / (cv - 1)];
  const nu = Math.round(Math.min(1500, Math.max(mesh.min?.[0] ?? 6, lu / facet))) + 1;
  const nv = Math.round(Math.min(1800, Math.max(mesh.min?.[1] ?? 6, lv / facet))) + 1;
  return { ...sample(mesh, nu, nv, range), nu, nv, range };
}

/** 1 when the facet normals of a solid point outwards, -1 when they point in. */
function outward({ world }, [cu, cv]) {
  const middle = mul(world.reduce(add, [0, 0, 0]), 1 / world.length);
  let sum = 0;
  for (let j = 0; j < cv - 1; j++)
    for (let i = 0; i < cu - 1; i++) {
      const a = world[j * cu + i], b = world[j * cu + i + 1], c = world[(j + 1) * cu + i], d = world[(j + 1) * cu + i + 1];
      sum += dot(cross(sub(d, a), sub(c, b)), sub(a, middle));
    }
  return Math.sign(sum);
}

/** One facet as a path, wound one way and grown a little so that neighbours leave no crack. */
function outline(a, b, c, d, x, y) {
  const area = (d[0] - a[0]) * (c[1] - b[1]) - (d[1] - a[1]) * (c[0] - b[0]);
  const grow = (p) => {
    const dx = p[0] - x, dy = p[1] - y, k = 1 + 0.35 / (Math.hypot(dx, dy) + 0.01);
    return `${Math.round((x + dx * k) * 10) / 10} ${Math.round((y + dy * k) * 10) / 10}`;
  };
  const [p, q] = area > 0 ? [b, c] : [c, b];
  return `M${grow(a)}L${grow(p)} ${grow(d)} ${grow(q)}z`;
}

/**
 * Draws a still life. `camera` is `{ pitch }` fitted to the objects, or `{ pitch, look, span }` for
 * a close-up; `over` adds SVG on top, given a function from a point to pixels.
 */
export function render({
  w = 1200, h = 1500, backdrop, meshes, camera: view, points, frame, facet = 3, over, key, pool = 1,
}) {
  meshes = [meshes].flat(9);
  const paper = lin(backdrop);
  const camera = new Camera(view, w, h);
  const coarse = meshes.map((m) => sample(m, ...m.coarse));
  if (!view.look) {
    const fitted = coarse.filter((_, i) => !meshes[i].loose).flatMap((c) => c.world);
    camera.fit(fitted, frame ?? {});
  }

  const triangles = [];
  let centre = [0, 0, 0], count = 0;
  meshes.forEach((m, k) => {
    const [cu, cv] = m.coarse;
    const p = coarse[k].world;
    for (const q of p) centre = add(centre, q);
    count += p.length;
    if (m.mat.alpha || m.noShadow) return;
    for (let j = 0; j < cv - 1; j++)
      for (let i = 0; i < cu - 1; i++) {
        const a = p[j * cu + i], b = p[j * cu + i + 1], c = p[(j + 1) * cu + i], d = p[(j + 1) * cu + i + 1];
        triangles.push(...a, ...b, ...c, ...b, ...d, ...c);
      }
  });
  centre = mul(centre, 1 / count);
  let radius = 0;
  for (const c of coarse) for (const q of c.world) radius = Math.max(radius, Math.hypot(...sub(q, centre)));
  const studio = new Studio({
    flat: (view.pitch ?? 22) > 60, triangles: Float32Array.from(triangles), centre, radius: radius * 1.02, paper, points, key,
  });

  const zbuf = new Float32Array(w * h).fill(1e9);
  const facets = [];
  const parts = meshes.map((m, k) => {
    const g = tessellate(m, coarse[k], camera, m.facet ?? facet);
    if (!g) return null;
    g.s = g.world.map((p) => camera.project(p));
    if (!m.mat.alpha)
      for (let j = 0; j < g.nv - 1; j++)
        for (let i = 0; i < g.nu - 1; i++) {
          const a = g.s[j * g.nu + i], b = g.s[j * g.nu + i + 1];
          const c = g.s[(j + 1) * g.nu + i], d = g.s[(j + 1) * g.nu + i + 1];
          const put = (o, z) => {
            if (z < zbuf[o]) zbuf[o] = z;
          };
          fillTriangle([a[0], b[0], c[0]], [a[1], b[1], c[1]], [a[2], b[2], c[2]], w, h, put);
          fillTriangle([b[0], d[0], c[0]], [b[1], d[1], c[1]], [b[2], d[2], c[2]], w, h, put);
        }
    return g;
  });

  const slack = radius * 0.002;
  const hidden = (x, y, z) => {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 1 || y < 1 || x > w - 2 || y > h - 2) return x < -8 || y < -8 || x > w + 8 || y > h + 8;
    let far = 0;
    for (let j = -1; j < 2; j++)
      for (let i = -1; i < 2; i++) far = Math.max(far, zbuf[(y + j) * w + x + i]);
    return z > far + slack;
  };

  parts.forEach((g, k) => {
    if (!g) return;
    const m = meshes[k];
    const { nu, nv, s, world, own, range } = g;
    const facing = m.solid ? outward(coarse[k], m.coarse) : 0;
    for (let j = 0; j < nv - 1; j++)
      for (let i = 0; i < nu - 1; i++) {
        const ia = j * nu + i, ib = ia + 1, ic = ia + nu, id = ic + 1;
        const a = s[ia], b = s[ib], c = s[ic], d = s[id];
        const x = (a[0] + b[0] + c[0] + d[0]) / 4, y = (a[1] + b[1] + c[1] + d[1]) / 4;
        const z = (a[2] + b[2] + c[2] + d[2]) / 4;
        // A facet that shows only in part is kept: nearer ones are painted over it and trim it cleanly.
        if (hidden(x, y, z) && hidden(...a) && hidden(...b) && hidden(...c) && hidden(...d)) continue;
        const p = mul(add(add(world[ia], world[ib]), add(world[ic], world[id])), 0.25);
        const look = norm(sub(p, camera.eye));
        let n = norm(cross(sub(world[id], world[ia]), sub(world[ic], world[ib])));
        const away = dot(n, look);
        if (facing * away > 0) continue;
        if (away > 0) n = mul(n, -1);
        const q = mul(add(add(own[ia], own[ib]), add(own[ic], own[id])), 0.25);
        const u = range[0] + ((range[1] - range[0]) * (i + 0.5)) / (nu - 1);
        const v = range[2] + ((range[3] - range[2]) * (j + 0.5)) / (nv - 1);
        const mat = m.mat.at ? m.mat.at(q, u, v) : m.mat;
        const albedo = mat.colour(q, u, v);
        let rgb = studio.shade(mat, albedo, p, n, look);
        if (mat.glow) rgb = add(rgb, mat.glow(q, u, v));
        const alpha = mat.alpha ? mat.alpha(q, u, v, Math.abs(dot(n, look))) : 1;
        const d2 = alpha < 1 ? `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)} ${d[0].toFixed(1)} ${d[1].toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}z` : outline(a, b, c, d, x, y);
        facets.push({ z: z - (m.front ?? 0), fill: hex(rgb), alpha, d: d2 });
      }
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    paperSvg({ w, h, paper, pool }),
    groundShadow(studio, camera, paper),
    `<g shape-rendering="crispEdges">${paint(facets)}</g>`,
    over ? over((p) => camera.project(p), camera) : "",
    "</svg>",
  ].join("");
}

/**
 * Paints far to near. Hidden facets are already gone, so inside a thin slice of depth the order does
 * not matter and facets of one colour can share a path, which rasterises many times faster.
 */
function paint(facets) {
  const depths = facets.map((f) => f.z);
  const far = depths.reduce((a, b) => Math.max(a, b), 0), near = depths.reduce((a, b) => Math.min(a, b), 1e9);
  const slices = Array.from({ length: SLICES }, () => ({ solid: new Map(), clear: [] }));
  for (const f of facets) {
    const slice = slices[Math.min(SLICES - 1, Math.floor((SLICES * (far - f.z)) / (far - near + 1e-6)))];
    if (f.alpha < 1) slice.clear.push(f);
    else if (slice.solid.has(f.fill)) slice.solid.get(f.fill).push(f.d);
    else slice.solid.set(f.fill, [f.d]);
  }
  return slices
    .map(({ solid, clear }) =>
      [...solid].map(([fill, d]) => `<path fill="${fill}" d="${d.join("")}"/>`).join("") +
      clear.sort((a, b) => b.z - a.z).map((f) => `<path fill="${f.fill}" fill-opacity="${f.alpha.toFixed(2)}" d="${f.d}"/>`).join(""),
    )
    .join("");
}

/** Seamless paper: a pool of light at upper left that falls away to lower right. */
function paperSvg({ w, h, paper, pool }) {
  const c = (k) => hex(scale(paper, 1 + (k - 1) * pool));
  return (
    `<radialGradient id="pool" gradientUnits="userSpaceOnUse" cx="${w * 0.3}" cy="${h * 0.24}" r="${Math.hypot(w, h) * 0.82}">` +
    `<stop offset="0" stop-color="${c(1.13)}"/><stop offset="0.45" stop-color="${c(0.99)}"/><stop offset="1" stop-color="${c(0.72)}"/></radialGradient>` +
    `<rect width="${w}" height="${h}" fill="url(#pool)"/>`
  );
}

/** The shadow is measured on the ground cell by cell, so it is dark at the contact and soft further out. */
function groundShadow(studio, camera, paper) {
  const cell = 4, block = 32;
  const tint = hex(paper.map((c) => c * (0.1 + 0.2 * c)));
  const depth = (x, y) => {
    const r = camera.ray(x, y);
    if (r[1] > -0.01) return 0;
    const p = add(camera.eye, mul(r, -camera.eye[1] / r[1]));
    const e = studio.at(p, [0, 1, 0]);
    return Math.max(0, 1 - e.key - e.dome);
  };
  const levels = Array.from({ length: 61 }, () => []);
  for (let by = -block; by < camera.h + block; by += block)
    for (let bx = -block; bx < camera.w + block; bx += block) {
      const probes = [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]];
      if (Math.max(...probes.map(([i, j]) => depth(bx + i * block, by + j * block))) < 0.004) continue;
      for (let y = by; y < by + block; y += cell)
        for (let x = bx; x < bx + block; x += cell) {
          const d = depth(x + cell / 2, y + cell / 2) + (hash(x, y) - 0.5) / 60;
          levels[Math.max(0, Math.round(d * 60))].push(`M${x} ${y}h${cell}v${cell}h-${cell}z`);
        }
    }
  // One path per tone: thousands of separate see-through paths are very slow to rasterise.
  const out = levels.map((d, i) =>
    i && d.length ? `<path fill-opacity="${((i / 60) * 0.94).toFixed(3)}" d="${d.join("")}"/>` : "",
  );
  return (
    `<filter id="soft" filterUnits="userSpaceOnUse" x="0" y="0" width="${camera.w}" height="${camera.h}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3"/></filter>` +
    `<g filter="url(#soft)" fill="${tint}" shape-rendering="crispEdges">${out.join("")}</g>`
  );
}
