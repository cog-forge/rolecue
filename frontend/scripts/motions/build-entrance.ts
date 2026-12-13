/** bun scripts/motions/build-entrance.ts ~/Downloads/Mixamo ~/Downloads
 * Bake absolute normalized poses. Overlap in frames at 30 Hz, not VRM delta clips.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Quaternion, Vector3, MathUtils } from "three";
import { sampleMixamo, buildMixamoClip, type Sampled } from "./convert-mixamo";
import { encodeVrma } from "./vrma-writer";

const fps = 30;
const [folder, gestures = folder] = process.argv.slice(2);
if (!folder) throw new Error("Expected a Mixamo FBX folder");
const root: Vector3[] = [];
const bones: Sampled["bones"] = new Map();
async function append(
  file: string,
  overlap: number,
  start = 0,
  end?: number,
  orientation: "entry" | "chair" | "seated" = "entry",
) {
  const bytes = await readFile(
    join(file === "Standing Greeting" ? gestures : folder, file + ".fbx"),
  );
  const take = sampleMixamo(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    { fps, fullBody: true, start, end },
  );
  const first = root.length ? root.length - 1 - overlap : 0;
  const seated = orientation === "seated";
  const facing = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    orientation !== "entry" ? Math.PI / 2 : 0,
  );
  const positions = take.root!.map((p) =>
    new Vector3().fromArray(p).applyQuaternion(facing),
  );
  const mid = Math.floor(overlap / 2);
  const offset = root.length
    ? root[first + mid].clone().sub(positions[mid])
    : new Vector3();
  if (!seated) offset.y = 0;
  for (const [i, p] of positions.entries()) {
    const k = first + i;
    const blend = overlap ? MathUtils.smoothstep(i, 0, overlap) : 1;
    p.add(offset);
    if (root[k]) root[k].lerp(p, blend);
    else root.push(p);
    for (const [name, samples] of take.bones) {
      const q = samples[i];
      // Keep the shoulders open and bring the source's downward gaze up
      // toward the candidate, retaining a little motion along the spine.
      if (
        seated &&
        ["hips", "spine", "chest", "upperChest", "neck", "head"].includes(name)
      )
        q.slerp(
          new Quaternion(),
          name === "head" || name === "neck" ? 0.92 : 0.66,
        );
      if (seated && name === "head")
        q.premultiply(
          new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.126),
        );
      if (file === "Standing Greeting") {
        // Bring the gaze down and move the raised palm clear of the temple.
        const w =
          MathUtils.smoothstep(i, 8, 27) *
          (1 - MathUtils.smoothstep(i, 71, 95));
        if (name === "head" || name === "neck")
          q.slerp(new Quaternion(), 0.72 * w);
        if (name === "rightUpperArm")
          q.premultiply(
            new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.27 * w),
          );
        if (name === "rightHand")
          q.premultiply(
            new Quaternion().setFromAxisAngle(
              new Vector3(0, 0, 1),
              0.21 * w * Math.sin((i - 27) * 0.26),
            ),
          );
      }
      if (name === "hips") q.premultiply(facing);
      let track = bones.get(name);
      if (!track) bones.set(name, (track = []));
      if (track[k]) track[k].slerp(q, blend);
      // Later overlaps mutate the destination. Keep the source cycle pristine.
      else track.push(q.clone());
    }
  }
  return take;
}
await append("Open Door Outwards", 0);
const walk = await append("Walking", 3);
await append("Stop Walking", 3, 0, 2.2);
await append("Left Turn", 6);
await append("Standing Greeting", 6, 1.05, 4.35, "chair");
await append("Sitting-Talk-1", 9, 0.7, 4.4, "chair");
await append("Seated-Idle-3", 18, 0, 2.8, "seated");
const last = root.length - 1;
// Pin the seam explicitly. Quaternion key reduction would otherwise move
// frame 433 away from the final sample, especially on long spine chains.
const loop = 433;
if (last !== 497)
  throw new Error(
    "Unexpected take duration. Recheck entrance contact frames before exporting.",
  );
for (const [bone, track] of bones) {
  if (track.length !== root.length) throw new Error("Inconsistent Mixamo rig");
  // Release the door once. Synchronize the forward take to alternating
  // heel strikes every 17 frames, then hand off to the braking take.
  const cycle = walk.bones.get(bone)!;
  for (let i = 39; i < 157; i++) {
    const phase =
      (((((i - 121 + 3) % 34) + 34) % 34) * (cycle.length - 1)) / 34;
    const j = Math.floor(phase);
    const swing = cycle[j].clone().slerp(cycle[j + 1], phase - j);
    track[i].slerp(
      swing,
      MathUtils.smoothstep(i, 39, 62) * (1 - MathUtils.smoothstep(i, 146, 157)),
    );
  }
  // Sitting-Talk-1 starts acting out a conversation after touching down.
  // Settle the torso before that head tilt while the feet stay planted.
  if (["hips", "spine", "chest", "upperChest", "neck", "head"].includes(bone))
    for (let i = 373; i < loop; i++)
      track[i].slerp(track[loop], MathUtils.smoothstep(i, 373, 400));
  for (let i = last - 15; i <= last; i++)
    track[i].slerp(track[loop], MathUtils.smoothstep(i, last - 15, last));
}
for (let i = last - 15; i <= last; i++)
  root[i].lerp(root[loop], MathUtils.smoothstep(i, last - 15, last));
const clip = buildMixamoClip(
  "entrance",
  { fps, duration: last / fps, bones },
  { tolerance: 0.004, keepFrame: loop },
);
clip.hipsTranslation = {
  times: root.map((_, i) => i / fps),
  values: root.flatMap((v) => v.toArray()),
};
const result = encodeVrma(clip);
console.log({ loop, last, bytes: result.length });
await writeFile(
  join(import.meta.dirname, "../../public/motions/entrance.vrma"),
  result,
);
