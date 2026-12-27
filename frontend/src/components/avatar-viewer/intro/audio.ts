import { Vector3, type Camera } from "three";
import type { Room } from "../rooms/interior";
import type { Sound } from "./timeline";

// Short filtered noise bursts and damped resonances, mixed in mono before HRTF.
function foley(ctx: AudioContext, name: Sound | "air" | "city") {
  const loop = name === "air" || name === "city";
  const length = loop
    ? 5
    : name === "swing"
      ? 1.3
      : name === "chair"
        ? 0.65
        : 0.38;
  const b = ctx.createBuffer(
    1,
    Math.ceil(ctx.sampleRate * length),
    ctx.sampleRate,
  );
  const data = b.getChannelData(0);
  let low = 0,
    mid = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / ctx.sampleRate;
    const noise = Math.random() * 2 - 1;
    low += (noise - low) * 0.022;
    mid += (noise - mid) * 0.27;
    const tone = (hz: number) => Math.sin(2 * Math.PI * hz * t);
    const tap = (offset: number, freq: number, decay: number) =>
      t < offset
        ? 0
        : Math.exp(-(t - offset) * decay) *
          (0.5 * mid + 0.24 * tone(freq) + 0.13 * tone(freq * 1.57));
    const envelope = Math.sin((Math.PI * t) / length);
    switch (name) {
      case "air":
        data[i] = low * 0.055 + tone(60) * 0.001;
        break;
      case "city":
        data[i] =
          low * (0.08 + 0.04 * tone(0.2)) +
          0.005 * tone(139 + 0.4 * tone(0.2)) * envelope;
        break;
      case "step":
        data[i] = tap(0, 98, 23) * 0.5 + tap(0.087, 143, 36) * 0.24;
        break;
      case "carpet":
        data[i] = tap(0, 74, 30) * 0.3 + mid * 0.03 * envelope;
        break;
      case "lever":
        data[i] = 0.46 * tap(0, 962, 45) + 0.53 * tap(0.095, 472, 31);
        break;
      case "shut":
        data[i] = 0.8 * tap(0, 76, 17) + 0.33 * tap(0.026, 642, 46);
        break;
      case "swing":
        data[i] = envelope * (0.15 * low + 0.014 * tone(177 + 6 * tone(0.75)));
        break;
      case "chair":
        data[i] =
          envelope * (0.28 * low + 0.025 * tone(94 + 5 * tone(3))) +
          0.18 * tap(0.48, 126, 22);
        break;
      case "fabric":
        data[i] = mid * 0.043 * envelope;
        break;
      case "paper":
        data[i] = (noise - mid) * 0.046 * envelope * (0.65 + 0.35 * tone(13));
        break;
    }
  }
  return b;
}

export class SpatialAudio {
  private ctx = new AudioContext();
  private master = this.ctx.createGain();
  private buffers = new Map<string, AudioBuffer>();
  private sources = new Set<AudioBufferSourceNode>();
  private ambient = false;
  constructor() {
    this.master.gain.value = 0.74;
    this.master.connect(this.ctx.destination);
    void this.ctx.resume().catch(() => {});
  }
  pause(value: boolean) {
    void (value ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }
  mute(value: boolean) {
    this.master.gain.setTargetAtTime(
      value ? 0 : 0.74,
      this.ctx.currentTime,
      0.012,
    );
  }
  private play(name: Sound | "air" | "city", at: Vector3) {
    const { ctx } = this;
    const buffer = this.buffers.get(name) ?? foley(ctx, name);
    this.buffers.set(name, buffer);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = name === "air" || name === "city";
    const panner = ctx.createPanner();
    panner.panningModel = "HRTF";
    panner.refDistance = 1.65;
    panner.setPosition(at.x, at.y, at.z);
    source.connect(panner).connect(this.master);
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
      panner.disconnect();
    };
    source.start();
  }
  update(camera: Camera, room: Room, sounds: Sound[]) {
    const { listener } = this.ctx;
    const p = camera.position,
      f = camera.getWorldDirection(new Vector3());
    listener.setPosition(p.x, p.y, p.z);
    listener.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    if (!this.ambient) {
      this.play("air", p.clone().add(new Vector3(0, 2, 0)));
      this.play("city", room.window ?? room.focus);
      this.ambient = true;
    }
    for (const sound of sounds) {
      const own = p.clone();
      // Feet, chair and clothes are the Candidate's own.
      if (sound === "step" || sound === "carpet") own.y = 0.05;
      else own.y -= 0.6;
      const door = sound === "lever" || sound === "swing" || sound === "shut";
      this.play(sound, door ? room.lever.getWorldPosition(new Vector3()) : own);
    }
  }
  stop() {
    for (const source of this.sources) source.stop();
    this.sources.clear();
    this.ambient = false;
  }
  dispose() {
    this.stop();
    void this.ctx.close();
  }
}
