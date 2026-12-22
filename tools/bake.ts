/**
 * Cuts the chicken's fields into triangles, sets out the rows of dots on its skin and paints the studio it is lit by.
 * `npm run bake` writes public/chicken.bin and public/studio.hdr; src/model.ts reads the first.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { ANKLE, legX, legZ, PARTS, torsoCentre, type Field, type Part } from "./shape.ts";

const { abs, atan2, cos, exp, floor, hypot, max, min, PI, sin } = Math;
const started = performance.now();

let seed = 7;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const normalOf = (f: Field, x: number, y: number, z: number, e = 0.012) => {
  const nx = f(x + e, y, z) - f(x - e, y, z);
  const ny = f(x, y + e, z) - f(x, y - e, z);
  const nz = f(x, y, z + e) - f(x, y, z - e);
  const l = hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l, l / (2 * e)] as const;
};
const settle = (f: Field, p: number[]) => {
  for (let i = 0; i < 3; i++) {
    const [nx, ny, nz, slope] = normalOf(f, p[0], p[1], p[2]);
    const d = f(p[0], p[1], p[2]) / max(slope, 0.4);
    p[0] -= nx * d;
    p[1] -= ny * d;
    p[2] -= nz * d;
  }
};

/** How far a point is outside the box a part lies in; its field is worth working out only when that is near. */
const outside = ({ min: a, max: b }: Part, x: number, y: number, z: number) =>
  max(a[0] - x, x - b[0], a[1] - y, y - b[1], a[2] - z, z - b[2]);
const everything = (x: number, y: number, z: number, d: number) => {
  for (const part of PARTS) if (outside(part, x, y, z) < d) d = min(d, part.field(x, y, z));
  return d;
};

/** How open the surface is to the light, from 0 in a crease to 1. */
const openness = (p: ArrayLike<number>, n: ArrayLike<number>) => {
  let shut = 0;
  let weight = 1;
  for (let i = 1; i <= 5; i++) {
    const h = 0.03 + 0.13 * i;
    shut += weight * (h - everything(p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h, h));
    weight *= 0.72;
  }
  return min(max(1 - 1.15 * shut, 0), 1);
};
/** How thin the shape is behind the surface, from 0 to 1 where light shines through. */
const thinness = (p: ArrayLike<number>, n: ArrayLike<number>) => {
  const h = 0.32;
  const d = -everything(p[0] - n[0] * h, p[1] - n[1] * h, p[2] - n[2] * h, 0);
  return min(max(1 - d / h, 0), 1);
};

/** Naive surface nets: one vertex in every cell the surface crosses, then moved onto it exactly. */
function net({ field, cell, min: lo, max: hi }: Part) {
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1;
  const ny = Math.ceil((hi[1] - lo[1]) / cell) + 1;
  const nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const grid = new Float32Array(nx * ny * nz);
  // blocks of the grid far from the surface only need to know which side of it they are on
  const B = 6;
  for (let kb = 0; kb < nz; kb += B)
    for (let jb = 0; jb < ny; jb += B)
      for (let ib = 0; ib < nx; ib += B) {
        const h = (B - 1) / 2;
        const middle = field(lo[0] + (ib + h) * cell, lo[1] + (jb + h) * cell, lo[2] + (kb + h) * cell);
        const far = abs(middle) > B * cell * 1.6;
        for (let k = kb; k < min(kb + B, nz); k++)
          for (let j = jb; j < min(jb + B, ny); j++)
            for (let i = ib; i < min(ib + B, nx); i++)
              grid[at(i, j, k)] = far ? middle : field(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
      }

  const slot = new Int32Array(grid.length).fill(-1);
  const points: number[][] = [];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let count = 0;
        for (let axis = 0; axis < 3; axis++)
          for (let c = 0; c < 4; c++) {
            const o = [0, 0, 0];
            o[(axis + 1) % 3] = c & 1;
            o[(axis + 2) % 3] = c >> 1;
            const e = [...o];
            e[axis] = 1;
            const a = grid[at(i + o[0], j + o[1], k + o[2])];
            const b = grid[at(i + e[0], j + e[1], k + e[2])];
            if (a < 0 === b < 0) continue;
            o[axis] = a / (a - b);
            sx += o[0];
            sy += o[1];
            sz += o[2];
            count++;
          }
        if (!count) continue;
        const p = [lo[0] + (i + sx / count) * cell, lo[1] + (j + sy / count) * cell, lo[2] + (k + sz / count) * cell];
        const q = [...p];
        settle(field, q);
        slot[at(i, j, k)] = points.length;
        points.push(hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < cell ? q : p);
      }

  const triangles: number[] = [];
  const step = [1, nx, nx * ny];
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const v = at(i, j, k);
        for (let axis = 0; axis < 3; axis++) {
          const inside = grid[v] < 0;
          if (inside === grid[v + step[axis]] < 0) continue;
          const u = step[(axis + 1) % 3];
          const w = step[(axis + 2) % 3];
          const [a, b, c, d] = [slot[v], slot[v - u], slot[v - u - w], slot[v - w]];
          if (min(a, b, c, d) < 0) continue;
          if (inside) triangles.push(a, b, c, a, c, d);
          else triangles.push(a, c, b, a, d, c);
        }
      }
  return { points, triangles };
}

const positions: number[] = [];
const normals: number[] = [];
const paint: number[] = [];
const indices: number[] = [];
for (const [number, part] of PARTS.entries()) {
  const { points, triangles } = net(part);
  // what another part hides is left out, but the eyes pop out and show more
  const buried = part.name === "eye" ? 0.24 : 0.07;
  const hidden = points.map((p) => PARTS.some((o) => o !== part && outside(o, p[0], p[1], p[2]) < 0 && o.field(p[0], p[1], p[2]) < -buried));
  const slot = new Int32Array(points.length).fill(-1);
  let kept = 0;
  for (let t = 0; t < triangles.length; t += 3) {
    const corners = [triangles[t], triangles[t + 1], triangles[t + 2]];
    if (corners.every((c) => hidden[c])) continue;
    kept++;
    for (const c of corners) {
      if (slot[c] < 0) {
        slot[c] = positions.length / 3;
        const p = points[c];
        const n = normalOf(part.field, p[0], p[1], p[2]);
        positions.push(...p);
        normals.push(n[0], n[1], n[2]);
        paint.push(number * 16, 255 * openness(p, n), 255 * thinness(p, n), 0);
      }
      indices.push(slot[c]);
    }
  }
  console.log(part.name, "triangles", kept);
}

// ---- dots ----
const pink = PARTS[0].field;
const others = PARTS.slice(1);
const dots: number[][] = [];
const near = new Map<string, number[][]>();
const key = (x: number, y: number, z: number) => `${floor(x * 3)},${floor(y * 3)},${floor(z * 3)}`;
const crowded = (p: number[], gap: number) => {
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (let k = -1; k <= 1; k++)
        for (const d of near.get(key(p[0] + i / 3, p[1] + j / 3, p[2] + k / 3)) ?? [])
          if (hypot(d[0] - p[0], d[1] - p[1], d[2] - p[2]) < gap) return true;
  return false;
};
/** The face, the hands and the parts with paint on them are smooth. */
const smooth = ([x, y, z]: number[]) =>
  (y > 12.3 && z > 0.5) ||
  (y > 11.4 && abs(x) < 0.7 && z > 0.72) ||
  (y < 7.1 && y > 6.3 && hypot(abs(x) - 0.66, y - 6.75, z - 0.86) < 0.42) ||
  others.some((o) => outside(o, x, y, z) < 0.105 && o.field(x, y, z) < 0.105);
function dot(p: number[], gap: number) {
  settle(pink, p);
  if (p[1] < ANKLE + 0.1 || smooth(p) || crowded(p, gap)) return;
  const n = normalOf(pink, p[0], p[1], p[2], 0.03);
  const open = openness(p, n);
  if (open < 0.72) return;
  const size = p[1] > 9.4 || p[1] < 3.6 ? 0.045 : 0.053;
  const d = [...p, n[0], n[1], n[2], size * (0.84 + 0.32 * random()), open];
  const k = key(p[0], p[1], p[2]);
  near.set(k, [...(near.get(k) ?? []), d]);
  dots.push(d);
}
/** One row round an upright axis, spaced evenly along the skin. */
function row(cx: number, y: number, cz: number, reach: number, gap: number, shift: number) {
  const ring: number[][] = [];
  for (let a = 0; a <= 360; a += 1.5) {
    const s = sin((a * PI) / 180);
    const c = cos((a * PI) / 180);
    let t = reach;
    for (let i = 0; i < 60 && t > 0; i++) {
      const d = pink(cx + s * t, y, cz + c * t);
      if (d < 0.002) break;
      t -= d * 0.8;
    }
    ring.push([cx + s * t, y, cz + c * t]);
  }
  let walked = 0;
  const lengths = ring.map((p, i) => (i ? (walked += hypot(p[0] - ring[i - 1][0], p[2] - ring[i - 1][2])) : 0));
  const count = Math.round(walked / gap);
  for (let i = 0, j = 0; i < count; i++) {
    const want = ((i + shift) / count) * walked;
    while (lengths[j + 1] < want) j++;
    const f = (want - lengths[j]) / max(lengths[j + 1] - lengths[j], 1e-6);
    const jog = () => (random() - 0.5) * 0.03;
    dot(
      [
        ring[j][0] + (ring[j + 1][0] - ring[j][0]) * f + jog(),
        y + jog(),
        ring[j][2] + (ring[j + 1][2] - ring[j][2]) * f + jog(),
      ],
      0.185,
    );
  }
}
const ROW = 0.222;
for (let y = 4.0, i = 0; y < 13.75; y += ROW, i++)
  row(0, y, y > 12 ? 0.36 : torsoCentre(y), 3.4, y > 9.4 ? 0.245 : 0.272, (i % 2) / 2 + 0.02);
for (const side of [-1, 1])
  for (let y = 4.0 - ROW, i = 1; y > ANKLE; y -= ROW, i++)
    row(side * legX(y), y, legZ(y), 1.06, 0.255, (i % 2) / 2 + 0.02);
// the crown, the seat and the tail lie flat to the rows, so their dots are strewn
for (let i = 0; i < indices.length; i += 3) {
  const v = indices[i] * 3;
  const p = [positions[v], positions[v + 1], positions[v + 2]];
  if (paint[(v / 3) * 4] === 0 && !crowded(p, 0.262)) dot(p, 0.262);
}
console.log("dots", dots.length);

// ---- file: a line of JSON, then the arrays it lists ----
const arrays = {
  positions: new Float32Array(positions),
  normals: new Int16Array(normals.map((n) => Math.round(n * 32767))),
  paint: new Uint8Array(paint),
  indices: new Uint32Array(indices),
  dots: new Float32Array(dots.flat()),
};
let offset = 0;
const layout = Object.entries(arrays).map(([name, data]) => {
  const entry = { name, type: data.constructor.name, offset, length: data.length };
  offset += Math.ceil(data.byteLength / 4) * 4;
  return entry;
});
let head = JSON.stringify(layout);
head = head.padEnd(Math.ceil((head.length + 1) / 4) * 4 - 1) + "\n";
const file = new Uint8Array(head.length + offset);
file.set(new TextEncoder().encode(head));
for (const { name, offset: at } of layout) {
  const data = arrays[name as keyof typeof arrays];
  file.set(new Uint8Array(data.buffer), head.length + at);
}
const out = new URL("../public/", import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL("chicken.bin", out), file);
console.log("vertices", positions.length / 3, "KB", (file.length / 1024) | 0);

// ---- studio: a warm lamp to the left, a tall cool window to the right, a white wall behind ----
const W = 256;
const H = 128;
const panel = (d: number[], c: number[], wide: number, tall: number, soft: number) => {
  const az = atan2(d[0], d[2]) - atan2(c[0], c[2]);
  const u = abs(atan2(sin(az), cos(az))) - wide;
  const v = abs(Math.asin(d[1]) - Math.asin(c[1])) - tall;
  const e = max(u, v);
  return 1 / (1 + exp(e / soft));
};
const studio = (d: number[]) => {
  const up = d[1] * 0.5 + 0.5;
  const rgb = [0.2 + 0.3 * up, 0.19 + 0.3 * up, 0.19 + 0.31 * up];
  const add = (amount: number, c: number[]) => c.forEach((v, i) => (rgb[i] += amount * v));
  add(11 * panel(d, [-0.8, 0.5, 0.38], 0.2, 0.3, 0.035), [1, 0.72, 0.42]);
  add(7.5 * panel(d, [0.95, 0.18, 0.05], 0.34, 0.62, 0.05), [0.86, 0.9, 1.08]);
  add(0.35 * panel(d, [-0.3, 0.1, -0.95], 0.8, 0.7, 0.12), [1, 0.98, 0.95]);
  add(2.2 * panel(d, [0.1, 0.93, 0.2], 1.2, 0.12, 0.05), [1, 0.96, 0.9]);
  return rgb;
};
const pixels = new Uint8Array(W * H * 4);
for (let j = 0; j < H; j++)
  for (let i = 0; i < W; i++) {
    const a = ((i + 0.5) / W - 0.5) * 2 * PI;
    const b = (0.5 - (j + 0.5) / H) * PI;
    const rgb = studio([cos(b) * cos(a), sin(b), cos(b) * sin(a)]);
    const e = Math.ceil(Math.log2(max(...rgb)));
    const o = (j * W + i) * 4;
    for (let c = 0; c < 3; c++) pixels[o + c] = min(255, floor((rgb[c] / 2 ** e) * 256));
    pixels[o + 3] = e + 128;
  }
writeFileSync(
  new URL("studio.hdr", out),
  Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${H} +X ${W}\n`), pixels]),
);
console.log("seconds", ((performance.now() - started) / 1000).toFixed(1));
