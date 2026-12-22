/** The shade the toy throws on the table: tight under each foot, wide and faint under the belly. */
import { FlatMaterial, Mesh3D, PlaneGeometry, type ShaderBit } from "@pixi/3d";
import { SOLE } from "../tools/shape.ts";
import { wgsl } from "./shade";
import { type Toy } from "./toy";

const header = /* glsl */ `
float shade(vec2 at, vec4 spot, float size, float strength) {
  float lift = max(spot.y, 0.0);
  vec2 away = at - spot.xz - vec2(0.22, -0.12) * (1.0 + lift * 1.6);
  float wide = size * (1.0 + lift * 0.5);
  return strength / (1.0 + lift * 1.1) * exp(-dot(away, away) / (wide * wide));
}
`;
const code = /* glsl */ `{
  vec2 at = vPosition.xz;
  float a = shade(at, material.footA, 0.78, 0.62);
  float b = shade(at, material.footB, 0.78, 0.62);
  float c = shade(at, material.belly, 3.1, 0.4);
  albedo = decodeColor(vec3(0.33, 0.16, 0.17));
  alpha = 1.0 - (1.0 - a) * (1.0 - b) * (1.0 - c);
}`;
const V4 = "vec4<f32>" as const;
const shadeBit: ShaderBit = {
  name: "tableShade",
  bindings: { material: { footA: V4, footB: V4, belly: V4 } },
  gpu: { header: wgsl(header, "header"), fragment: { material: wgsl(code, "fragment") } },
  gl: { fragment: { header, material: code } },
};

export class Floor extends Mesh3D {
  private readonly paint: FlatMaterial;

  constructor() {
    const paint = new FlatMaterial({ extraBits: [shadeBit], alphaMode: "blend" });
    super({
      geometry: new PlaneGeometry({ width: 40, height: 40 }),
      material: paint,
      castShadow: false,
      receiveShadow: false,
    });
    this.rotation.x = -Math.PI / 2;
    this.position.y = SOLE;
    this.paint = paint;
  }

  follow(toy: Toy) {
    const [a, b] = toy.feet;
    this.paint.data.footA = [a.at.x, a.at.y - 0.8, a.at.z, 0];
    this.paint.data.footB = [b.at.x, b.at.y - 0.8, b.at.z, 0];
    this.paint.data.belly = [toy.position.x, toy.position.y, toy.position.z, 0];
  }
}
