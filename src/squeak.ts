/**
 * Its voice, cut from the video. Squeezed air slips out with a wheeze, and a held squeeze is silent. The scream is the
 * air coming back in: it holds while the toy fills, then drops to a sigh for the last of it.
 */
const TAKES = [
  { squeal: "squeal-1", sigh: "sigh-1", start: 0, loop: [0.138, 0.618] },
  // opens on a low groan, which a short scream skips
  { squeal: "squeal-2", sigh: "sigh-2", start: 0.235, loop: [0.305, 0.7] },
];
const NAMES = [...TAKES.flatMap(({ squeal, sigh }) => [squeal, sigh]), "wheeze"];
/** How fast the air came back in the video, which is where the sounds play as they were recorded. */
const RECORDED = 1.33;

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class Squeak {
  private readonly files = NAMES.map(async (name) => (await fetch(`sound/${name}.wav`)).arrayBuffer());
  private readonly sounds = new Map<string, AudioBuffer>();
  private context?: AudioContext;
  private master?: GainNode;
  private wheeze?: Voice;
  private scream?: Voice;
  private take = TAKES[1];
  /** How fast the air came at the start of this scream. 1 is as in the video. */
  private rush = 0;
  /** Seconds before the end that the scream drops to a sigh, or 0 once it has. */
  private drop = 0;
  private last = 0;
  private quiet = false;

  /** Browsers let a page make sound only from a press or a key. */
  async wake() {
    if (this.context) {
      if (this.context.state !== "running") await this.context.resume();
      return;
    }
    const context = new AudioContext({ latencyHint: "interactive" });
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = this.quiet ? 0 : 0.8;
    this.master.connect(context.destination);
    void context.resume();
    await Promise.all(
      this.files.map(async (file, i) => {
        this.sounds.set(NAMES[i], await context.decodeAudioData((await file).slice(0)));
      }),
    );
  }

  set muted(value: boolean) {
    this.quiet = value;
    if (this.context) this.master?.gain.setTargetAtTime(value ? 0 : 0.8, this.context.currentTime, 0.02);
  }

  /** Follows the air: `flow` above 0 going out and below 0 coming in, and `wait` seconds until the toy is full. */
  update(flow: number, wait: number) {
    const now = this.context?.currentTime ?? 0;
    if (flow > 0.4) {
      this.wheeze ??= this.play("wheeze", 0, 0.9 + 0.2 * Math.random());
      this.wheeze?.gain.gain.setTargetAtTime(0.05 * Math.min(flow, 3), now, 0.02);
    } else if (flow < 0.1) this.wheeze = undefined;

    if (wait > 0.12 && (!this.scream || wait > this.last + 0.12)) this.start(-flow / RECORDED, wait);
    this.last = wait;
    if (!this.scream) return;
    if (wait < 0.03) {
      this.hush(this.scream, 0.04);
      this.scream = undefined;
    } else if (wait < this.drop) {
      this.hush(this.scream, 0.045);
      this.scream = this.play(this.take.sigh, loudness(this.rush) * 0.6, pitch(this.rush));
      this.drop = 0;
    } else if (this.drop) {
      this.scream.source.playbackRate.setTargetAtTime(pitch(this.rush * 0.8 - (flow / RECORDED) * 0.2), now, 0.03);
    }
  }

  private start(rush: number, wait: number) {
    this.hush(this.scream, 0.03);
    this.take = TAKES[(TAKES.indexOf(this.take) + 1) % TAKES.length];
    const { squeal, sigh, start, loop } = this.take;
    this.scream = this.play(squeal, loudness(rush), pitch(rush), wait > 1 ? 0 : start);
    if (!this.scream || !this.context) return;
    Object.assign(this.scream.source, { loop: true, loopStart: loop[0], loopEnd: loop[1] });
    // a page left in the background stops updating, and must not scream for ever
    this.scream.source.stop(this.context.currentTime + wait + 0.5);
    this.rush = rush;
    this.drop = Math.min(this.sounds.get(sigh)!.duration / pitch(rush), wait * 0.48);
  }

  private play(name: string, volume: number, rate = 1, from = 0): Voice | undefined {
    const buffer = this.sounds.get(name);
    if (!buffer || !this.context || !this.master) return undefined;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    gain.gain.value = volume;
    source.connect(gain).connect(this.master);
    source.start(0, from);
    return { source, gain };
  }

  private hush(voice: Voice | undefined, seconds: number) {
    if (!voice || !this.context) return;
    voice.gain.gain.cancelScheduledValues(this.context.currentTime);
    voice.gain.gain.setTargetAtTime(0, this.context.currentTime, seconds / 2);
    voice.source.stop(this.context.currentTime + seconds * 4);
  }
}

/** The faster the air, the higher and louder. */
const pitch = (rush: number) => 0.55 + 0.45 * rush;
const loudness = (rush: number) => Math.min(0.85 * rush * rush, 1);
