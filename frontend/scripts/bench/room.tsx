import { createRoot } from "react-dom/client";
import { Canvas, useFrame } from "@react-three/fiber";
import { Suspense, useState } from "react";
import { Light, Mesh, SkinnedMesh, Texture, type Scene } from "three";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { loadVrm } from "@/components/avatar-viewer/load-vrm";
import { poseIdle } from "@/components/avatar-viewer/pose";
import { IntroDirector } from "@/components/avatar-viewer/intro/director";
import LiveRoom from "@/components/avatar-viewer/intro/live-room";
import { RoomScene } from "@/components/avatar-viewer/intro/room-scene";
import { duration } from "@/components/avatar-viewer/intro/timeline";
import { roomCanvas } from "@/components/avatar-viewer/rooms/room-canvas";
import { defaultRoom } from "@/features/interview/components/room-backgrounds";
import { summarize } from "./stats";

function inventory(scene: Scene) {
  const materials = new Set(),
    textures = new Set<Texture>();
  let lights = 0,
    skinned = 0,
    textureBytes = 0;
  if (scene.environment) textures.add(scene.environment);
  scene.traverse((o) => {
    if (o instanceof Light) lights++;
    if (o instanceof SkinnedMesh) skinned++;
    if (o instanceof Mesh)
      for (const m of [o.material].flat()) {
        materials.add(m);
        for (const t of Object.values(m))
          if (t instanceof Texture) textures.add(t);
      }
  });
  for (const t of textures) {
    const img = t.image as {
      width: number;
      height: number;
      data?: ArrayBuffer;
    } | null;
    if (img?.width)
      textureBytes +=
        (img.data?.byteLength ?? img.width * img.height * 4) *
        (t.generateMipmaps ? 4 / 3 : 1);
  }
  return {
    materials: materials.size,
    lights,
    skinned,
    textureMiB: +(textureBytes / 2 ** 20).toFixed(2),
  };
}
const result: Record<string, unknown> = {};
let start = 0,
  last = 0,
  phase = "intro",
  samples: number[] = [],
  calls = 0,
  triangles = 0;
function Meter({ talk }: { talk: boolean }) {
  useFrame(({ gl, scene }) => {
    const now = performance.now(),
      r = gl.info.render;
    if (!r.calls || phase === "done") return;
    if (!start) {
      const ctx = gl.getContext();
      const debug = ctx.getExtension("WEBGL_debug_renderer_info");
      result.renderer = debug
        ? ctx.getParameter(debug.UNMASKED_RENDERER_WEBGL)
        : "unverified";
      result.loadMs = Math.round(now);
      start = last = now;
      return;
    }
    samples.push(Math.round((now - last) * 10) / 10);
    last = now;
    calls += r.calls;
    triangles += r.triangles;
    if (
      phase === "intro"
        ? model
          ? talk
          : now - start >= duration * 1000
        : now - start >= 30000
    ) {
      const heap = (
        performance as Performance & { memory?: { usedJSHeapSize: number } }
      ).memory;
      result[phase] = {
        dpr: gl.getPixelRatio(),
        ...summarize(samples),
        calls: Math.round(calls / samples.length),
        triangles: Math.round(triangles / samples.length),
        ...inventory(scene),
        heapMiB: heap ? Math.round(heap.usedJSHeapSize / 2 ** 20) : null,
      };
      samples = [];
      calls = triangles = 0;
      start = now;
      phase = phase === "intro" ? "conversation" : "done";
      if (phase === "done") Object.assign(window, { benchResult: result });
    }
  });
  return null;
}
const model = location.search.includes("empty")
  ? null
  : await loadVrm(
      {
        kind: "listing-preview",
        bytes: await (await fetch("/model")).arrayBuffer(),
      },
      new AbortController().signal,
    );
if (model) poseIdle(model);
const still = new IntroDirector(true, () => {});
function Room() {
  const [talk, setTalk] = useState(false);
  return (
    <Canvas {...roomCanvas} dpr={[1, 1.75]}>
      <Suspense fallback={null}>
        {model ? (
          <LiveRoom
            model={model}
            entrance={{
              pack: defaultRoom.pack,
              entering: !talk,
              finish: () => setTalk(true),
            }}
            reduced={false}
            close={false}
            reset={0}
            performance={{
              state: "speaking",
              mouth: {
                sample: () => ({
                  aa: 0.4 + 0.35 * Math.sin(performance.now() * 0.014),
                }),
              },
            }}
          />
        ) : (
          <RoomScene model={null} pack={defaultRoom.pack} director={still} />
        )}
        <Meter talk={talk} />
      </Suspense>
    </Canvas>
  );
}
createRoot(document.body).render(
  <QueryClientProvider client={new QueryClient()}>
    <Room />
  </QueryClientProvider>,
);
