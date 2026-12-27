import {
  CatmullRomCurve3,
  MathUtils,
  PerspectiveCamera,
  Vector2,
  Vector3,
  type Camera,
} from "three";
import type { Room } from "../rooms/interior";
import { duration } from "./timeline";

const smooth = MathUtils.smoothstep;

/** Metres walked at a moment, as a share of the whole way. The Candidate waits for the door. */
const PACE = [
  [0, 0],
  [0.95, 0.15],
  [1.6, 0.175],
  [2.2, 0.205],
  [3, 0.36],
  [4, 0.62],
  [5, 0.83],
  [5.8, 0.93],
  [7.3, 1],
] as const;

/** A smooth line through the pace that never goes back (Fritsch and Carlson). */
export function walked(time: number) {
  const last = PACE.length - 1;
  if (time <= 0) return 0;
  if (time >= PACE[last][0]) return 1;
  const slope = (i: number) =>
    (PACE[i + 1][1] - PACE[i][1]) / (PACE[i + 1][0] - PACE[i][0]);
  const tangent = (i: number) => {
    if (i === 0) return slope(0);
    if (i === last) return 0;
    const [a, b] = [slope(i - 1), slope(i)];
    return (2 * a * b) / (a + b);
  };
  const i = PACE.findIndex(([at]) => at > time) - 1;
  const [from, low] = PACE[i];
  const [to, high] = PACE[i + 1];
  const h = to - from;
  const u = (time - from) / h;
  return (
    low * (1 + 2 * u) * (1 - u) ** 2 +
    tangent(i) * h * u * (1 - u) ** 2 +
    high * u * u * (3 - 2 * u) +
    tangent(i + 1) * h * u * u * (u - 1)
  );
}

/** Eyes of somebody of average height. The room says where they are once seated. */
const EYES = 1.6;

/** The eyes of the Candidate: from the corridor through the door to the chair, and then at rest. */
export class Walk {
  /** Where the mouse is, from -1 to 1. */
  readonly pointer = new Vector2();
  private readonly lean = new Vector2();
  private readonly path: CatmullRomCurve3;
  private readonly gaze = new Vector3();
  private readonly aim = new Vector3();

  constructor(private readonly room: Room) {
    const { hinge, spindle, candidate } = room;
    const door = hinge.x + spindle.x * 0.53;
    const at = (x: number, z: number) => new Vector3(x, EYES, z);
    this.path = new CatmullRomCurve3(
      [
        at(door + 0.05, hinge.z - 1.75),
        at(door + 0.03, hinge.z - 0.86),
        at(door + 0.02, hinge.z + 0.35),
        at(door + 0.5, hinge.z + 1.45),
        at(door + 1.3, hinge.z + 2.45),
        at(candidate.x - 0.33, candidate.z - 0.42),
        at(candidate.x, candidate.z),
      ],
      false,
      "centripetal",
    );
  }

  /**
   * Places the camera. `fov` is the lens of the seated view, `face` where the interviewer's eyes are.
   */
  place(
    camera: Camera,
    time: number,
    dt: number,
    face: Vector3,
    fov: number,
    { snap = false, still = false } = {},
  ) {
    const { room, gaze, aim } = this;
    const here = this.path.getPointAt(walked(time));
    const sat = smooth(time, 5.9, 7.35);
    const walking = Math.min(
      1,
      ((walked(time + 0.05) - walked(time - 0.05)) / 0.1) * 5,
    );
    here.y = MathUtils.lerp(EYES, room.candidate.y, sat);
    if (!still) {
      // Steps: up and down with each one, and a little from side to side.
      const step = Math.PI * 1.96 * time;
      here.y += 0.011 * walking * Math.sin(2 * step) * (1 - sat);
      here.x += 0.006 * walking * Math.sin(step) * (1 - sat);
      // Breath of somebody who sits.
      here.y += 0.0018 * Math.sin(time * 1.52) * sat;
    }

    // First the handle, then whoever is behind the door, and at last the usual view of the desk.
    const handle = room.hinge.clone().add(room.spindle);
    handle.x -= 0.24;
    handle.y += 0.4;
    aim.copy(handle).lerp(face, smooth(time, 1.75, 2.9));
    // Down to the chair while sitting, as everybody does.
    const down = smooth(time, 5.7, 6.3) * (1 - smooth(time, 6.5, 7.3));
    aim.lerp(room.desk ?? room.focus, 0.42 * down);
    aim.lerp(room.focus, smooth(time, 6.7, duration - 0.15));
    aim.sub(here).normalize();
    gaze.lerp(aim, snap || still ? 1 : 1 - Math.exp(-dt * 7.5)).normalize();

    this.lean.lerp(this.pointer, snap || still ? 1 : 1 - Math.exp(-dt * 3));
    const free = smooth(time, duration - 1, duration);
    if (!still) {
      // As if the Candidate moved in the chair. It shows that the room is deep.
      here.z -= this.lean.x * 0.045 * free;
      here.y -= this.lean.y * 0.02 * free;
    }
    camera.position.copy(here);
    camera.lookAt(here.add(gaze));
    if (!(camera instanceof PerspectiveCamera)) return;
    // A phone is narrow: open the lens until both hands of the interviewer fit.
    const distance = room.candidate.distanceTo(room.focus);
    const needed = MathUtils.radToDeg(
      2 * Math.atan(0.4 / Math.max(camera.aspect, 0.3) / distance),
    );
    const seated = Math.max(fov, Math.min(needed, 62));
    const wide = Math.max(52, Math.min(needed, 66));
    const lens = MathUtils.lerp(wide, seated, smooth(time, 5.4, 7.7));
    const next =
      time >= duration && !snap
        ? MathUtils.damp(camera.fov, lens, 5, dt)
        : lens;
    if (Math.abs(camera.fov - next) < 0.001) return;
    camera.fov = next;
    camera.updateProjectionMatrix();
  }
}
