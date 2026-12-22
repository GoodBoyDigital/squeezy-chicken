/** Reads what tools/bake.ts wrote: the skin and painted parts as one mesh, and a raised bead for every dot. */
import { Box, Geometry3D, Vector3 } from "@pixi/3d";

const TYPES = { Float32Array, Int16Array, Uint8Array, Uint32Array };

// the shader moves the vertices, so they are culled by a box that holds every pose
const bounds = () => new Box(new Vector3(-9, -5, -9), new Vector3(9, 18, 9));

export interface Model {
  skin: Geometry3D;
  dots: Geometry3D;
}

export async function loadModel(url: string): Promise<Model> {
  const file = await (await fetch(url)).arrayBuffer();
  const bytes = new Uint8Array(file);
  const start = bytes.indexOf(10) + 1;
  const layout = JSON.parse(new TextDecoder().decode(bytes.subarray(0, start))) as {
    name: string;
    type: keyof typeof TYPES;
    offset: number;
    length: number;
  }[];
  const read = <T>(name: string) => {
    const { type, offset, length } = layout.find((entry) => entry.name === name)!;
    const View = TYPES[type] as new (buffer: ArrayBuffer, offset: number, length: number) => unknown;
    return new View(file, start + offset, length) as T;
  };
  const skin = new Geometry3D({
    positions: read<Float32Array>("positions"),
    normals: Float32Array.from(read<Int16Array>("normals"), (n) => n / 32767),
    colors1: read<Uint8Array>("paint"),
    indices: read<Uint32Array>("indices"),
    bounds3D: bounds(),
  });
  skin.buildBvh();
  return { skin, dots: raiseDots(read<Float32Array>("dots")) };
}

/** A bead's outline from its middle to just under the skin: how far out, how high and which way it faces. */
const RINGS = [
  [0.42, 0.9, 0.28],
  [0.76, 0.58, 0.46],
  [1.0, 0.2, 0.36],
  [1.28, -0.05, 0.08],
] as const;
const SEGMENTS = 9;
const HEIGHT = 0.27;

function raiseDots(dots: Float32Array): Geometry3D {
  const count = dots.length / 8;
  const each = 1 + RINGS.length * SEGMENTS;
  const positions = new Float32Array(count * each * 3);
  const normals = new Float32Array(count * each * 3);
  const paint = new Uint8Array(count * each * 4);
  const indices = new Uint32Array(count * SEGMENTS * (RINGS.length * 2 - 1) * 3);
  let v = 0;
  let i = 0;
  for (let d = 0; d < count; d++) {
    const [px, py, pz, nx, ny, nz, size, open] = dots.subarray(d * 8, d * 8 + 8);
    // two directions along the skin
    const l = Math.hypot(nx, nz) || 1;
    const [tx, tz] = l > 0.05 ? [nz / l, -nx / l] : [1, 0];
    const [bx, by, bz] = [ny * tz, nz * tx - nx * tz, -ny * tx];
    const first = v;
    const add = (u: number, w: number, up: number, tilt: number, shade: number) => {
      const r = Math.hypot(u, w) || 1;
      const ox = (tx * u + bx * w) / r;
      const oy = (by * w) / r;
      const oz = (tz * u + bz * w) / r;
      const out = Math.hypot(u, w) * size;
      const rise = up * size * HEIGHT;
      positions.set([px + ox * out + nx * rise, py + oy * out + ny * rise, pz + oz * out + nz * rise], v * 3);
      const s = Math.sin(tilt);
      const c = Math.cos(tilt);
      normals.set([nx * c + ox * s, ny * c + oy * s, nz * c + oz * s], v * 3);
      paint.set([0, 255 * open * shade, 0, 255 * Math.max(up, 0)], v * 4);
      v++;
    };
    add(0, 0, 1, 0, 1);
    for (const [out, up, tilt] of RINGS)
      for (let s = 0; s < SEGMENTS; s++) {
        const a = (s / SEGMENTS) * Math.PI * 2;
        add(Math.cos(a) * out, Math.sin(a) * out, up, tilt, up > 0.5 ? 1 : 0.9);
      }
    for (let s = 0; s < SEGMENTS; s++) {
      const t = (s + 1) % SEGMENTS;
      indices.set([first, first + 1 + s, first + 1 + t], i);
      i += 3;
      for (let r = 0; r < RINGS.length - 1; r++) {
        const a = first + 1 + r * SEGMENTS;
        const b = a + SEGMENTS;
        indices.set([a + s, b + s, b + t, a + s, b + t, a + t], i);
        i += 6;
      }
    }
  }
  return new Geometry3D({ positions, normals, colors1: paint, indices, bounds3D: bounds() });
}
