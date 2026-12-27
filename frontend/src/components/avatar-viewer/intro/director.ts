import { MathUtils } from "three";
import { SpatialAudio } from "./audio";
import { cuesBetween, duration, type Sound } from "./timeline";

/** The one clock of the entrance. */
export class IntroDirector {
  audio?: SpatialAudio;
  time = 0;
  playing = true;
  /** The next frame starts from where it is, without anything that eases in. */
  private snap = true;
  sounds: Sound[] = [];
  private finished = false;

  constructor(
    public reduced: boolean,
    private onReady: () => void,
  ) {
    if (reduced) this.time = duration;
  }
  enableAudio() {
    try {
      this.audio = new SpatialAudio();
    } catch {
      /* Web Audio is optional. */
    }
  }
  seek(time: number, playing = false) {
    this.audio?.stop();
    this.audio?.pause(!playing);
    this.time = this.reduced ? duration : MathUtils.clamp(time, 0, duration);
    this.playing = playing;
    this.finished = false;
    this.snap = true;
  }
  setPlaying(value: boolean) {
    this.audio?.pause(!value);
    // The first frame after a pause includes the whole pause.
    if (value && !this.playing) this.snap = true;
    this.playing = value;
  }
  /** Puts everything where it belongs in the next frame, for example after a change of the view. */
  settle() {
    this.snap = true;
  }
  /**
   * Moves the clock. Time goes on after the end, for the breath of the seated view. The first frame and
   * the first one after a jump stand still: they carry the time that was spent loading.
   */
  advance(dt: number) {
    const { snap } = this;
    this.snap = false;
    const step = this.playing && !snap ? Math.min(dt, 0.25) : 0;
    this.sounds = cuesBetween(this.time, this.time + step);
    this.time += step;
    if (this.playing && !this.finished && this.time >= duration) {
      this.finished = true;
      this.onReady();
    }
    return { step, snap };
  }
}
