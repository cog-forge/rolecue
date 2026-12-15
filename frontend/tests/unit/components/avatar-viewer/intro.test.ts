// @vitest-environment node
import {
  applyGreeting,
  blinkAt,
  greetings,
} from "@/components/avatar-viewer/intro/greeting";
import type { VRM } from "@pixiv/three-vrm";
import { describe, expect, it, vi } from "vitest";
import { Object3D, PerspectiveCamera, Vector3 } from "three";
import {
  attention,
  SeatedCamera,
  type Room,
} from "@/components/avatar-viewer/intro/camera";
import { IntroDirector } from "@/components/avatar-viewer/intro/director";
import {
  chairOffset,
  cuesBetween,
  duration,
  motionTime,
  seatedTime,
  type Sound,
} from "@/components/avatar-viewer/intro/timeline";
import {
  seatedAt,
  doorAngle,
  leverAngle,
} from "@/components/avatar-viewer/motions/entrance";

describe("interview timeline", () => {
  it("starts seated at the desk, looks up after the latch and settles before handoff", () => {
    expect(motionTime(1.5)).toBe(0);
    expect(leverAngle(motionTime(2.1))).toBeGreaterThan(0);
    expect(attention(2.1)).toBe(0);
    expect(attention(2.3)).toBeGreaterThan(0);
    expect(attention(3.4)).toBe(1);
    expect(motionTime(seatedTime)).toBeCloseTo(seatedAt);
    expect(chairOffset(11)).toBeGreaterThan(chairOffset(11.7));
    expect(chairOffset(motionTime(duration))).toBe(0);
    expect(doorAngle(motionTime(duration))).toBe(0);
    for (let i = 1; i <= 480; i++)
      expect(motionTime(i / 30)).toBeGreaterThanOrEqual(
        motionTime((i - 1) / 30),
      );
  });
  it.each([12, 30, 60, 144])(
    "does not duplicate or drop cues at %i fps",
    (fps) => {
      const played: Sound[] = [];
      for (let i = 0; i < 20 * fps; i++)
        played.push(...cuesBetween(i / fps, (i + 1) / fps));
      expect(played.filter((s) => s === "left" || s === "right")).toHaveLength(
        13,
      );
      expect(played.filter((s) => s === "swing")).toHaveLength(2);
      expect(played.filter((s) => s === "hello" || s === "welcome")).toEqual([
        "hello",
        "welcome",
      ]);
      expect(
        cuesBetween(6.9, 14, true).filter((s) => s === "pen"),
      ).toHaveLength(2);
    },
  );
  it("skips without replaying entry events or leaving notes active", () => {
    const d = new IntroDirector(false, vi.fn());
    d.write();
    d.seek(duration, true);
    expect(d.notes).toBeNull();
    expect(d.advance(1)).toBeGreaterThan(seatedAt);
    expect(cuesBetween(duration, duration + 0.1)).toEqual([]);
    expect(cuesBetween(duration, duration + 0.5)).toEqual(["welcome"]);
    d.seek(0);
    expect(d.advance(1)).toBe(0);
  });
  it("respects reduced motion even on replay and without Web Audio", () => {
    const d = new IntroDirector(true, vi.fn());
    d.enableAudio();
    expect(d.audio).toBeUndefined();
    d.seek(0, true);
    expect(d.time).toBe(duration);
  });
  it("locks the live camera after skipping even as the interviewer moves", () => {
    const director = new IntroDirector(false, vi.fn(), false);
    const camera = new PerspectiveCamera();
    const room = {
      candidate: new Vector3(1.71, 1.294, 4.483),
      desk: new Vector3(0.914, 0.79, 4.483),
      hinge: new Vector3(-0.49, 0, 0.81),
      spindle: new Vector3(0.755, 0.945, 0),
    } as Room;
    const head = new Object3D();
    head.position.set(-0.33, 1.18, 4.483);
    new Object3D().add(head);
    const model = {
      humanoid: { getNormalizedBoneNode: () => head },
    } as unknown as VRM;
    director.seek(duration, true);
    const tick = () =>
      director.render(camera, room, model, director.advance(0.1), 0.1);
    tick();
    const position = camera.position.clone();
    const rotation = camera.quaternion.clone();
    director.rig.pointer.set(1, -1);
    head.position.y -= 0.1;
    tick();
    expect(camera.position.equals(position)).toBe(true);
    expect(camera.quaternion.equals(rotation)).toBe(true);
  });
  it("keeps the seated eye anchored and clamps attention to a small manual offset", () => {
    const room = {
      candidate: new Vector3(1.71, 1.294, 4.483),
      focus: new Vector3(-0.33, 0.941, 4.483),
      desk: new Vector3(0.914, 0.79, 4.483),
      hinge: new Vector3(-0.49, 0, 0.81),
      spindle: new Vector3(0.755, 0.945, 0),
    } as Room;
    const camera = new PerspectiveCamera(),
      rig = new SeatedCamera(),
      face = new Vector3(-0.33, 1.23, 4.483);
    rig.update(camera, room, face, 16, 1, true, true);
    const still = camera.quaternion.clone();
    rig.pointer.set(1, 1);
    rig.update(camera, room, face, 17, 1, false, true);
    expect(camera.position.equals(room.candidate)).toBe(true);
    expect(still.angleTo(camera.quaternion)).toBeLessThan(1e-6);
    rig.pointer.set(0, 0);
    rig.update(camera, room, face, 18, 1, true, false);
    const centered = camera.quaternion.clone();
    rig.pointer.set(1, 1);
    rig.update(camera, room, face, 18, 1, false, false);
    expect(centered.angleTo(camera.quaternion)).toBeLessThan(0.41);
    expect(camera.position.distanceTo(room.candidate)).toBeLessThan(0.003);
  });
});

describe("sample greetings", () => {
  it("rounds hello, closes on meet and rests between phrases", () => {
    expect(greetings.hello(235).viseme_O).toBeGreaterThan(0.6);
    expect(greetings.welcome(945).viseme_PP).toBeCloseTo(1);
    expect(greetings.welcome(1760)).toEqual({});
    expect(greetings.welcome(3250)).toEqual({});
  });
  it.each([true, false])(
    "clears mouth channels on skip with detailed visemes %s",
    (detailed) => {
      const values = new Map<string, number>();
      const model = {
        expressionManager: {
          getExpression: () => detailed,
          getValue: (name: string) => values.get(name),
          setValue: (name: string, value: number) => values.set(name, value),
        },
      } as unknown as VRM;
      applyGreeting(model, { line: "hello", ms: 235, amplitude: 0.4 });
      const shape = detailed ? "viseme_O" : "aa";
      expect(values.get(shape)).toBeGreaterThan(0.3);
      applyGreeting(model);
      expect(values.get(shape)).toBe(0);
    },
  );
  it("does not repeat a blink on every seated loop", () => {
    expect(blinkAt(17.56)).toBeCloseTo(1);
    expect(blinkAt(17.56 + 64 / 30)).toBe(0);
    expect(blinkAt(21.31)).toBeCloseTo(1);
  });
});
