import type { QueryClient } from "@tanstack/react-query";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import type { RoomPack } from "./rooms/packs";
import { loadEntrance } from "./motions/entrance";

export function preloadRoom(cache: QueryClient, pack: RoomPack) {
  useLoader.preload(GLTFLoader, pack.asset);
  useLoader.preload(HDRLoader, pack.environment);
  void cache.prefetchQuery({
    queryKey: ["avatar", "entrance"],
    queryFn: ({ signal }) => loadEntrance(signal),
    retry: false,
    staleTime: Infinity,
  });
  void import("./avatar-canvas").catch(() => {});
  void import("./intro/live-executive").catch(() => {});
}
