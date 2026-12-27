import { useLoader } from "@react-three/fiber";
import { TextureLoader } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import type { RoomPack } from "./rooms/packs";

export function preloadRoom(pack: RoomPack) {
  useLoader.preload(GLTFLoader, pack.asset);
  useLoader.preload(TextureLoader, pack.light);
  useLoader.preload(HDRLoader, pack.environment);
  void import("./avatar-canvas").catch(() => {});
  void import("./intro/live-room").catch(() => {});
}
