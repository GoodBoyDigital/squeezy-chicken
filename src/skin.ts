/** The paint: hot pink vinyl, red feet, dark red beak and comb, white eyes, and a gold tag with its words cut in. */
import { Material3D, type ShaderBit } from "@pixi/3d";
import { Texture } from "pixi.js";
import { ANKLE, PUPIL, TAG } from "../tools/shape.ts";
import { rubberBit } from "./body";
import { wgsl } from "./shade";

const linear = (hex: number) =>
  `vec3(${[16, 8, 0].map((s) => (((hex >> s) & 255) / 255) ** 2.2).map((v) => v.toFixed(4)).join(", ")})`;
const f = (v: number) => v.toFixed(3);

const header = /* glsl */ `
float grain(vec3 p) {
  vec3 q = fract(p * 0.3183 + vec3(0.11, 0.17, 0.13));
  q = q + dot(q, q.yzx + 19.19);
  return fract((q.x + q.y) * q.z);
}
float cloud(vec3 p) {
  vec3 i = floor(p);
  vec3 t = fract(p);
  t = t * t * (3.0 - 2.0 * t);
  float a = mix(grain(i), grain(i + vec3(1.0, 0.0, 0.0)), t.x);
  float b = mix(grain(i + vec3(0.0, 1.0, 0.0)), grain(i + vec3(1.0, 1.0, 0.0)), t.x);
  float c = mix(grain(i + vec3(0.0, 0.0, 1.0)), grain(i + vec3(1.0, 0.0, 1.0)), t.x);
  float d = mix(grain(i + vec3(0.0, 1.0, 1.0)), grain(i + vec3(1.0, 1.0, 1.0)), t.x);
  return mix(mix(a, b, t.y), mix(c, d, t.y), t.z);
}
vec3 emboss(vec3 n, vec3 px, vec3 py, vec2 slope) {
  vec3 r1 = cross(py, n);
  vec3 r2 = cross(n, px);
  float det = dot(px, r1);
  float s = sign(det);
  return normalize(n * abs(det) - (r1 * slope.x + r2 * slope.y) * s);
}
`;

const surface = /* glsl */ `
  float part = floor(vPaint.x * 255.0 / 16.0 + 0.5);
  float open = vPaint.y;
  float thin = vPaint.z;
  float bead = vPaint.w;
  float smudge = cloud(vRest * 2.3) * 0.65 + cloud(vRest * 9.0) * 0.35;
  float relief = 0.0;
  vec2 words = vec2(0.5 + vRest.x / ${f(TAG.w * 2)}, 0.5 - (vRest.y - ${f(TAG.y)}) / ${f(TAG.h * 2)});
  float cut = sampleWords(words).r;
  // how much light the rubber lets round and through
  float soft = 0.0;
  vec3 deep = vec3(1.0);

  if (part < 0.5) {
    albedo = ${linear(0xf5426a)};
    albedo = albedo * (0.94 + 0.12 * smudge);
    // the tips of the dots are thin and pale
    albedo = mix(albedo, ${linear(0xf7808f)}, bead * 0.45);
    // poured vinyl is never quite flat, which breaks up what it mirrors
    relief = (cloud(vRest * 5.0) + 0.45 * cloud(vRest * 11.0 + vec3(7.0))) * 0.014 * (1.0 - bead);
    roughness = 0.23 + 0.15 * smudge - 0.04 * bead;
    soft = 1.0;
    deep = vec3(1.0, 0.42, 0.4);
  }
  if (part > 0.5 && part < 1.5) {
    albedo = ${linear(0xbb0c18)};
    roughness = 0.2 + 0.1 * smudge;
    soft = 0.5;
    deep = vec3(1.0, 0.4, 0.4);
    float wrinkle = vRest.y * 34.0 + cloud(vRest * vec3(3.0, 1.0, 3.0)) * 9.0;
    relief = sin(wrinkle) * 0.0045 * smoothstep(0.35, 0.75, cloud(vRest * 2.6 + vec3(4.0)));
  }
  if (part > 1.5 && part < 2.5) {
    albedo = ${linear(0xa51d30)};
    roughness = 0.27 + 0.08 * smudge;
    soft = 0.45;
    deep = vec3(1.0, 0.5, 0.5);
  }
  // the mouth and the inside of the beak are bare, and darker the further in you look
  float bare = 0.0;
  float inner = 0.0;
  if (part > 1.5 && part < 2.5) {
    // the hook of the beak is painted down to its edge and no further in
    float across = clamp(1.0 - vRest.x * vRest.x / 0.21, 0.0, 1.0);
    float edge = 12.44 + 0.16 * (vRest.z - 1.4) + 0.2 * across * clamp((2.0 - vRest.z) / 0.4, 0.0, 1.0);
    float within = length((vRest - vec3(0.0, 12.55, 1.2)) / vec3(0.54, 0.6, 0.8));
    bare = smoothstep(0.0, 0.03, vRest.y - edge) * smoothstep(0.93, 0.89, within);
    // and the lip as far back as it stands out
    float hole = length(vec2(vRest.x / 0.47, (vRest.y - 12.2) / 0.56));
    float reach = mix(0.2, 0.06, smoothstep(12.2, 12.4, vRest.y));
    bare = max(bare, smoothstep(reach, reach + 0.03, 1.62 - (vRest.y - 11.8) * 0.5 - vRest.z) * smoothstep(1.0, 0.96, hole));
  }
  if (part > 2.5 && part < 3.5) { bare = 1.0; }
  if (bare > 0.0) {
    inner = bare * smoothstep(1.5, -0.1, vRest.z + (vRest.y - 12.2) * 0.25);
    albedo = mix(albedo, ${linear(0xf5426a)}, bare);
    roughness = mix(roughness, 0.5, bare);
    soft = mix(soft, 1.0, bare);
    deep = mix(deep, vec3(1.0, 0.42, 0.4), bare);
  }
  if (part > 3.5 && part < 4.5) {
    albedo = ${linear(0xece6d9)};
    roughness = 0.24;
    vec3 look = vRest - vec3(sign(vRest.x) * ${f(PUPIL[0])}, ${f(PUPIL[1])}, ${f(PUPIL[2])});
    float away = length(vec2(length(look.xz), look.y * 0.94));
    float pupil = smoothstep(0.105, 0.085, away);
    albedo = mix(albedo, ${linear(0x2a201c)}, pupil);
    soft = 0.25 * (1.0 - pupil);
    deep = vec3(1.0, 0.85, 0.75);
  }
  if (part > 4.5 && part < 6.5) {
    albedo = ${linear(0xa51c30)};
    roughness = 0.3 + 0.1 * smudge;
    soft = 0.5;
    deep = vec3(1.0, 0.5, 0.5);
  }
  if (part > 6.5) {
    albedo = ${linear(0xdcad42)};
    metallic = 0.4;
    roughness = 0.34 + 0.16 * smudge;
  }
  if (part > 7.5 && vRest.z > ${f(TAG.z - 0.03)}) {
    relief = -0.03 * cut;
    albedo = mix(albedo, ${linear(0x5a4016)}, cut * 0.75);
    roughness = mix(roughness, 0.6, cut);
  }

  // the paint of the feet stops at a line drawn by hand
  float hem = vRest.y - ${f(ANKLE)};
  if (part < 0.5 && hem < 0.3) {
    albedo = mix(albedo, ${linear(0xd62f48)}, 0.35 * smoothstep(0.12, 0.0, hem));
  }

  vec2 slope = vec2(dFdx(relief), dFdy(relief));
  if (dot(slope, slope) > 0.0) {
    normal = emboss(normal, dFdx(vPosition), dFdy(vPosition), slope);
  }

  // creases in lit vinyl go redder, not greyer
  albedo = albedo * mix(vec3(1.0), deep, (1.0 - open) * 0.62);
  occlusion = mix(0.6, 1.0, open);
  // and a crease can't see the lamp or the window to mirror them
  roughness = mix(0.8, roughness, smoothstep(0.35, 0.85, open));
`;

// light that enters the rubber and comes out past the edge of the shade, through what is thin, and a little everywhere
const glow = /* glsl */ `{
  float toLamp = dot(normal, material.lamp.xyz);
  float wrap = clamp((toLamp + 0.55) / 1.55, 0.0, 1.0);
  float spill = max(wrap * wrap - max(toLamp, 0.0), 0.0);
  float through = pow(clamp(dot(viewDir, -material.lamp.xyz) * 0.5 + 0.5, 0.0, 1.0), 2.0) * thin;
  finalColor += albedo * deep * material.lampColor.rgb * (soft * ((spill * 0.34 + through * 0.4) * open + 0.13 + 0.16 * (1.0 - open)));
  // all the light in the hollow head has come through its walls, and there is less of it further in
  finalColor = mix(finalColor, ${linear(0xcc3c72)} * material.lampColor.rgb * mix(1.7, 1.0, inner), smoothstep(0.0, 0.45, inner));
}`;

const fetch = "vRest = position.xyz; vPaint = aColor1;";

export const paintBit: ShaderBit = {
  name: "paint",
  attributes: { aColor1: "unorm8x4" },
  interStage: { vRest: "vec3<f32>", vPaint: "vec4<f32>" },
  textures: ["words"],
  bindings: { material: { lamp: "vec4<f32>", lampColor: "vec4<f32>" } },
  gpu: {
    header: wgsl(header, "header"),
    vertex: { beforeTransform: wgsl(fetch, "vertex") },
    fragment: { material: wgsl(surface, "fragment"), lobePostLighting: wgsl(glow, "fragment") },
  },
  gl: {
    vertex: { beforeTransform: fetch },
    fragment: { header, material: surface, lobePostLighting: glow },
  },
};

/** The tag's letters as the maker cut them: heavy, square and a little cramped. White is cut away. */
function drawWords(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 820;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#000";
  c.fillRect(0, 0, 512, 820);
  c.strokeStyle = "#fff";
  c.lineJoin = "miter";
  c.filter = "blur(1.5px)";
  const letters: Record<string, number[][]> = {
    S: [[1, 0, 0, 0, 0, 0.5, 1, 0.5, 1, 1, 0, 1]],
    Q: [[0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0.3, 0], [0.55, 0.65, 1.15, 1.15]],
    U: [[0, 0, 0, 1, 1, 1, 1, 0]],
    E: [[1, 0, 0, 0, 0, 1, 1, 1], [0, 0.5, 0.85, 0.5]],
    Z: [[0, 0, 1, 0, 0, 1, 1, 1]],
    M: [[0, 1, 0, 0, 0.5, 0.55, 1, 0, 1, 1]],
    "!": [[0.5, 0, 0.5, 0.66], [0.5, 0.84, 0.5, 1]],
  };
  const write = (text: string, x: number, y: number, w: number, h: number, step: number, line: number) => {
    c.lineWidth = line;
    [...text].forEach((letter, i) => {
      for (const path of letters[letter]) {
        c.beginPath();
        for (let k = 0; k < path.length; k += 2) c.lineTo(x + i * step + path[k] * w, y + path[k + 1] * h);
        c.stroke();
      }
    });
  };
  write("SQUEEZE", 62, 300, 36, 78, 59, 15);
  write("ME", 92, 470, 104, 190, 164, 34);
  write("!", 372, 470, 80, 190, 0, 34);
  // the peg the strap goes round
  c.lineWidth = 9;
  c.beginPath();
  c.arc(256, 132, 30, 0, Math.PI * 2);
  c.stroke();
  const texture = Texture.from(canvas);
  texture.source.autoGenerateMipmaps = true;
  texture.source.style.maxAnisotropy = 8;
  return texture;
}

export function createSkin(lamp: number[], lampColor: number[]): Material3D {
  const skin = new Material3D({
    baseColor: 0xffffff,
    roughness: 0.35,
    metallic: 0,
    extraBits: [paintBit, rubberBit],
    textures: { words: drawWords() },
  });
  skin.data.lamp = [...lamp, 0];
  skin.data.lampColor = [...lampColor, 0];
  return skin;
}
