import type { RoomStyle } from "../packs";

const style: RoomStyle = {
  sky: "Campus",
  unshadowed: ["Campus", "Low iron", "Opal", "Edge light"],
  reflection: 0.33,
  sun: [2.1, 4.9, 9.1],
  sunColor: "#fff0d7",
  sunPower: 2.08,
  cloudAttenuation: 0.085,
  target: [-0.4, 0.96, 3.78],
  ambient: ["#ebf6ff", "#ceb99f", 0.68],
  fill: { position: [4, 2, -1], color: "#f1f6ff", intensity: 0.88 },
  lamps: [
    {
      position: [-1.35, 1.54, 3.76],
      intensity: 0.17,
      distance: 1.64,
      color: "#a5edff",
    },
    {
      position: [0.5, 2.38, 4.49],
      intensity: 0.72,
      distance: 2.9,
      color: "#fff4dd",
    },
    {
      position: [0.31, 1.97, 0.04],
      intensity: 0.83,
      distance: 2.65,
      color: "#ffebd8",
    },
    {
      position: [-0.02, 2.36, 1.79],
      intensity: 0.79,
      distance: 2.85,
      color: "#fff0e5",
    },
  ],
  desk: { position: [1.24, 1.42, 4.38], target: [0.48, 0.8, 4.6] },
  latch: [1.06, 1.62, 0.04],
  entry: { position: [1.2, 1.46, 4.8], target: [0.54, 1.26, 0.84] },
  wide: { position: [3.86, 1.73, 1.78], target: [-0.48, 1.25, 4.04] },
  start: [0.66, 1.4, 5.38],
  walk: [3.59, 1.57, 3.98],
};

export default style;
