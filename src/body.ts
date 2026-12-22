/**
 * How the rubber gives. The same rest shape is drawn every frame, and the vertex shader dents, swells and bends it from
 * the handful of numbers `Toy` simulates.
 */
import type { ShaderBit } from "@pixi/3d";
import { wgsl } from "./shade";

/** Where a limb bends: its root, how long the bend is and which way the limb runs from it. */
export interface Hinge {
  readonly root: readonly [number, number, number];
  readonly length: number;
  readonly way: 1 | -1;
}
export const NECK: Hinge = { root: [0, 6.4, -0.2], length: 3.6, way: 1 };
export const NAPE: Hinge = { root: [0, 9.7, 0.1], length: 2.4, way: 1 };
export const LEG: Hinge = { root: [1, 4.1, 0.1], length: 2.7, way: -1 };

/** Bends a point round a hinge into an arc that ends `leanX`, `leanZ` radians over. Mirrors `bend` in the shader. */
export function bend(p: number[], { root, length, way }: Hinge, leanX: number, leanZ: number, side = 1) {
  const angle = Math.hypot(leanX, leanZ) + 0.002;
  const [dx, dz] = [leanX / angle, leanZ / angle];
  const x = p[0] - root[0] * side;
  const z = p[2] - root[2];
  const along = (p[1] - root[1]) * way;
  const part = Math.min(Math.max(along, 0), length);
  const beyond = along - part;
  const turn = (angle * part) / length;
  const radius = length / angle;
  const across = x * dx + z * dz;
  const out = radius - (radius - across) * Math.cos(turn) + beyond * Math.sin(turn) - across;
  p[0] += dx * out;
  p[1] = root[1] + way * ((radius - across) * Math.sin(turn) + beyond * Math.cos(turn));
  p[2] += dz * out;
}

const f = (v: number) => v.toFixed(3);
const hinge = ({ root, length, way }: Hinge, x: string) =>
  `vec3(${x}, ${f(root[1])}, ${f(root[2])}), ${f(length)}, ${f(way)}`;

const header = /* glsl */ `
vec3 bend(vec3 p, vec3 root, float len, float way, vec2 lean) {
  float angle = length(lean) + 0.002;
  vec2 dir = lean / angle;
  vec3 q = p - root;
  float along = q.y * way;
  float part = clamp(along, 0.0, len);
  float beyond = along - part;
  float turn = angle * part / len;
  float radius = len / angle;
  float across = dot(q.xz, dir);
  float shift = radius - (radius - across) * cos(turn) + beyond * sin(turn) - across;
  float rise = (radius - across) * sin(turn) + beyond * cos(turn);
  return vec3(p.x + dir.x * shift, root.y + way * rise, p.z + dir.y * shift);
}

vec3 twist(vec3 p, float turn) {
  float c = cos(turn);
  float s = sin(turn);
  return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
}

vec4 dent(vec3 p, vec4 at, vec4 way) {
  vec3 q = p - at.xyz;
  float deep = dot(q, way.xyz);
  vec3 flat_ = q - way.xyz * deep;
  float r = length(flat_) / way.w;
  float reach = 1.0 - smoothstep(0.0, way.w * 2.5, deep);
  float push = exp(-r * r * 1.25) * reach;
  float rim = exp(-(r - 1.75) * (r - 1.75) * 2.6) * reach;
  vec3 pull = way.xyz * (at.w * (push - 0.17 * rim)) + flat_ * (at.w * 0.16 * rim / max(r * way.w, 0.05));
  return vec4(pull, clamp(push * at.w * 2.0, 0.0, 1.0));
}

vec3 give(vec3 rest, vec4 neck, vec4 legs, vec4 jelly, vec4 air, vec4 at0, vec4 way0, vec4 at1, vec4 way1, vec4 at2, vec4 way2) {
  vec3 p = rest;
  float x = rest.x;
  float y = rest.y;
  float z = rest.z;

  vec4 d0 = dent(rest, at0, way0);
  vec4 d1 = dent(rest, at1, way1);
  vec4 d2 = dent(rest, at2, way2);
  float loose = (1.0 - d0.w) * (1.0 - d1.w) * (1.0 - d2.w);

  float swell = air.x;
  float belly = smoothstep(2.4, 4.6, y) * (1.0 - smoothstep(7.6, 9.6, y));
  float throat = smoothstep(9.6, 10.2, y) * (1.0 - smoothstep(10.4, 11.3, y));
  float shank = 1.0 - smoothstep(3.0, 4.6, y);
  float side = 1.0;
  if (x < 0.0) { side = -1.0; }
  p += vec3(x * 0.2, (y - 5.4) * 0.05, (z + 0.65) * 0.16) * (swell * belly * loose);
  p += vec3(x, 0.0, z - 0.1) * (swell * 0.16 * throat);
  p += vec3(x - side, 0.0, z - 0.15) * (swell * 0.13 * shank * smoothstep(1.2, 2.4, y));

  p += vec3(side * 0.84, 0.05, 0.54) * (air.y * 0.16);

  p += d0.xyz + d1.xyz + d2.xyz;

  float sag = exp(-(y - 4.9) * (y - 4.9) * 0.4);
  p += vec3(jelly.x, 0.0, jelly.y) * sag;
  float crest = smoothstep(13.9, 14.8, y);
  p += vec3(jelly.z, 0.0, jelly.w) * crest;

  if (y > ${f(NECK.root[1])}) {
    p = twist(p, air.z * smoothstep(8.0, 12.2, y));
    p = bend(p, ${hinge(NAPE, "0.0")}, neck.zw);
    p = bend(p, ${hinge(NECK, "0.0")}, neck.xy);
  }
  if (y < ${f(LEG.root[1])}) {
    p = twist(p, air.w * (1.0 - smoothstep(0.8, 4.1, y)));
    if (x > 0.0) { p = bend(p, ${hinge(LEG, f(LEG.root[0]))}, legs.xy); }
    if (x < 0.0) { p = bend(p, ${hinge(LEG, f(-LEG.root[0]))}, legs.zw); }
  }
  return p;
}
`;

const NUMBERS =
  "material.neck, material.legs, material.jelly, breath, material.at0, material.way0, material.at1, material.way1, material.at2, material.way2";

// the new normal comes from where two neighbours on the skin end up
const move = /* glsl */ `{
  vec3 rest = position.xyz;
  // the head keeps its shape and only the eyes pop
  vec4 breath = material.air;
  if (abs(aColor1.x * 255.0 - 64.0) > 4.0) { breath.y = 0.0; }
  vec3 up = normalize(normal);
  vec3 hint = vec3(0.0, 1.0, 0.0);
  if (abs(up.y) > 0.8) { hint = vec3(1.0, 0.0, 0.0); }
  vec3 t = normalize(cross(hint, up));
  vec3 b = cross(up, t);
  vec3 here = give(rest, ${NUMBERS});
  vec3 onT = give(rest + t * 0.02, ${NUMBERS}) - here;
  vec3 onB = give(rest + b * 0.02, ${NUMBERS}) - here;
  position = vec4(here, 1.0);
  normal = normalize(cross(onT, onB));
}`;

const V4 = "vec4<f32>" as const;

export const rubberBit: ShaderBit = {
  name: "rubber",
  level: "shape", // so its shadow gives with it
  attributes: { aColor1: "unorm8x4" },
  bindings: {
    material: {
      neck: V4,
      legs: V4,
      jelly: V4,
      air: V4,
      at0: V4,
      way0: V4,
      at1: V4,
      way1: V4,
      at2: V4,
      way2: V4,
    },
  },
  gpu: { header: wgsl(header, "header"), vertex: { beforeTransform: wgsl(move, "vertex") } },
  gl: { header, vertex: { beforeTransform: move } },
};
