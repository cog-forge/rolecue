import type { Line, SpeechFrame } from "./greeting";
import { Vector3, type Camera } from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { Room } from "./camera";
import type { Sound } from "./timeline";
import { position } from "../motions/limb-ik";

// Short filtered noise bursts and damped resonances, mixed in mono before HRTF.
function foley(
  ctx: AudioContext,
  name: Exclude<Sound, "hello" | "welcome"> | "air" | "city",
) {
  const loop = name === "air" || name === "city";
  const length = loop
    ? 5
    : name === "pen"
      ? 1.68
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
      case "left":
      case "right":
        data[i] =
          tap(0, name === "left" ? 94 : 102, 23) * 0.53 +
          tap(0.087, 143, 36) * 0.26;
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
      case "pen":
        data[i] =
          (noise - mid) * 0.021 * envelope * (0.55 + 0.45 * tone(7 + tone(3)));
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
  private speaking?: {
    source: AudioBufferSourceNode;
    line: Line;
    start: number;
  };
  private voice = this.ctx.createPanner();
  private analyser = this.ctx.createAnalyser();
  private samples = new Float32Array(512);
  private abort = new AbortController();
  private ambient = false;
  private pendingWelcome = false;
  constructor(preview = true) {
    const ctx = this.ctx;
    this.master.gain.value = 0.74;
    this.master.connect(ctx.destination);
    this.voice.panningModel = "HRTF";
    this.voice.refDistance = 2;
    this.analyser.fftSize = this.samples.length;
    this.analyser.connect(this.voice).connect(this.master);
    void ctx.resume().catch(() => {});
    if (!preview) return;
    for (const key of ["hello", "welcome"]) {
      void fetch("/intro/" + key + ".mp3", { signal: this.abort.signal })
        .then((r) => r.arrayBuffer())
        .then((bytes) => ctx.decodeAudioData(bytes))
        .then((buffer) => {
          this.buffers.set(key, buffer);
          // A direct skip may beat the local audio decoder.
          if (
            key === "welcome" &&
            this.pendingWelcome &&
            !this.abort.signal.aborted
          ) {
            this.pendingWelcome = false;
            this.play("welcome", new Vector3());
          }
        })
        .catch(() => {
          /* silent preview */
        });
    }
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
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    const speech = name === "hello" || name === "welcome";
    if (!speech && !this.buffers.has(name))
      this.buffers.set(name, foley(ctx, name));
    const buffer = this.buffers.get(name);
    if (!buffer) {
      if (name === "welcome") this.pendingWelcome = true;
      return;
    }
    source.buffer = buffer;
    source.loop = name === "air" || name === "city";
    const panner = speech ? this.voice : ctx.createPanner();
    if (speech) {
      source.connect(this.analyser);
      this.speaking = { source, line: name, start: ctx.currentTime };
    } else {
      panner.panningModel = "HRTF";
      panner.refDistance = 1.65;
      panner.setPosition(at.x, at.y, at.z);
      source.connect(panner).connect(this.master);
    }
    this.sources.add(source);
    source.onended = () => {
      if (this.speaking?.source === source) this.speaking = undefined;
      this.sources.delete(source);
      source.disconnect();
      if (!speech) panner.disconnect();
    };
    source.start();
  }
  update(camera: Camera, room: Room, model: VRM, face: Vector3, cues: Sound[]) {
    const listener = this.ctx.listener;
    const p = camera.position,
      f = camera.getWorldDirection(new Vector3());
    listener.setPosition(p.x, p.y, p.z);
    listener.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    this.voice.setPosition(face.x, face.y, face.z);
    if (!this.ambient) {
      this.play("air", p.clone().add(new Vector3(0, 2, 0)));
      this.play("city", room.window ?? room.focus);
      this.ambient = true;
    }
    for (const cue of cues) {
      const bone = (side: "leftFoot" | "rightFoot" | "rightHand" | "chest") =>
        position(model.humanoid.getNormalizedBoneNode(side) ?? model.scene);
      const at =
        cue === "left"
          ? bone("leftFoot")
          : cue === "right"
            ? bone("rightFoot")
            : cue === "chair"
              ? room.seat
              : cue === "pen" || cue === "paper"
                ? bone("rightHand")
                : cue === "fabric"
                  ? bone("chest")
                  : position(room.lever);
      this.play(cue, at);
    }
    return this.speechFrame();
  }
  speechFrame(): SpeechFrame | undefined {
    if (!this.speaking) return;
    const { line, start } = this.speaking;
    this.analyser.getFloatTimeDomainData(this.samples);
    let energy = 0;
    for (const s of this.samples) energy += s * s;
    return {
      line,
      ms: 1000 * (this.ctx.currentTime - start),
      amplitude: Math.min(0.75, Math.sqrt(energy / this.samples.length) * 5),
    };
  }
  stop() {
    this.speaking = undefined;
    for (const source of this.sources) source.stop();
    this.sources.clear();
    this.pendingWelcome = false;
    this.ambient = false;
  }
  dispose() {
    this.stop();
    this.abort.abort();
    void this.ctx.close();
  }
}
