/**
 * The chicken as distance fields, measured off the video: y runs 0 at the soles to 14 at the crown, +z is where it
 * faces and +x is its left. Each part is painted one colour, so each is a field of its own.
 */
export type Field = (x: number, y: number, z: number) => number;
type P = readonly [number, number, number];

const { abs, cos, floor, hypot, max, min, sin, sqrt } = Math;
const clamp = (v: number, lo: number, hi: number) => min(max(v, lo), hi);

/** Joins two shapes with a fillet `k` wide. */
const smin = (a: number, b: number, k: number) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - (h * h * k) / 4;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

const ellipsoid = (c: P, r: P): Field => (x, y, z) => {
  const px = (x - c[0]) / r[0];
  const py = (y - c[1]) / r[1];
  const pz = (z - c[2]) / r[2];
  const k0 = hypot(px, py, pz);
  const k1 = hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 < 1e-6 ? -min(...r) : (k0 * (k0 - 1)) / k1;
};

/** A cone between two balls. */
const limb = (a: P, b: P, r1: number, r2: number): Field => {
  const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = bx * bx + by * by + bz * bz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (x, y, z) => {
    const px = x - a[0];
    const py = y - a[1];
    const pz = z - a[2];
    const q = px * bx + py * by + pz * bz;
    const w = q - l2;
    const cx = px * l2 - bx * q;
    const cy = py * l2 - by * q;
    const cz = pz * l2 - bz * q;
    const x2 = cx * cx + cy * cy + cz * cz;
    const y2 = q * q * l2;
    const z2 = w * w * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(w) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(q) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
    return (sqrt(x2 * a2 * il2) + q * rr) * il2 - r1;
  };
};

/** A limb that runs smoothly through `[x, y, z, radius]` points. */
const chain = (points: readonly (readonly [number, number, number, number])[]): Field => {
  const at = (i: number) => points[clamp(i, 0, points.length - 1)];
  const steps = 5;
  const along = Array.from({ length: (points.length - 1) * steps + 1 }, (_, s) => {
    const i = min(floor(s / steps), points.length - 2);
    const t = s / steps - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return [0, 1, 2, 3].map(
      (k) =>
        b[k] +
        (t / 2) * (c[k] - a[k] + t * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k] + t * (3 * (b[k] - c[k]) + d[k] - a[k]))),
    );
  });
  const parts = along.slice(1).map(([x, y, z, r], i) => limb([along[i][0], along[i][1], along[i][2]], [x, y, z], along[i][3], r));
  return (x, y, z) => {
    let d = parts[0](x, y, z);
    for (let i = 1; i < parts.length; i++) d = min(d, parts[i](x, y, z));
    return d;
  };
};

const union = (k: number, ...fields: Field[]): Field => (x, y, z) => {
  let d = fields[0](x, y, z);
  for (let i = 1; i < fields.length; i++) d = smin(d, fields[i](x, y, z), k);
  return d;
};

/** The same on both sides. */
const mirror = (f: Field): Field => (x, y, z) => f(abs(x), y, z);

/** A curve through measured points that never overshoots them (Fritsch and Carlson). */
function curve(xs: number[], ys: number[]) {
  const n = xs.length;
  const d = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
  const m = xs.map((_, i) => {
    if (i === 0) return d[0];
    if (i === n - 1) return d[n - 2];
    return d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  });
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (3 * t2 - 2 * t3) * ys[i + 1] +
      (t3 - t2) * h * m[i + 1]
    );
  };
}
const column = (rows: number[][], i: number) =>
  curve(
    rows.map((r) => r[0]),
    rows.map((r) => r[i]),
  );

const oval = (x: number, z: number, rx: number, rz: number) => {
  const k0 = hypot(x / rx, z / rz);
  const k1 = hypot(x / (rx * rx), z / (rz * rz));
  return k1 < 1e-6 ? -min(rx, rz) : (k0 * (k0 - 1)) / k1;
};

// ---- body: height, half width, front, back ----
const TORSO = [
  [3.3, 1.3, 0.7, -2.0],
  [4.0, 1.6, 0.82, -2.3],
  [4.5, 1.75, 0.88, -2.42],
  [5.0, 1.82, 0.91, -2.38],
  [5.5, 1.8, 0.93, -2.25],
  [6.5, 1.66, 0.96, -1.94],
  [7.3, 1.48, 0.97, -1.66],
  [8.0, 1.28, 0.94, -1.36],
  [8.7, 1.05, 0.87, -1.05],
  [9.35, 0.86, 0.79, -0.82],
  [10.4, 0.68, 0.71, -0.62],
  [11.3, 0.58, 0.67, -0.5],
  [12.0, 0.55, 0.66, -0.46],
  [13.0, 0.55, 0.7, -0.4],
];
export const torsoWidth = column(TORSO, 1);
const front = column(TORSO, 2);
const back = column(TORSO, 3);
export const torsoCentre = (y: number) => (front(y) + back(y)) / 2;
const torso: Field = (x, y, z) => {
  const d = oval(x, z - torsoCentre(y), torsoWidth(y), (front(y) - back(y)) / 2) * 0.93;
  return smax(smax(d, 3.62 - y, 0.9), y - 13, 0.3);
};

// ---- legs: height, centre x, centre z, half width, half depth ----
const LEG = [
  [0.7, 0.93, 0.2, 0.5, 0.46],
  [1.2, 0.93, 0.18, 0.41, 0.42],
  [1.7, 0.95, 0.18, 0.39, 0.42],
  [2.2, 1.0, 0.18, 0.46, 0.49],
  [2.9, 1.08, 0.17, 0.6, 0.61],
  [3.6, 1.11, 0.11, 0.71, 0.74],
  [4.2, 1.08, 0.04, 0.76, 0.86],
  [5.2, 0.98, -0.1, 0.76, 0.92],
];
export const legX = column(LEG, 1);
export const legZ = column(LEG, 2);
const legW = column(LEG, 3);
const legD = column(LEG, 4);
const leg: Field = (x, y, z) => {
  const d = oval(x - legX(y), z - legZ(y), legW(y), legD(y)) * 0.96;
  return smax(smax(d, y - 5.3, 0.9), 0.45 - y, 0.4);
};

/** The point on the outside of the torso at a height and an angle round from the front, `out` further out. */
const skin = (y: number, degrees: number, out: number): P => {
  const a = (degrees * Math.PI) / 180;
  const r = torsoWidth(y) + out;
  const d = (front(y) - back(y)) / 2 + out;
  return [r * sin(a), y, torsoCentre(y) + d * cos(a)];
};

// ---- wings: a fat elbow at the back, the arm over the top and the hand coming forward and down to a point ----
const elbow = skin(7.32, 118, -0.1);
const bend = skin(7.78, 76, -0.22);
const palm = skin(7.28, 44, -0.06);
const tip = skin(6.66, 22, -0.01);
const wing = chain([
  [...elbow, 0.41],
  [...bend, 0.44],
  [...palm, 0.29],
  [...tip, 0.1],
]);
/** The height of the arm at a depth: above it the upper arm melts into the shoulder, below it there is a crease. */
const armY = curve([elbow[2], bend[2], palm[2], tip[2]], [elbow[1], bend[1], palm[1], tip[1]]);
const armFillet = (y: number, z: number) => 0.09 + 0.5 * clamp((y - armY(z) + 0.05) / 0.4, 0, 1) * clamp((0.7 - z) / 0.8, 0, 1);

const tail = union(
  0.3,
  limb([0, 5.0, -1.95], [0, 4.66, -2.72], 0.46, 0.13),
  limb([0, 5.5, -1.95], [0, 4.75, -2.66], 0.2, 0.1),
);

// ---- head ----
const skull = union(
  0.4,
  ellipsoid([0, 13.08, 0.4], [0.86, 0.97, 1.0]),
  ellipsoid([0, 12.98, 0.76], [0.66, 0.76, 0.7]),
  ellipsoid([0, 12.32, 0.48], [0.73, 0.86, 0.94]),
);
/** Under the beak the front runs straight down into the neck. */
const slope = limb([0, 11.95, 0.94], [0, 10.7, 0.28], 0.42, 0.42);
const gullet: Field = (x, y, z) => slope(x * 0.8, y, z);
const bag = mirror(limb([0.4, 12.62, 1.24], [0.74, 12.66, 0.78], 0.1, 0.08));

// ---- the hollow you see through the open beak: the inside of the head, and the top of the neck ----
const rimZ = (y: number) => 1.62 - (y - 11.8) * 0.5;
const inside = union(
  0.3,
  ellipsoid([0, 12.26, 0.46], [0.52, 0.58, 0.74]),
  limb([0, 12.0, 0.3], [0, 10.9, 0.1], 0.36, 0.28),
);
const hollow: Field = (x, y, z) => smin(inside(x, y, z), max(oval(x, y - 12.2, 0.41, 0.49), 0.8 - z), 0.12);

const body: Field = (x, y, z) => {
  const ax = abs(x);
  let d = smin(torso(x, y, z), leg(ax, y, z), 0.32);
  d = smin(d, wing(ax, y, z), armFillet(y, z));
  d = smin(d, tail(x, y, z), 0.26);
  d = smin(d, smin(skull(x, y, z), gullet(x, y, z), 0.3), 0.32);
  return smin(d, bag(x, y, z), 0.2);
};

/** Where the pink stops and the red paint starts. */
export const ANKLE = 1.84;
/** The height of the soles. */
export const SOLE = 0.28;
const pink: Field = (x, y, z) => smax(max(body(x, y, z), ANKLE - 0.06 - y), 0.04 - hollow(x, y, z), 0.03);

// ---- feet: three fat toes run together, and a stub of a heel ----
const toe = (degrees: number, length: number, r: number) => {
  const a = (degrees * Math.PI) / 180;
  return chain([
    [0.93, SOLE + 0.62, 0.24, 0.38],
    [0.93 + sin(a) * length * 0.55, SOLE + 0.44, 0.24 + cos(a) * length * 0.55, r * 1.04],
    [0.93 + sin(a) * length, SOLE + 0.32, 0.24 + cos(a) * length, r],
  ]);
};
const toes = union(0.09, toe(33, 0.84, 0.31), toe(-6, 0.92, 0.33), toe(-50, 0.76, 0.29), toe(175, 0.3, 0.27));
const foot = mirror((x, y, z) => {
  const d = smin(leg(x, y, z), toes(x, y, z), 0.24) - 0.014;
  return smax(max(d, y - ANKLE), SOLE - y, 0.12);
});

// ---- eyes: low domes let into the sides of the face, cut off straight along the lower lid ----
/** Eye centres, on both sides. */
export const EYE: P = [0.45, 13.07, 1.02];
const eyeTurn = (57 * Math.PI) / 180;
const eyeball = ellipsoid([0, 0, 0], [0.45, 0.47, 0.33]);
/** The pupil's middle: a little up from the eye's and toward the beak. */
export const PUPIL: P = [0.66, 13.14, 1.28];
const eye = mirror((x, y, z) => {
  const px = x - EYE[0];
  const pz = z - EYE[2];
  const d = eyeball(px * cos(eyeTurn) - pz * sin(eyeTurn), y - EYE[1], px * sin(eyeTurn) + pz * cos(eyeTurn));
  return smax(d, 12.76 - y, 0.06);
});

// ---- beak: a hooked roof over an open ring that leans back into the mouth ----
const roof = union(
  0.15,
  ellipsoid([0, 12.55, 1.2], [0.54, 0.6, 0.8]),
  limb([0, 12.68, 1.75], [0, 12.72, 1.96], 0.23, 0.13),
);
/** The hook's lower edge, which arches over the mouth. */
const underRoof = (x: number, z: number) =>
  12.42 + 0.16 * (z - 1.4) + 0.2 * max(1 - (x / 0.46) ** 2, 0) * clamp((2.0 - z) / 0.4, 0, 1);
/** The beak is hollow too, and bare pink inside. */
const insideBeak: Field = (x, y, z) =>
  min(smax(roof(x, y, z) + 0.12, y - underRoof(x, z) - 0.24, 0.1), max(hollow(x, y, z), z - rimZ(y) + 0.12));
const upperBeak: Field = (x, y, z) =>
  smax(smax(roof(x, y, z), underRoof(x, z) - y, 0.05), -insideBeak(x, y, z), 0.05);

/** The lower beak: a band standing out round the mouth, narrow at the corners, thick and deep at the front. */
const lip: Field = (x, y, z) => {
  const back = rimZ(y) - z;
  const v = y + back * 0.3 - 12.24;
  const band = abs(oval(x * (1 - v * 0.24), v, 0.47, 0.58)) - 0.078 - 0.035 * clamp(-v / 0.5, 0, 1);
  const deep = 0.42 - clamp(y - 11.7, 0, 0.8) * 0.25;
  return smax(smax(band, abs(back - deep / 2) - deep / 2 - 0.05, 0.12), y - 12.6, 0.1);
};
const beak: Field = (x, y, z) => smin(upperBeak(x, y, z), lip(x, y, z), 0.1);

/** The inner face of the rubber. */
const mouth: Field = (x, y, z) => {
  const d = hollow(x, y, z);
  return smax(max(d - 0.08, z - rimZ(y) + 0.1), -d, 0.03);
};

// ---- wattles: round flaps hung off the jaw ----
const wattle = mirror((x, y, z) => {
  const a = (57 * Math.PI) / 180;
  const px = x - 0.55;
  const pz = z - 0.89;
  const u = px * cos(a) - pz * sin(a);
  const w = px * sin(a) + pz * cos(a);
  const v = y - 11.74 + w * 0.25;
  const qx = max(abs(u) - 0.33 + 0.25 + v * 0.06, 0);
  const qy = max(abs(v) - 0.33 + 0.25, 0);
  return max(smax(hypot(qx, qy) - 0.25, abs(w) - 0.13, 0.12), 0.06 - hollow(x, y, z));
});

// ---- comb: one ridge with flat blades, the front one flopped to its right and the rest to its left ----
const THIN = 1.55;
const blade = (...points: [number, number, number, number][]) =>
  chain(points.map(([x, y, z, r]) => [x * THIN, y, z, r] as const));
const blades = union(
  0.12,
  blade([0, 13.92, 1.04, 0.16], [0, 14.13, 0.5, 0.19], [0, 14.05, -0.02, 0.18], [0, 13.74, -0.43, 0.16], [0, 13.36, -0.63, 0.09]),
  blade([0, 13.92, 0.88, 0.27], [-0.05, 14.18, 0.95, 0.21], [-0.18, 14.35, 1.06, 0.15], [-0.36, 14.4, 1.2, 0.1]),
  blade([0.05, 14.0, 0.42, 0.26], [0.2, 14.26, 0.4, 0.21], [0.42, 14.4, 0.36, 0.16], [0.63, 14.44, 0.32, 0.1]),
  blade([0.05, 13.95, -0.05, 0.22], [0.22, 14.14, -0.11, 0.18], [0.45, 14.25, -0.17, 0.12], [0.69, 14.28, -0.22, 0.05]),
  blade([0.03, 13.68, -0.38, 0.19], [0.2, 13.83, -0.49, 0.15], [0.38, 13.9, -0.6, 0.1], [0.55, 13.91, -0.7, 0.04]),
);
const comb: Field = (x, y, z) => blades(x * THIN, y, z) * 0.75;

// ---- collar and tag ----
/** The collar's height, which is lower at the front. */
const collarY = (z: number) => 9.34 - z * 0.2;
const collar: Field = (x, y, z) =>
  smax(abs(torso(x, y, z) - 0.02) - 0.055, (abs(y - collarY(z)) - 0.09) * 0.95, 0.05);

/** The tag's middle, its lean along the chest and half its size. */
export const TAG = { y: 8.6, z: 1.02, lean: 0.07, w: 0.45, h: 0.72 };
const tag: Field = (x, y, z) => {
  const v = y - TAG.y;
  const w = z - TAG.z + v * TAG.lean;
  const qx = max(abs(x) - TAG.w + 0.17, 0);
  const qy = max(abs(v + 0.08) - TAG.h + 0.08 + 0.17, 0);
  const plate = hypot(qx, qy) - 0.17;
  const cap = hypot(max(abs(x) - 0.12, 0), v - 0.5) - 0.23;
  return smax(smin(plate, cap, 0.08), abs(w) - 0.1, 0.07);
};

export interface Part {
  name: string;
  field: Field;
  /** The size of the grid it is cut from: about the length of a triangle's side. */
  cell: number;
  min: P;
  max: P;
}

/** In the order the shader numbers them. */
export const PARTS: Part[] = [
  { name: "pink", field: pink, cell: 0.066, min: [-2.1, 1.5, -3.1], max: [2.1, 14.3, 1.8] },
  { name: "foot", field: foot, cell: 0.05, min: [-2.1, -0.1, -0.7], max: [2.1, 1.85, 2.0] },
  { name: "beak", field: beak, cell: 0.027, min: [-0.75, 11.3, 0.7], max: [0.75, 13.35, 2.3] },
  { name: "mouth", field: mouth, cell: 0.045, min: [-0.75, 10.4, -0.5], max: [0.75, 13.0, 1.8] },
  { name: "eye", field: eye, cell: 0.036, min: [-1.2, 12.4, 0.4], max: [1.2, 13.8, 1.7] },
  { name: "wattle", field: wattle, cell: 0.036, min: [-1.05, 11.2, 0.3], max: [1.05, 12.25, 1.4] },
  { name: "comb", field: comb, cell: 0.038, min: [-0.75, 13.1, -1.0], max: [0.95, 14.8, 1.6] },
  { name: "collar", field: collar, cell: 0.03, min: [-1.1, 8.9, -1.1], max: [1.1, 9.8, 1.1] },
  { name: "tag", field: tag, cell: 0.034, min: [-0.6, 7.7, 0.8], max: [0.6, 9.5, 1.3] },
];
