type Point = [number, number, number];
type CameraMarker = { position: Point; target: Point };
type Light = { position: Point; intensity: number; color: string };

export type RoomPack = {
  asset: string;
  environment: string;
  sky: string;
  unshadowed: string[];
  reflection: number;
  sun: Point;
  sunColor: string;
  sunPower: number;
  target: Point;
  ambient: [string, string, number];
  fill: Light;
  lamps: (Light & { distance: number })[];
  entry: CameraMarker;
  desk: CameraMarker;
  latch: Point;
  wide: CameraMarker;
  start: Point;
  walk: Point;
};

export const executive: RoomPack = {
  asset: "/rooms/executive/room.glb",
  environment: "/rooms/executive/lighting.hdr",
  sky: "Skyline",
  unshadowed: ["Skyline", "Linen", "Crystal", "Warm strip"],
  reflection: 0.34,
  sun: [3.5, 4.1, 9],
  sunColor: "#ffdbb4",
  sunPower: 2.15,
  target: [0, 0.95, 3.45],
  ambient: ["#fff3e7", "#ae857a", 0.53],
  fill: { position: [4, 2, -1], color: "#e1ecff", intensity: 0.78 },
  lamps: [
    // A concealed warm return on each edge of the woven wall panel.
    ...[3.9, 5.06].map((z) => ({
      position: [-1.46, 1.92, z] as Point,
      color: "#ffbf79",
      intensity: 0.16,
      distance: 1.38,
    })),
    {
      position: [0.35, 1.95, -0.35],
      color: "#ffe2bd",
      intensity: 0.87,
      distance: 2.55,
    },
    ...[-0.83, 0.772].map((x) => ({
      position: [x, 1.52, 1.12] as Point,
      color: "#ffb562",
      intensity: 0.22,
      distance: 1.1,
    })),
    ...[1.015, 1.48, 1.96].map((y) => ({
      position: [-1.38, y, 3.09] as Point,
      color: "#ffae5c",
      intensity: 0.32,
      distance: 0.69,
    })),
  ],
  desk: { position: [1.24, 1.42, 4.38], target: [0.48, 0.8, 4.6] },
  latch: [1.06, 1.62, 0.04],
  entry: { position: [1.2, 1.46, 4.8], target: [-0.05, 1.1, 0.84] },
  wide: { position: [3.52, 1.58, 2.5], target: [-0.48, 1.06, 4.14] },
  start: [0.66, 1.4, 5.38],
  walk: [3.59, 1.57, 3.98],
};
