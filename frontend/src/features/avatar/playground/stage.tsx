import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  EntranceScene,
  type Preview,
} from "@/components/avatar-viewer/intro/entrance-scene";
import { useQuery } from "@tanstack/react-query";
import { PortraitLights } from "@/components/avatar-viewer/portrait-lights";
import { hasAvatarSurfaces } from "@/components/avatar-viewer/avatar-surfaces";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Box3, Vector3 } from "three";
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { loadVrm } from "@/components/avatar-viewer/load-vrm";
import { poseIdle } from "@/components/avatar-viewer/pose";
import {
  interviewFraming,
  restingEyeY,
} from "@/components/avatar-viewer/interview-framing";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api/client";
import { avatarKeys } from "../api/inventory";

export const baseline = {
  happy: 0.45,
  relaxed: 0,
  brow: 0,
  cheek: 0,
  key: 1.8,
  fill: 1.6,
  rim: 1.5,
  exposure: 1,
  zoom: 1,
};
export type Settings = typeof baseline;
type Props = {
  preview?: Preview;
  settings: Settings;
  onModel: (model: VRM | null) => void;
};

export class Boundary extends Component<
  { children: ReactNode; onFailure?: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  componentDidCatch() {
    this.props.onFailure?.();
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p role="alert">Không thể dựng 3D. Kiểm tra WebGL rồi tải lại trang.</p>
    ) : (
      this.props.children
    );
  }
}

export function Stage({
  id,
  userId,
  ...props
}: Props & { id: string; userId: string }) {
  const detail = useQuery({
    queryKey: [...avatarKeys.detail(userId, id), "playground"],
    queryFn: async ({ signal }) => {
      const { data } = await apiClient.get<ArrayBuffer>(
        `/dev/avatar-playground/model/${id}`,
        {
          baseURL: window.location.origin,
          responseType: "arraybuffer",
          signal,
        },
      );
      return data;
    },
    gcTime: 0,
    staleTime: 60_000,
    refetchOnMount: true,
    retry: false,
  });
  if (detail.isError)
    return (
      <div role="alert">
        Không đọc được avatar.{" "}
        <Button onClick={() => void detail.refetch()}>Thử lại</Button>
      </div>
    );
  if (!detail.data || detail.isFetching)
    return <p role="status">Đang lấy quyền đọc…</p>;
  return (
    <Model
      key={detail.dataUpdatedAt}
      {...props}
      bytes={detail.data}
      retry={() => void detail.refetch()}
    />
  );
}

function Model({
  bytes,
  retry,
  ...props
}: Props & {
  bytes: ArrayBuffer;
  retry: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [model, setModel] = useState<VRM | null>(null);
  const { onModel } = props;
  useEffect(() => {
    const abort = new AbortController();
    let loaded: VRM | undefined;
    loadVrm({ kind: "listing-preview", bytes }, abort.signal)
      .then((vrm) => {
        loaded = vrm;
        poseIdle(vrm);
        setModel(vrm);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => {
      abort.abort();
      if (loaded) VRMUtils.deepDispose(loaded.scene);
    };
  }, [bytes]);
  const [stats, setStats] = useState("Đang đo…");
  return (
    <div className="overflow-hidden rounded-xl border">
      <div className="grid h-[clamp(240px,46vh,560px)] place-items-center bg-[#e4e6e9] text-sm text-zinc-900">
        {failed ? (
          <div role="alert">
            Không tải được VRM. <Button onClick={retry}>Thử lại</Button>
          </div>
        ) : model ? (
          <Boundary>
            <Canvas
              shadows={
                props.preview || hasAvatarSurfaces(model.scene)
                  ? "percentage"
                  : false
              }
              camera={{ fov: props.preview ? 36 : 30, near: 0.05, far: 50 }}
              dpr={[1, 2]}
              gl={{
                antialias: true,
                toneMappingExposure: props.settings.exposure,
              }}
              fallback={<p>Cần WebGL để xem VRM.</p>}
            >
              <Scene
                preview={props.preview}
                model={model}
                settings={props.settings}
                onModel={onModel}
                report={setStats}
              />
            </Canvas>
          </Boundary>
        ) : (
          <p role="status">Đang tải VRM…</p>
        )}
      </div>
      <p className="px-3 py-2 font-mono text-xs tabular-nums">
        {model ? stats : "—"}
      </p>
    </div>
  );
}

function Scene({
  preview,
  model,
  settings,
  onModel,
  report,
}: Props & { model: VRM; report: (text: string) => void }) {
  const { camera, gl } = useThree();
  const frame = useMemo(() => {
    const box = new Box3().setFromObject(model.scene);
    const center = box.getCenter(new Vector3());
    return {
      center,
      ...interviewFraming(
        box.max.y - box.min.y,
        box.min.y,
        1280,
        720,
        false,
        restingEyeY(model.humanoid),
      ),
    };
  }, [model]);
  useEffect(() => {
    if (preview) return;
    const { center, eyeY, distance, targetY } = frame;
    camera.position.set(center.x, eyeY, center.z + distance / settings.zoom);
    // Keep the face in view when moving in for a lip-sync check.
    const focusY =
      targetY + (eyeY - targetY) * Math.max(0, settings.zoom - 1) * 0.8;
    camera.lookAt(center.x, focusY, center.z);
  }, [camera, frame, settings.zoom, preview]);
  useEffect(() => {
    onModel(model);
    return () => onModel(null);
  }, [model, onModel]);
  const counter = useRef({ seconds: 0, frames: 0 });
  useFrame((_, delta) => {
    const sample = counter.current;
    sample.seconds += delta;
    sample.frames++;
    if (sample.seconds < 0.75) return;
    const fps = sample.frames / sample.seconds;
    const { triangles, calls } = gl.info.render;
    report(
      `${fps.toFixed(1)} FPS · ${(1000 / fps).toFixed(1)} ms · ${triangles} triangles · ${calls} draw calls`,
    );
    counter.current = { seconds: 0, frames: 0 };
  });
  return (
    <>
      {preview && <EntranceScene model={model} preview={preview} />}
      {preview ? null : hasAvatarSurfaces(model.scene) ? (
        <PortraitLights focusY={1.45} studio={settings} />
      ) : (
        <>
          <hemisphereLight args={["#fff4e5", "#77706a", settings.fill]} />
          <directionalLight position={[1.5, 3, 2.5]} intensity={settings.key} />
          <directionalLight
            position={[-3, 2, -2]}
            color="#dce9ff"
            intensity={settings.rim}
          />
        </>
      )}
      <primitive object={model.scene} />
    </>
  );
}
