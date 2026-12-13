export const roomBackgrounds = [
  {
    id: "executive-3d",
    scene: "executive",
    image: "/rooms/executive/still.webp",
    thumbnail: "/rooms/executive/thumb.webp",
  },
] as const;

export type RoomBackground = (typeof roomBackgrounds)[number];
export type RoomBackgroundId = RoomBackground["id"];
export const defaultRoom = roomBackgrounds[0];
