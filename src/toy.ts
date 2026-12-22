/**
 * The toy's physics. A stiff middle follows the hand; the head, feet, belly and comb are weights on springs behind it,
 * and how far each trails says how far its limb bends. Fingers press dents and the air goes out in a moment, but it
 * comes back through the squeaker, so the dents take their time to fill.
 */
import { Quaternion, Vector3 } from "@pixi/3d";
import { bend, LEG, NAPE, NECK } from "./body";

const { abs, exp, hypot, max, min, PI } = Math;
const clamp = (v: number, lo: number, hi: number) => min(max(v, lo), hi);
const ease = (v: number) => v * v * (3 - 2 * v);
const STEP = 1 / 240;
const GRAVITY = 105;
/** How fast the air comes back. This fills one finger's full squeeze in 1.25 s, as in the video. */
const REFILL = 1.29;
/** The point the toy turns about. */
export const MIDDLE = 6.2;

/** A weight on a spring, in the world, so every move of the toy reaches it late. */
class Weight {
  readonly at = new Vector3();
  readonly speed = new Vector3();
  readonly goal = new Vector3();
  readonly offset = new Vector3();
  private readonly before = new Vector3();
  private readonly stiffness: number;
  private readonly drag: number;
  private fresh = true;

  constructor(hertz: number, damping: number) {
    const w = 2 * PI * hertz;
    this.stiffness = w * w;
    this.drag = 2 * damping * w;
  }

  /** Moves towards `goal` and leaves in `offset` how far off it is, in the toy's own directions. */
  step(back: Quaternion, sag: Vector3) {
    if (this.fresh) {
      this.at.copyFrom(this.goal);
      this.before.copyFrom(this.goal);
      this.fresh = false;
    }
    for (const axis of ["x", "y", "z"] as const) {
      const goalSpeed = (this.goal[axis] - this.before[axis]) / STEP;
      const pull =
        (this.goal[axis] - this.at[axis]) * this.stiffness + (goalSpeed - this.speed[axis]) * this.drag + sag[axis];
      this.speed[axis] += pull * STEP;
      this.at[axis] += this.speed[axis] * STEP;
    }
    this.before.copyFrom(this.goal);
    this.offset.copyFrom(this.at).subtract(this.goal).applyQuaternion(back);
  }
}

/** One value on a spring. */
class Spring {
  value = 0;
  speed = 0;
  step(goal: number, hertz: number, damping: number, push = 0) {
    const w = 2 * PI * hertz;
    this.speed += ((goal - this.value) * w * w - 2 * damping * w * this.speed + push) * STEP;
    this.value += this.speed * STEP;
  }
}

/** A fingertip in the rubber. */
export interface Press {
  id: number;
  held: boolean;
  /** Seconds since it went in. */
  time: number;
  /** How hard the finger pushes, from 0 to 1, or -1 when the screen can't tell. */
  force: number;
  at: number[];
  way: number[];
  radius: number;
  /** The deepest it can go here. */
  most: number;
  depth: Spring;
  /** Where the depth is headed: the finger's own goal, then what the missing air leaves of it. */
  goal: number;
}

export class Toy {
  readonly position = new Vector3(0, 0, 0);
  readonly turn = new Quaternion();
  /** What the shader reads. */
  readonly data = {
    neck: [0, 0, 0, 0],
    legs: [0, 0, 0, 0],
    jelly: [0, 0, 0, 0],
    air: [0, 0, 0, 0],
  };
  readonly presses: Press[] = Array.from({ length: 3 }, () => ({
    id: -1,
    held: false,
    time: 0,
    force: -1,
    at: [0, 0, 0],
    way: [0, 0, 1],
    radius: 1,
    most: 0,
    depth: new Spring(),
    goal: 0,
  }));

  /** Set while a hand has it. */
  held = false;
  /** Where the hand wants it: across and up. */
  readonly hand = { x: 0, y: 0 };
  yaw = 0;
  yawSpeed = 0;
  pitch = 0;
  /** Air pushed out through the squeaker (above 0) or drawn back in (below 0). */
  flow = 0;
  /** Seconds until it has filled as far as the fingers still on it allow. */
  wait = 0;

  private readonly x = new Spring();
  private readonly y = new Spring();
  private readonly tilt = new Spring();
  private readonly roll = new Spring();
  private readonly lag = new Spring();
  private readonly swell = new Spring();
  private readonly stare = new Spring();
  /** How squashed the missing air leaves it. 1 is about one finger's full squeeze. */
  private lack = 0;
  private lastYaw = 0;
  private lastYawSpeed = 0;
  private left = 0;
  private readonly throat = new Weight(3.6, 0.18);
  private readonly head = new Weight(4.9, 0.15);
  /** Where its feet have swung to. */
  readonly feet = [new Weight(4.4, 0.12), new Weight(4.7, 0.12)];
  private readonly belly = new Weight(5.2, 0.16);
  private readonly crest = new Weight(8, 0.09);
  private readonly back = new Quaternion();
  private readonly sag = new Vector3();
  private readonly tip = new Vector3();
  private readonly euler = new Quaternion();

  constructor() {
    this.y.value = 5;
    this.tilt.speed = 1.5;
    this.roll.speed = -1.2;
    this.yaw = -0.35;
    this.lastYaw = this.yaw;
  }

  update(seconds: number) {
    this.left = min(this.left + seconds, 0.05);
    while (this.left >= STEP) {
      this.left -= STEP;
      this.step();
    }
  }

  private step() {
    // ---- the middle: carried by the hand, or dropped to stand ----
    if (!this.held) {
      this.yaw += this.yawSpeed * STEP;
      this.yawSpeed *= exp(-STEP * 3.2);
      this.pitch *= exp(-STEP * 7);
    }
    const goalX = this.held ? this.hand.x : 0;
    this.x.step(goalX, this.held ? 3.2 : 1.7, this.held ? 0.75 : 0.5);
    if (this.held) this.y.step(0.9 + this.hand.y, 3, 0.8);
    else {
      this.y.speed -= 62 * STEP;
      this.y.value += this.y.speed * STEP;
      if (this.y.value < 0) {
        this.y.value = 0;
        this.y.speed = this.y.speed < -3 ? -this.y.speed * 0.32 : 0;
      }
    }
    this.tilt.step(this.pitch, 3, 0.7);
    this.roll.step(clamp(-this.x.speed * 0.028, -0.5, 0.5), 2.6, 0.55);

    const spin = (this.yaw - this.lastYaw) / STEP;
    this.lag.step(0, 3.4, 0.13, clamp(-(spin - this.lastYawSpeed) / STEP, -400, 400) * 0.55);
    this.lag.value = clamp(this.lag.value, -1.1, 1.1);
    this.lastYaw = this.yaw;
    this.lastYawSpeed = spin;

    this.turn.setFromEuler({ x: this.tilt.value, y: 0, z: this.roll.value });
    this.euler.setFromEuler({ x: 0, y: this.yaw, z: 0 });
    this.turn.multiply(this.euler);
    this.back.copyFrom(this.turn).inverse();
    // it turns about its middle, not its soles
    this.tip.set(0, MIDDLE, 0).applyQuaternion(this.turn);
    this.position.set(this.x.value - this.tip.x, this.y.value + MIDDLE - this.tip.y, -this.tip.z);

    // gravity, less what it already does to a toy standing up
    this.sag.set(0, 1, 0).applyQuaternion(this.turn);
    this.sag.set(this.sag.x * GRAVITY, (this.sag.y - 1) * GRAVITY, this.sag.z * GRAVITY);

    // ---- the limbs ----
    const { neck, legs, jelly, air } = this.data;
    const pull = (w: Weight, rest: number[], reach: number, most: number, k: number) => {
      w.goal.set(rest[0], rest[1], rest[2]).applyQuaternion(this.turn).add(this.position);
      w.step(this.back, this.sag);
      const [x, z] = [w.offset.x / reach, w.offset.z / reach];
      const l = hypot(x, z);
      // bends easily at first and then not at all
      const s = l > 1e-5 ? (most * Math.tanh(l / most)) / l : 1;
      return [x * s * k, z * s * k];
    };
    const n = pull(this.throat, [0, 10.4, 0.1], 2.3, 0.76, 1);
    const p = [0, 13.1, 0.4];
    bend(p, NECK, n[0], n[1]);
    const h = pull(this.head, p, 2.1, 0.82, 1);
    neck[0] = n[0];
    neck[1] = n[1];
    neck[2] = h[0];
    neck[3] = h[1];
    this.feet.forEach((foot, i) => {
      const l = pull(foot, [i ? -0.95 : 0.95, 0.8, 0.5], 1.9, 1.0, this.y.value > 0.05 ? 1 : 0.35);
      const f = this.y.value > 0.05 ? 0.2 : 0.08;
      legs[i * 2] += (l[0] - legs[i * 2]) * f;
      legs[i * 2 + 1] += (l[1] - legs[i * 2 + 1]) * f;
    });
    const b = pull(this.belly, [0, 4.8, -0.6], 1, 0.45, 0.75);
    jelly[0] = b[0];
    jelly[1] = b[1];
    const top = [0, 14.6, 0.6];
    bend(top, NAPE, h[0], h[1]);
    bend(top, NECK, n[0], n[1]);
    const c = pull(this.crest, top, 1, 0.5, 0.9);
    jelly[2] = c[0];
    jelly[3] = c[1];

    // ---- fingers and air ----
    let pinch = 0;
    let dents = 0;
    for (const press of this.presses) {
      if (press.held) {
        press.time += STEP;
        const lean = 0.42 + 0.58 * ease(min(press.time / 0.42, 1));
        press.goal = lean * (press.force < 0 ? 1 : 0.55 + 0.45 * press.force);
        press.depth.step(press.goal, 5.5, 0.85);
        pinch += (press.depth.value * press.most) / 1.25;
      } else dents += (press.goal * press.most) / 1.25;
    }
    const squeezed = pinch - this.lack;
    const missing = max(-squeezed, 0);
    this.flow = squeezed > 0 ? squeezed * 14 : -REFILL * missing ** 0.35;
    this.wait = missing ** 0.65 / (0.65 * REFILL);
    this.lack = squeezed > 0 ? this.lack + this.flow * STEP : max(this.lack + this.flow * STEP, pinch);
    // the dents nobody holds are as deep as the missing air
    const shut = dents > 0 ? max(this.lack - pinch, 0) / dents : 0;
    for (const press of this.presses) {
      if (press.held) continue;
      press.goal *= shut;
      press.depth.step(press.goal, 7, 0.4);
    }
    // it bulges round the fingers, and is sucked thin while it fills, eyes popping
    const suck = min(this.wait / 0.3, 1);
    this.swell.step(clamp(pinch * 0.45 + max(squeezed, 0) * 3 - suck * 0.3, -0.45, 1.1), 6, 0.3);
    this.stare.step(squeezed > 0 ? min(squeezed * 1.5, 0.3) : min(this.wait / 0.55, 1), 9, 0.45);
    air[0] = this.swell.value;
    air[1] = this.stare.value;
    air[2] = this.lag.value;
    air[3] = this.lag.value * -0.35;
  }

  /** Puts a finger in at a point of the rest shape. */
  press(id: number, at: number[], way: number[], force: number): Press {
    const free = this.presses.filter((p) => !p.held);
    const press = free.sort((a, b) => abs(a.depth.value) - abs(b.depth.value))[0] ?? this.presses[0];
    const [radius, most] = grip(at);
    Object.assign(press, { id, held: true, time: 0, force, at, way, radius, most });
    return press;
  }

  /** The rest-shape point under a point of the bent one. Close enough for a fingertip. */
  unbend(p: number[]): number[] {
    const { neck, legs } = this.data;
    const guess = [...p];
    for (let i = 0; i < 6; i++) {
      const q = [...guess];
      if (guess[1] > NECK.root[1]) {
        bend(q, NAPE, neck[2], neck[3]);
        bend(q, NECK, neck[0], neck[1]);
      } else if (guess[1] < LEG.root[1]) {
        const side = guess[0] > 0 ? 0 : 2;
        bend(q, LEG, legs[side], legs[side + 1], side ? -1 : 1);
      }
      for (let k = 0; k < 3; k++) guess[k] += (p[k] - q[k]) * 0.8;
    }
    return guess;
  }
}

/** How wide a finger's dent is and how deep it can go, by where on the toy it is. */
function grip([x, y]: number[]): [number, number] {
  if (y > 11.5) return [0.75, 0.42];
  if (y > 9.2) return [0.62, 0.5];
  if (y < 3.3) return [0.55, 0.38];
  const middle = 1 - clamp((abs(y - 5.4) - 1.2) / 2.8, 0, 1);
  return [0.75 + 0.5 * middle, (0.6 + 0.75 * middle) * (1 - 0.1 * min(abs(x), 1))];
}
