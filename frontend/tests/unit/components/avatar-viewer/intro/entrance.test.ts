// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { IntroDirector } from "@/components/avatar-viewer/intro/director";
import {
  cuesBetween,
  doorAngle,
  duration,
  leverAngle,
  noticedTime,
  reachAt,
  seatedTime,
  type Sound,
} from "@/components/avatar-viewer/intro/timeline";
import { Walk, walked } from "@/components/avatar-viewer/intro/walk";
import { roomBackgrounds } from "@/features/interview/components/room-backgrounds";
import type { Room } from "@/components/avatar-viewer/rooms/interior";

/** The marked points of a published room. */
async function anchors(asset: string) {
  const file = await readFile("public" + asset);
  const { nodes } = JSON.parse(
    file.subarray(20, 20 + file.readUInt32LE(12)).toString(),
  ) as { nodes: { name: string; translation?: number[] }[] };
  const at = (name: string) =>
    new Vector3().fromArray(
      nodes.find((node) => node.name === name)?.translation ?? [0, 0, 0],
    );
  return {
    hinge: at("Door"),
    spindle: at("Lever"),
    seat: at("Seat"),
    candidate: at("Candidate"),
    focus: at("Focus"),
    desk: at("DeskFocus"),
  } as Room;
}

describe("the entrance", () => {
  it("opens the door only after the handle is held, and shuts it behind the Candidate", () => {
    expect(reachAt(1.2)).toBe(1);
    expect(leverAngle(1.2)).toBe(0);
    expect(leverAngle(1.55)).toBeGreaterThan(0.5);
    expect(doorAngle(1.5)).toBeCloseTo(0);
    // Into the room, away from whoever pushes it.
    expect(doorAngle(2.8)).toBeLessThan(-1.4);
    expect(noticedTime).toBeGreaterThan(1.6);
    expect(doorAngle(duration)).toBeCloseTo(0);
    expect(leverAngle(duration)).toBe(0);
  });

  it("walks forwards only, and arrives before the hand-over", () => {
    let before = 0;
    for (let t = 0; t <= duration; t += 1 / 60) {
      const now = walked(t);
      expect(now).toBeGreaterThanOrEqual(before);
      before = now;
    }
    expect(walked(0)).toBe(0);
    expect(walked(seatedTime)).toBe(1);
  });

  it.each([12, 30, 60, 144])("plays every sound once at %i fps", (fps) => {
    const played: Sound[] = [];
    for (let i = 0; i < 12 * fps; i++)
      played.push(...cuesBetween(i / fps, (i + 1) / fps));
    const count = (sound: Sound) => played.filter((s) => s === sound).length;
    expect(count("step") + count("carpet")).toBe(9);
    expect([count("lever"), count("swing"), count("shut")]).toEqual([1, 2, 1]);
    expect(played.indexOf("shut")).toBeGreaterThan(played.indexOf("lever"));
  });

  it.each(roomBackgrounds.map(({ scene, pack }) => [scene, pack] as const))(
    "leads through the door, around the desk and into the chair: %s",
    async (_, pack) => {
      const room = await anchors(pack.asset);
      const walk = new Walk(room);
      const camera = new PerspectiveCamera(52, 16 / 9);
      const face = new Vector3(room.seat.x + 0.1, 1.28, room.seat.z);
      const door = [room.hinge.x, room.hinge.x + 0.868];
      const dt = 1 / 30;
      const place = (t: number, options = {}) =>
        walk.place(camera, t, dt, face, 36, options);
      place(0, { snap: true });
      expect(camera.position.z).toBeLessThan(room.hinge.z - 1);
      let last = camera.position.clone();
      let gaze = camera.getWorldDirection(new Vector3());
      for (let t = dt; t <= duration + 1; t += dt) {
        place(t);
        const { x, z } = camera.position;
        expect(camera.position.distanceTo(last) / dt).toBeLessThan(2.4);
        const next = camera.getWorldDirection(new Vector3());
        // Nobody turns their head faster than half a turn a second on the way to a chair.
        expect(next.angleTo(gaze) / dt).toBeLessThan(3.2);
        if (Math.abs(z - room.hinge.z) < 0.15) {
          expect(x).toBeGreaterThan(door[0] + 0.25);
          expect(x).toBeLessThan(door[1] - 0.25);
          expect(doorAngle(t)).toBeLessThan(-1);
        }
        // The desk ends at x = 1.12, from z = 3.42 on.
        if (z > 3.3) expect(x).toBeGreaterThan(1.2);
        last = camera.position.clone();
        gaze = next;
      }
      expect(last.distanceTo(room.candidate)).toBeLessThan(0.01);
      const ahead = room.focus.clone().sub(room.candidate).normalize();
      expect(gaze.angleTo(ahead)).toBeLessThan(0.02);
      expect(camera.fov).toBeCloseTo(36, 1);
    },
  );

  it("opens the lens on a phone until both hands fit", async () => {
    const room = await anchors(roomBackgrounds[0].pack.asset);
    const camera = new PerspectiveCamera(52, 0.46);
    new Walk(room).place(camera, duration, 0, room.focus.clone(), 36, {
      snap: true,
    });
    expect(camera.fov).toBeGreaterThan(45);
    expect(camera.fov).toBeLessThanOrEqual(62);
  });
});

describe("IntroDirector", () => {
  it("hands over once at the end, and again after a replay", () => {
    const ready = vi.fn();
    const director = new IntroDirector(false, ready);
    director.advance(5);
    // The first frame carries the time spent loading.
    expect(director.time).toBe(0);
    for (let i = 0; i < 12 * 30; i++) director.advance(1 / 30);
    expect(ready).toHaveBeenCalledTimes(1);
    director.seek(0, true);
    for (let i = 0; i < 12 * 30; i++) director.advance(1 / 30);
    expect(ready).toHaveBeenCalledTimes(2);
  });
  it("starts in the chair with reduced motion", () => {
    const director = new IntroDirector(true, () => {});
    expect(director.time).toBe(duration);
    director.seek(2);
    expect(director.time).toBe(duration);
  });
  it("does not move while it is paused, or jump when it goes on", () => {
    const director = new IntroDirector(false, () => {});
    director.advance(0);
    director.advance(0.1);
    director.setPlaying(false);
    director.advance(3);
    expect(director.time).toBeCloseTo(0.1);
    director.setPlaying(true);
    director.advance(3);
    expect(director.time).toBeCloseTo(0.1);
  });
});
