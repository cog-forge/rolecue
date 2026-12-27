// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { AvatarPerformance } from "@/components/avatar-viewer/avatar-director";
import {
  gestures,
  handsAt,
  rests,
  type GestureName,
} from "@/components/avatar-viewer/body/gestures";
import { SeatedBody } from "@/components/avatar-viewer/body/seated-body";
import { rig, seeded } from "./rig";

const seat = {
  cushion: new Vector3(-0.1, 0.473, 4.483),
  desk: new Vector3(0.2075, 0.7685, 4.483),
  paper: new Vector3(0.392, 0.79, 4.758),
};
const eye = new Vector3(1.79, 1.294, 4.483);
const step = 1 / 30;
const idle: AvatarPerformance = { state: "idle" };

function seated({ scale = 1, still = false, old = false } = {}) {
  const person = rig(scale, old ? "0" : "1");
  const body = new SeatedBody(person.vrm, seat, still, seeded(7));
  body.settle(idle, eye);
  const run = (seconds: number, input: AvatarPerformance, frame?: () => void) =>
    Array.from({ length: Math.round(seconds / step) }, () => {
      body.update(step, input, eye);
      frame?.();
    });
  return { ...person, body, run };
}

describe("a seated interviewer", () => {
  it.each([
    ["small", { scale: 0.88 }],
    ["average", {}],
    ["tall", { scale: 1.1 }],
    ["from a VRM 0 file", { old: true }],
  ])("faces the Candidate with both hands on the desk: %s", (_, options) => {
    const { at } = seated(options);
    // Facing +X, the left hand is towards the door (-Z).
    expect(at("leftHand").z).toBeLessThan(at("rightHand").z);
    for (const side of ["left", "right"] as const) {
      const hand = at(`${side}Hand`);
      expect(hand.y).toBeGreaterThan(seat.desk.y + 0.015);
      expect(hand.y).toBeLessThan(seat.desk.y + 0.1);
      expect(hand.x).toBeGreaterThan(seat.desk.x);
      expect(at(`${side}LowerArm`).y).toBeLessThan(at(`${side}UpperArm`).y);
    }
    // The knees are ahead, and nobody sinks into the cushion.
    expect(at("leftLowerLeg").x).toBeGreaterThan(at("hips").x + 0.25);
    expect(at("hips").y).toBeGreaterThan(seat.cushion.y);
  });

  it("never tears an arm or drives a hand through the desk", () => {
    const { at, body, run } = seated();
    const upper = at("leftUpperArm").distanceTo(at("leftLowerArm"));
    for (const name of Object.keys(gestures) as GestureName[]) {
      body.play(name);
      run(3.4, idle, () => {
        for (const side of ["left", "right"] as const) {
          expect(
            at(`${side}UpperArm`).distanceTo(at(`${side}LowerArm`)),
          ).toBeCloseTo(upper, 4);
          expect(at(`${side}Hand`).y).toBeGreaterThan(seat.desk.y);
        }
      });
    }
  });

  it("moves without a jump while an interview goes on", () => {
    const { at, run } = seated();
    let hand = at("rightHand");
    let head = at("head");
    let moved = 0;
    const smooth = () => {
      const next = at("rightHand");
      // 3 m/s is faster than anybody gestures at a desk.
      expect(next.distanceTo(hand) / step).toBeLessThan(3);
      expect(at("head").distanceTo(head) / step).toBeLessThan(1);
      moved += next.distanceTo(hand);
      hand = next;
      head = at("head");
    };
    run(12, { state: "speaking" }, smooth);
    // A voice without word times still comes with hands.
    expect(moved).toBeGreaterThan(0.5);
    run(20, { state: "listening", candidateSpeaking: true }, smooth);
    run(4, { state: "processing" }, smooth);
    run(3, { state: "speaking" }, smooth);
  });

  it("gestures on the words of the line that is heard", () => {
    const { at, run } = seated();
    const audio = { paused: false, ended: false, currentTime: 0 };
    const words = "Tell me about the hardest production problem you solved"
      .split(" ")
      .map((text, i) => ({ text, offset_ms: i * 420, duration_ms: 380 }));
    const speech = {
      audio: audio as HTMLAudioElement,
      words,
      text: words.map(({ text }) => text).join(" ") + "?",
    };
    const height = () => Math.max(at("leftHand").y, at("rightHand").y);
    const resting = height();
    let highest = 0;
    run(2, { state: "speaking", speech }, () => {
      audio.currentTime += step;
      highest = Math.max(highest, height());
    });
    expect(highest).toBeGreaterThan(resting + 0.05);
    // Paused audio starts nothing new.
    audio.paused = true;
    run(4, { state: "speaking", speech });
    expect(height()).toBeLessThan(resting + 0.03);
  });

  it("writes on the notebook while an answer is processed, and puts the pen back", () => {
    const { body, run } = seated();
    const lying = body.pen.tip.clone();
    expect(lying.distanceTo(seat.paper)).toBeLessThan(0.15);
    run(2.5, { state: "processing" });
    expect(body.pen.tip.distanceTo(seat.paper)).toBeLessThan(0.05);
    expect(body.look.y).toBeLessThan(1.1);
    const tips = new Set<string>();
    run(1, { state: "processing" }, () => tips.add(body.pen.tip.z.toFixed(3)));
    expect(tips.size).toBeGreaterThan(5);
    run(3, idle);
    expect(body.pen.tip.distanceTo(lying)).toBeLessThan(0.005);
  });

  it("looks up at somebody in the door, further than the neck alone can turn", () => {
    const { vrm, body } = seated();
    const door = new Vector3(-0.05, 1.6, 1);
    for (let i = 0; i < 60; i++) body.update(step, idle, door);
    const gaze = vrm.humanoid
      .getNormalizedBoneNode("head")!
      .getWorldDirection(new Vector3());
    // From +X most of the way to -Z.
    expect(gaze.z).toBeLessThan(-0.7);
    expect(body.look.distanceTo(door)).toBeLessThan(0.6);
  });

  it("sits still with reduced motion", () => {
    const { at, body, run } = seated({ still: true });
    const before = at("rightHand");
    body.play("greet");
    run(6, { state: "speaking" });
    run(3, { state: "processing" });
    expect(at("rightHand").distanceTo(before)).toBeLessThan(0.02);
  });

  it("gives the model back as it was", () => {
    const { vrm, body } = seated();
    body.dispose();
    expect(vrm.scene.position.length()).toBe(0);
    expect(vrm.scene.rotation.y).toBeCloseTo(0);
  });
});

it("begins and ends every gesture exactly where the hands wait", () => {
  for (const name of Object.keys(gestures) as GestureName[])
    for (const rest of Object.values(rests)) {
      expect(handsAt(name, rest, 0)).toEqual(rest);
      const end = handsAt(name, rest, gestures[name].length);
      for (const side of ["left", "right"] as const)
        for (const [key, value] of Object.entries(end[side]))
          expect(value).toBeCloseTo(rest[side][key as "out"], 6);
    }
});
