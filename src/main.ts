import { Box, DirectionalLight, Mesh3D, Vector3, View3D } from "@pixi/3d";
import { Application, Assets, type CubeTexture, Sprite, Texture } from "pixi.js";
import { Floor } from "./floor";
import { Hands } from "./hands";
import { loadModel } from "./model";
import { createSkin } from "./skin";
import { Squeak } from "./squeak";
import { MIDDLE, Toy } from "./toy";

const LAMP = new Vector3(-0.8, 0.56, 0.42).normalize();
const query = new URLSearchParams(location.search);

const app = new Application();
const [studio, model] = await Promise.all([
  Assets.load<CubeTexture>({ src: "studio.hdr", data: { faceSize: 128 } }),
  loadModel("chicken.bin"),
  app.init({
    resizeTo: window,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(devicePixelRatio, 2),
    preference: query.has("webgpu") ? "webgpu" : "webgl",
    powerPreference: "high-performance",
    background: 0xd3d1ce,
  }),
]);
const { canvas } = app;
canvas.tabIndex = 0;
canvas.setAttribute("role", "application");
canvas.setAttribute(
  "aria-label",
  "A pink rubber chicken. Hold Space to squeeze it, and use the arrow keys to turn it.",
);
document.querySelector("#stage")!.append(canvas);

const wall = new Sprite(paintWall());
const view = new View3D({
  autoResize: true,
  environment: studio,
  shadowQuality: "medium",
  shadowFilter: "pcf-high",
});
app.stage.addChild(wall, view);

const lamp = new DirectionalLight({
  color: 0xffd0a0,
  intensity: 1.8,
  castShadow: true,
  shadow: { bounds: new Box(new Vector3(-6, -1, -6), new Vector3(6, 18, 6)), normalBias: 0.03 },
});
lamp.position.copyFrom(LAMP.clone().multiplyScalar(20));
lamp.lookAt({ x: 0, y: 0, z: 0 });
view.root.addChild(lamp);

const skin = createSkin([LAMP.x, LAMP.y, LAMP.z], [1, 0.78, 0.52]);
const chicken = new Mesh3D({ geometry: model.skin, material: skin });
// the dots are too low to throw a shade a map can hold
const dots = new Mesh3D({ geometry: model.dots, material: skin, castShadow: false });
const floor = new Floor();
view.root.addChild(floor, chicken, dots);

const toy = new Toy();
const squeak = new Squeak();
const hands = new Hands(canvas, view, toy, model.skin);

const { camera } = view;
camera.fov = 30;
camera.near = 5;
camera.far = 120;
function frame() {
  const { width, height } = app.screen;
  // the whole toy with room to be thrown about, on a tall phone or a wide laptop
  const tall = 18.6;
  const wide = 9.4;
  const fit = Math.max(tall, wide / (width / height));
  const distance = fit / 2 / Math.tan((camera.fov * Math.PI) / 360);
  camera.position.set(0, MIDDLE + 2.6, distance);
  camera.lookAt({ x: 0, y: MIDDLE + 0.65, z: 0 });
  wall.setSize(width, height);
}
frame();
app.renderer.on("resize", frame);

const hint = document.querySelector<HTMLElement>("#hint")!;
hint.hidden = false;
hands.onSqueeze = () => (hint.dataset.done = "");
for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => void squeak.wake());

const mute = document.querySelector<HTMLButtonElement>("#mute")!;
mute.hidden = false;
mute.onclick = () => {
  const muted = mute.getAttribute("aria-pressed") !== "true";
  mute.setAttribute("aria-pressed", String(muted));
  squeak.muted = muted;
};

let paused = false;
const draw = () => {
  const { data } = skin;
  Object.assign(data, toy.data);
  toy.presses.forEach(({ at, way, radius, most, depth }, i) => {
    data[`at${i}`] = [at[0], at[1], at[2], depth.value * most];
    data[`way${i}`] = [way[0], way[1], way[2], radius];
  });
  skin.update();
  for (const mesh of [chicken, dots]) {
    mesh.position.copyFrom(toy.position);
    mesh.quaternion.copyFrom(toy.turn);
  }
  floor.follow(toy);
};
app.ticker.add(({ deltaMS }) => {
  if (!paused) {
    hands.update(deltaMS / 1000);
    toy.update(deltaMS / 1000);
    squeak.update(toy.flow, toy.wait);
  }
  draw();
});
document.body.dataset.ready = "";

if (import.meta.env.DEV)
  Object.assign(window, { chicken: { app, view, toy, squeak, skin, floor, wall, draw, pause: (on: boolean) => (paused = on) } });

/** The white board the video was shot against, lit from the left. */
function paintWall(): Texture {
  const paper = document.createElement("canvas");
  paper.width = 256;
  paper.height = 256;
  const c = paper.getContext("2d")!;
  const down = c.createLinearGradient(0, 0, 0, 256);
  down.addColorStop(0, "#c9c8c7");
  down.addColorStop(0.62, "#d9d7d4");
  down.addColorStop(0.78, "#dedbd7");
  down.addColorStop(1, "#cfcac5");
  c.fillStyle = down;
  c.fillRect(0, 0, 256, 256);
  const warm = c.createRadialGradient(30, 110, 0, 30, 110, 210);
  warm.addColorStop(0, "#fff1dc88");
  warm.addColorStop(1, "#fff1dc00");
  c.fillStyle = warm;
  c.fillRect(0, 0, 256, 256);
  return Texture.from(paper);
}
