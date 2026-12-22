/**
 * One shader source for both renderers: plain GLSL here, turned into WGSL for WebGPU. It knows only what these shaders
 * use: every local declared with a value, braces round every `if`, no `?:` and no writes to swizzles.
 */
const TYPES: Record<string, string> = { float: "f32", vec2: "vec2<f32>", vec3: "vec3<f32>", vec4: "vec4<f32>" };

export type Stage = "header" | "vertex" | "fragment";

export function wgsl(source: string, stage: Stage): string {
  const out = source
    .replace(
      /^(\s*)(float|vec[234]) (\w+)\(([^)]*)\) \{/gm,
      (_, indent: string, type: string, name: string, params: string) => {
        const list = params.split(",").map((p) => {
          const [t, n] = p.trim().split(" ");
          return `${n}: ${TYPES[t]}`;
        });
        return `${indent}fn ${name}(${list.join(", ")}) -> ${TYPES[type]} {`;
      },
    )
    .replace(/\b(float|vec[234]) (\w+) = /g, (_, type: string, name: string) => `var ${name}: ${TYPES[type]} = `)
    .replace(/\bvec([234])\(/g, "vec$1<f32>(")
    .replace(/\bdFd([xy])\(/g, "dpd$1(");
  if (stage === "header") return out;
  return out
    .replace(/\bv(Rest|Paint)\b/g, stage === "vertex" ? "output.v$1" : "input.v$1")
    .replace(/\bvPosition\b/g, "input.vPosition")
    .replace(/\ba(Color1)\b/g, "input.a$1");
}
