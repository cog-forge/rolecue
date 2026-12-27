export type Point = [number, number, number];
type Light = { position: Point; intensity: number; color: string };

/** The files of a room, and the live light on whoever sits in it. The room has its own light. */
export type RoomPack = {
  asset: string;
  light: string;
  environment: string;
  /** How much of the light all around falls on the interviewer. */
  around: number;
  /** The window. It casts the shadow of the hands on the desk. */
  key: Light;
  /** From behind: it parts dark hair and a dark suit from the chair. */
  back: Light;
  /** The colour of the shadow on the desk. */
  shadow: string;
};

export type RoomStyle = Omit<RoomPack, "asset" | "light" | "environment">;
