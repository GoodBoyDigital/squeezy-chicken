/**
 * Fingers and mice. Resting on the rubber squeezes it there, moving turns the toy, and moving while squeezing carries it
 * about. Every finger is its own, so two can pinch.
 */
import { type Geometry3D, Matrix4, Ray, Vector3, type View3D } from "@pixi/3d";
import { legX, legZ, torsoCentre } from "../tools/shape.ts";
import { type Press, type Toy } from "./toy";

const SLOP = 7;
const PAUSE = 0.075;

interface Finger {
  kind: "wait" | "turn" | "squeeze";
  x: number;
  y: number;
  startX: number;
  startY: number;
  time: number;
  force: number;
  spot?: { at: number[]; way: number[] };
  press?: Press;
  moved: boolean;
}

export class Hands {
  onSqueeze?: () => void;
  onTurn?: () => void;
  private readonly fingers = new Map<number, Finger>();
  private readonly pokes: { press: Press; left: number }[] = [];
  private readonly keys = new Set<string>();
  private sway = 0;
  private readonly ray = new Ray();
  private readonly matrix = new Matrix4();
  private readonly inverse = new Matrix4();
  private readonly point = new Vector3();
  private readonly canvas: HTMLCanvasElement;
  private readonly view: View3D;
  private readonly toy: Toy;
  private readonly skin: Geometry3D;

  constructor(canvas: HTMLCanvasElement, view: View3D, toy: Toy, skin: Geometry3D) {
    this.canvas = canvas;
    this.view = view;
    this.toy = toy;
    this.skin = skin;
    canvas.addEventListener("pointerdown", this.down);
    canvas.addEventListener("pointermove", this.move);
    canvas.addEventListener("pointerup", this.up);
    canvas.addEventListener("pointercancel", this.up);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("keydown", this.keyDown);
    canvas.addEventListener("keyup", (e) => this.keyUp(e.code));
    canvas.addEventListener("blur", () => [...this.keys].forEach((key) => this.keyUp(key)));
  }

  /** The point on the rest shape under the pointer and the way a fingertip pushes there. */
  pick(x: number, y: number) {
    this.view.screenToRay({ x, y }, this.ray);
    this.matrix.compose(this.toy.position, this.toy.turn, { x: 1, y: 1, z: 1 });
    this.inverse.getInverse(this.matrix);
    this.ray.applyMatrix4(this.inverse);
    const distance = this.skin.bvh?.raycast(this.ray) ?? -1;
    if (distance < 0) return undefined;
    this.ray.at(distance, this.point);
    const at = this.toy.unbend([this.point.x, this.point.y, this.point.z]);
    // half the way the finger points, half into the rubber
    const onLeg = at[1] < 3.8;
    const middle = onLeg ? Math.sign(at[0]) * legX(at[1]) : 0;
    const depth = onLeg ? legZ(at[1]) : at[1] > 11.8 ? 0.4 : torsoCentre(at[1]);
    const inX = middle - at[0];
    const inZ = depth - at[2];
    const inward = Math.hypot(inX, inZ) || 1;
    const d = this.ray.direction;
    const way = [d.x + inX / inward, d.y * 0.4, d.z + inZ / inward];
    const l = Math.hypot(...way) || 1;
    return { at, way: way.map((v) => v / l) };
  }

  private down = (e: PointerEvent) => {
    if (e.button > 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    const spot = this.pick(e.offsetX, e.offsetY);
    this.fingers.set(e.pointerId, {
      kind: spot ? "wait" : "turn",
      x: e.offsetX,
      y: e.offsetY,
      startX: e.offsetX,
      startY: e.offsetY,
      time: 0,
      force: forceOf(e),
      spot,
      moved: false,
    });
    this.canvas.style.cursor = "grabbing";
  };

  private move = (e: PointerEvent) => {
    const finger = this.fingers.get(e.pointerId);
    if (!finger) {
      if (e.pointerType === "mouse") this.canvas.style.cursor = this.pick(e.offsetX, e.offsetY) ? "pointer" : "grab";
      return;
    }
    const dx = e.offsetX - finger.x;
    const dy = e.offsetY - finger.y;
    finger.x = e.offsetX;
    finger.y = e.offsetY;
    finger.force = forceOf(e);
    if (finger.press) finger.press.force = finger.force;
    if (Math.hypot(finger.x - finger.startX, finger.y - finger.startY) > SLOP) {
      finger.moved = true;
      if (finger.kind === "wait") finger.kind = "turn";
    }
    if (finger.kind !== "turn" || !finger.moved) return;
    const { toy } = this;
    toy.yaw += dx * 0.0095;
    toy.yawSpeed = toy.yawSpeed * 0.6 + ((dx * 0.0095) / 0.016) * 0.4;
    toy.pitch = Math.min(Math.max(toy.pitch + dy * 0.0055, -0.75), 0.9);
    this.sway += dx * 0.011;
    this.onTurn?.();
  };

  private up = (e: PointerEvent) => {
    const finger = this.fingers.get(e.pointerId);
    if (!finger) return;
    this.fingers.delete(e.pointerId);
    if (finger.press) finger.press.held = false;
    // a tap is a quick poke
    if (finger.kind === "wait" && finger.spot && e.type === "pointerup") {
      const press = this.toy.press(e.pointerId, finger.spot.at, finger.spot.way, finger.force);
      this.pokes.push({ press, left: 0.16 });
      this.onSqueeze?.();
    }
    if (!this.fingers.size) this.canvas.style.cursor = "grab";
  };

  private keyDown = (e: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === "Space") {
      this.toy.press(-2, [0, 5.4, 0.93], [0, 0, -1], -1);
      this.onSqueeze?.();
    }
  };

  private keyUp(code: string) {
    this.keys.delete(code);
    if (code !== "Space") return;
    for (const press of this.toy.presses) if (press.id === -2) press.held = false;
  }

  update(seconds: number) {
    const { toy } = this;
    for (const [id, finger] of this.fingers) {
      finger.time += seconds;
      if (finger.kind === "wait" && finger.time > PAUSE && finger.spot) {
        finger.kind = "squeeze";
        finger.press = toy.press(id, finger.spot.at, finger.spot.way, finger.force);
        this.onSqueeze?.();
      }
    }
    for (const poke of this.pokes) if ((poke.left -= seconds) <= 0) poke.press.held = false;
    while (this.pokes.length && this.pokes[0].left <= 0) this.pokes.shift();

    const turn = Number(this.keys.has("ArrowRight")) - Number(this.keys.has("ArrowLeft"));
    const tip = Number(this.keys.has("ArrowDown")) - Number(this.keys.has("ArrowUp"));
    toy.yaw += turn * 3 * seconds;
    toy.pitch = Math.min(Math.max(toy.pitch + tip * 2 * seconds, -0.75), 0.9);

    const fingers = [...this.fingers.values()];
    const turning = fingers.some((f) => f.kind === "turn" && f.moved);
    const carrying = fingers.find((f) => f.kind === "squeeze" && f.moved);
    toy.held = turning || carrying !== undefined || turn !== 0 || tip !== 0;
    if (turning && fingers.every((f) => f.kind === "turn")) toy.yawSpeed *= Math.exp(-seconds * 14);
    // a hand that moves fast takes the toy with it before it comes back to the middle
    this.sway *= Math.exp(-seconds * 6);
    toy.hand.x = Math.min(Math.max(this.sway, -2.6), 2.6);
    toy.hand.y = 0;
    if (carrying) {
      const scale = this.unitsPerPixel();
      toy.hand.x = Math.min(Math.max((carrying.x - carrying.startX) * scale, -4), 4);
      toy.hand.y = Math.min(Math.max((carrying.startY - carrying.y) * scale, -0.8), 4);
    }
  }

  private unitsPerPixel() {
    const { camera } = this.view;
    return (2 * camera.position.z * Math.tan((camera.fov * Math.PI) / 360)) / this.canvas.clientHeight;
  }
}

/** Pens and some screens say how hard they are pressed. The rest report 0 or 0.5 all the time. */
const forceOf = (e: PointerEvent) =>
  e.pointerType !== "mouse" && e.pressure > 0 && e.pressure < 1 && e.pressure !== 0.5 ? e.pressure : -1;
