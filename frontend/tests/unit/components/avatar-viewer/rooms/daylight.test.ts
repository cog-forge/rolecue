import { expect, it } from "vitest";
import { sunlight } from "@/components/avatar-viewer/rooms/daylight";
import {
  roomBackgrounds,
  defaultRoom,
} from "@/features/interview/components/room-backgrounds";

it("keeps Executive and reduced motion stable and bounds daylight in Silicon Valley", () => {
  const pack = roomBackgrounds.find(
    (room) => room.id === "silicon-valley-3d",
  )!.pack;
  expect(sunlight(defaultRoom.pack, 7, false)).toBe(defaultRoom.pack.sunPower);
  expect(sunlight(pack, 7, true)).toBe(pack.sunPower);
  const power = Array.from({ length: 120 }, (_, s) => sunlight(pack, s, false));
  expect(Math.max(...power)).toBeGreaterThan(Math.min(...power));
  expect(Math.max(...power)).toBeLessThanOrEqual(pack.sunPower);
  expect(Math.min(...power)).toBeGreaterThan(pack.sunPower * 0.9);
});
