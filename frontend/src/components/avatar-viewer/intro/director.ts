import { applyGreeting } from "./greeting";
import { MathUtils, type Camera } from "three";
import type { VRM } from "@pixiv/three-vrm";
import { reach, position } from "../motions/limb-ik";
import { seatedAt } from "../motions/entrance";
import {
  chairOffset,
  cuesBetween,
  duration,
  motionTime,
  type Sound,
} from "./timeline";
import { eyeContact, SeatedCamera, type Room } from "./camera";
import { SpatialAudio } from "./audio";

export class IntroDirector {
  readonly rig = new SeatedCamera();
  audio?: SpatialAudio;
  time = 0;
  playing = true;
  notes: number | null = null;
  private cues: Sound[] = [];
  private snap = true;
  private finished = false;
  private resumed = false;
  constructor(
    public reduced: boolean,
    private onReady: () => void,
    private preview = true,
  ) {
    if (reduced) this.time = duration;
  }
  // Called directly from a user gesture, outside the React render cycle.
  enableAudio() {
    try {
      this.audio = new SpatialAudio(this.preview);
    } catch {
      /* Web Audio is optional. */
    }
  }
  seek(time: number, playing = false) {
    this.audio?.stop();
    this.audio?.pause(!playing);
    this.time = this.reduced ? duration : MathUtils.clamp(time, 0, duration);
    this.notes = null;
    this.playing = playing;
    this.finished = false;
    this.rig.pointer.set(0, 0);
    this.snap = true;
  }
  setPlaying(value: boolean) {
    this.resumed = value && !this.playing;
    this.audio?.pause(!value);
    this.playing = value;
  }
  write() {
    if (this.notes !== null) {
      this.setPlaying(true);
      return;
    }
    if (this.time < duration) this.seek(duration, true);
    else this.setPlaying(true);
    this.notes = 6.9;
    this.finished = true;
  }
  advance(dt: number) {
    // The first demand frame can include the entire time spent paused.
    const step =
      this.playing && !this.snap && !this.resumed ? Math.min(dt, 0.25) : 0;
    const before = this.time;
    this.time += step;
    this.cues = cuesBetween(before, this.time);
    if (!this.preview)
      this.cues = this.cues.filter(
        (sound) => sound !== "hello" && sound !== "welcome",
      );
    if (this.notes !== null) {
      this.cues.push(...cuesBetween(this.notes, this.notes + step, true));
      this.notes += step;
      if (this.notes >= 14.5) this.notes = null;
    }
    return motionTime(this.time);
  }
  poseTime(motion: number) {
    return this.notes !== null
      ? seatedAt + this.notes
      : Math.min(motion, seatedAt);
  }
  render(camera: Camera, room: Room, model: VRM, motion: number, dt: number) {
    if (room.chair) {
      const offset = chairOffset(motion);
      room.chair.position.x = offset;
      const grip =
        MathUtils.smoothstep(motion, 10.55, 11.15) *
        (1 - MathUtils.smoothstep(motion, 11.95, 12.6));
      if (grip) {
        const rig = model.humanoid;
        const upper = rig.getNormalizedBoneNode("rightUpperArm")!,
          lower = rig.getNormalizedBoneNode("rightLowerArm")!,
          hand = rig.getNormalizedBoneNode("rightHand")!;
        const target = room.arms[1].clone();
        target.x += offset + 0.09;
        target.y += 0.035;
        reach(upper, lower, hand, position(hand).lerp(target, grip));
      }
    }
    const writing =
      this.notes === null
        ? 0
        : MathUtils.smoothstep(this.notes, 7, 7.95) *
          (1 - MathUtils.smoothstep(this.notes, 13.05, 14));
    const face = eyeContact(model, room, this.time, writing);
    // Keep the final live shot still even as the interviewer nods or breathes.
    // A seek (including Skip) clears finished and frames the seated pose once.
    const exposure =
      !this.preview && this.finished
        ? this.rig.exposure
        : this.rig.update(
            camera,
            room,
            face,
            this.time,
            this.playing && !this.resumed ? Math.min(dt, 0.25) : 0,
            this.snap,
            this.reduced,
          );
    this.snap = false;
    this.resumed = false;
    const speech = this.playing
      ? this.audio?.update(camera, room, model, face, this.cues)
      : this.audio?.speechFrame();
    if (this.preview) applyGreeting(model, speech);
    if (this.playing && !this.finished && this.time >= duration) {
      this.finished = true;
      this.onReady();
    }
    return exposure;
  }
}
