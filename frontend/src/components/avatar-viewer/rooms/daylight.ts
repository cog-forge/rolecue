import type { RoomPack } from "./packs";

// Slow, overlapping cloud shadows. Only the direct component changes.
export function sunlight(pack: RoomPack, seconds: number, reduced: boolean) {
  if (reduced || !pack.cloudAttenuation) return pack.sunPower;
  const shade =
    0.5 - 0.32 * Math.cos(seconds * 0.13) - 0.18 * Math.cos(seconds * 0.37);
  return pack.sunPower * (1 - shade * pack.cloudAttenuation);
}
