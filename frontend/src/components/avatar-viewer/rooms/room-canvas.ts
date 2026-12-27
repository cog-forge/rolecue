import { AgXToneMapping } from "three";

/** How a canvas has to be set up for RoomScene. AgX keeps the bright window from burning out. */
export const roomCanvas = {
  shadows: "percentage",
  camera: { fov: 52, near: 0.03, far: 60 },
  gl: { antialias: true, toneMapping: AgXToneMapping },
  // The calculated light is soft. A little more contrast brings back the morning.
  className: "contrast-[1.06] saturate-[1.12]",
} as const;
