export type Point = [number, number, number];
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
  cloudAttenuation?: number;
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

export type RoomStyle = Omit<RoomPack, "asset" | "environment">;
