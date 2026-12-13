"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { loadVrm } from "@/components/avatar-viewer/load-vrm";
import {
  loadEntrance,
  seatedAt,
} from "@/components/avatar-viewer/motions/entrance";
import { EntranceScene, type View, type Preview } from "./entrance-scene";
import { reviewEnd } from "./dossier";
import { Boundary } from "./stage";

const angles = [
  ["candidate", "Ứng viên"],
  ["wide", "Toàn cảnh"],
  ["desk", "Mặt bàn"],
  ["door", "Cửa vào"],
  ["latch", "Tay nắm"],
  ["profile", "Góc bên"],
  ["follow", "Theo chuyển động"],
] as const;
function Playback({
  preview,
  playing,
  report,
}: {
  preview: Preview;
  playing: boolean;
  report: (t: number) => void;
}) {
  useFrame((_, dt) => {
    if (!playing) return;
    const next = preview.time.current + Math.min(dt, 0.12);
    report(next >= reviewEnd ? seatedAt : next);
  }, -1);
  return null;
}
export function RoomReview() {
  const [model, setModel] = useState<VRM | null>(null);
  const [file, setFile] = useState<File>();
  const [error, setError] = useState(false);
  const [view, setView] = useState<View>("candidate");
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(seatedAt);
  const clock = useRef(seatedAt);
  const motion = useQuery({
    queryKey: ["playground", "entrance"],
    queryFn: ({ signal }) => loadEntrance(signal),
    enabled: !!model,
    staleTime: Infinity,
  });
  const preview = motion.data ? { clip: motion.data, time: clock } : undefined;
  useEffect(() => {
    if (!file) return;
    const abort = new AbortController();
    let loaded: VRM | undefined;
    file
      .arrayBuffer()
      .then((bytes) =>
        loadVrm({ kind: "listing-preview", bytes }, abort.signal),
      )
      .then((v) => {
        if (abort.signal.aborted) {
          VRMUtils.deepDispose(v.scene);
          return;
        }
        loaded = v;
        setModel(v);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => {
      abort.abort();
      if (loaded) VRMUtils.deepDispose(loaded.scene);
    };
  }, [file]);
  function seek(t: number) {
    clock.current = t;
    setTime(t);
  }
  return (
    <main className="min-h-screen space-y-4 bg-zinc-950 p-4 text-white md:px-10">
      <header className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <h1 className="text-xl font-semibold">Executive Prestige</h1>
        <div className="flex flex-wrap gap-2">
          {angles
            .filter(([key]) => key !== "profile" || model)
            .map(([key, label]) => (
              <Button
                key={key}
                variant="ghost"
                aria-pressed={view === key}
                className="aria-pressed:bg-white/15"
                onClick={() => {
                  setView(key);
                  if (key === "latch" && model && preview && time > 2) {
                    setPlaying(false);
                    seek(0.68);
                  }
                }}
              >
                {label}
              </Button>
            ))}
        </div>
      </header>
      <div className="mx-auto aspect-video max-h-[76vh] overflow-hidden rounded-xl bg-zinc-900">
        <Boundary>
          <Canvas
            frameloop={playing ? "always" : "demand"}
            shadows="percentage"
            dpr={[1, 1.6]}
            camera={{ fov: 36, near: 0.035, far: 50 }}
            gl={{ antialias: true }}
          >
            <Suspense fallback={null}>
              {preview && model && (
                <Playback preview={preview} playing={playing} report={seek} />
              )}
              <EntranceScene model={model} preview={preview} view={view} />
              {model && preview && <primitive object={model.scene} />}
            </Suspense>
          </Canvas>
        </Boundary>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="cursor-pointer rounded-md border border-white/30 px-3 py-2 focus-within:ring">
          Chọn VRM từ máy
          <input
            className="sr-only"
            type="file"
            accept=".vrm"
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (!next) return;
              setModel(null);
              setFile(next);
              e.target.value = "";
              setError(false);
              seek(seatedAt);
              setPlaying(false);
              setView("candidate");
            }}
          />
        </label>
        {file && (
          <Button
            variant="ghost"
            onClick={() => {
              setModel(null);
              setFile(undefined);
              setError(false);
              setPlaying(false);
            }}
          >
            Phòng trống
          </Button>
        )}
        {model && preview ? (
          <>
            <Button
              variant="ghost"
              onClick={() => {
                seek(0);
                setView("follow");
                setPlaying(true);
              }}
            >
              Phát từ đầu
            </Button>
            <Button variant="ghost" onClick={() => setPlaying(!playing)}>
              {playing ? "Tạm dừng" : "Phát"}
            </Button>
            <input
              type="range"
              className="flex-1"
              aria-label="Thời gian"
              min={0}
              max={reviewEnd}
              step={1 / 30}
              value={time}
              onChange={(e) => {
                setPlaying(false);
                seek(e.target.valueAsNumber);
              }}
            />
            <Button
              variant="ghost"
              onClick={() => {
                seek(seatedAt);
                setPlaying(false);
                setView("candidate");
              }}
            >
              Ngồi phỏng vấn
            </Button>
            {(
              [
                ["Qua cửa", 1.35, "follow"],
                ["Suy nghĩ", seatedAt + 1, "candidate"],
                ["Ghi chú", seatedAt + 7, "candidate"],
              ] as const
            ).map(([label, start, angle]) => (
              <Button
                key={label}
                variant="ghost"
                onClick={() => {
                  seek(start);
                  setPlaying(true);
                  setView(
                    view === "profile" && angle === "candidate" ? view : angle,
                  );
                }}
              >
                {label}
              </Button>
            ))}
          </>
        ) : (
          <span role="status">
            {error || motion.isError
              ? "Không tải được avatar hoặc chuyển động."
              : file
                ? "Đang tải…"
                : "Xem phòng trống hoặc chọn avatar trên máy."}
          </span>
        )}
      </div>
    </main>
  );
}
