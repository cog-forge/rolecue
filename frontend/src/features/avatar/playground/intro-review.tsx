import { Suspense, useEffect, useRef, useState } from "react";
import type { RoomPack } from "@/components/avatar-viewer/rooms/packs";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { VRM } from "@pixiv/three-vrm";
import {
  ArrowLeft,
  RotateCcw,
  Volume2,
  VolumeX,
  SkipForward,
  Play,
  Pause,
  PenLine,
} from "lucide-react";
import { IntroDirector } from "@/components/avatar-viewer/intro/director";
import {
  duration,
  storyboard,
} from "@/components/avatar-viewer/intro/timeline";
import { Focus } from "@/components/avatar-viewer/intro/focus";
import {
  EntranceScene,
  type Preview,
} from "@/components/avatar-viewer/intro/entrance-scene";
import { Boundary } from "./stage";

function Progress({
  director,
  report,
  frame,
}: {
  director: IntroDirector;
  report: (time: number) => void;
  frame: number;
}) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [invalidate, frame]);
  const last = useRef(-1);
  useFrame(() => {
    const current = Math.min(duration, Math.floor(director.time * 10) / 10);
    if (current !== last.current) {
      last.current = current;
      report(current);
    }
  });
  return null;
}

const control =
  "inline-flex items-center gap-2 rounded-full bg-black/55 px-4 py-2.5 text-sm text-white backdrop-blur hover:bg-black/80 focus-visible:outline-2 disabled:opacity-50";

export function IntroReview({
  pack,
  model,
  preview,
  director,
  exit,
  quality,
  presence,
}: {
  pack?: RoomPack;
  model: VRM;
  preview: Preview;
  director: IntroDirector;
  exit: () => void;
  quality: string;
  presence: boolean;
}) {
  const [muted, setMuted] = useState(!director.audio);
  const [time, setTime] = useState(director.time);
  const [playing, setPlaying] = useState(true);
  const [idle, setIdle] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => {
    function reveal() {
      clearTimeout(hideTimer.current);
      setIdle(false);
      hideTimer.current = setTimeout(() => {
        setIdle(true);
        director.rig.pointer.set(0, 0);
      }, 2600);
    }
    hideTimer.current = setTimeout(() => setIdle(true), 2600);
    window.addEventListener("pointermove", reveal);
    window.addEventListener("keydown", reveal);
    return () => {
      clearTimeout(hideTimer.current);
      window.removeEventListener("pointermove", reveal);
      window.removeEventListener("keydown", reveal);
    };
  }, [director]);
  const [lost, setLost] = useState(false);
  const [review, setReview] = useState(false);
  function seek(t: number, play = false) {
    director.seek(t, play);
    setTime(director.time);
    setPlaying(play);
  }
  useEffect(() => {
    const pause = () => {
      if (document.hidden) {
        director.setPlaying(false);
        setPlaying(false);
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && director.time < duration) {
        director.seek(duration, true);
        setPlaying(true);
        setTime(duration);
      }
    };
    document.addEventListener("visibilitychange", pause);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("visibilitychange", pause);
      document.removeEventListener("keydown", key);
    };
  }, [director]);
  const done = time >= duration;
  const chrome =
    idle && playing && !review && !lost && !director.reduced
      ? "opacity-0 hover:opacity-100 focus-within:opacity-100"
      : "opacity-100";
  return (
    <main className="fixed inset-0 z-50 flex items-center justify-center bg-black text-white">
      <div
        className="relative aspect-video w-full"
        style={{
          maxWidth: review
            ? "max(50vw, calc((100vh - 264px) * 1.77778))"
            : "177.78vh",
        }}
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse") return;
          const r = e.currentTarget.getBoundingClientRect();
          director.rig.pointer.set(
            (2 * (e.clientX - r.left)) / r.width - 1,
            (2 * (e.clientY - r.top)) / r.height - 1,
          );
        }}
        onPointerLeave={() => director.rig.pointer.set(0, 0)}
      >
        {lost ? (
          <p role="alert" className="p-10 text-center">
            Mất kết nối WebGL. Quay lại phòng để thử lại.
          </p>
        ) : (
          <Boundary onFailure={() => director.setPlaying(false)}>
            <Canvas
              frameloop={playing ? "always" : "demand"}
              shadows={quality === "low" ? false : "percentage"}
              dpr={quality === "low" ? 0.8 : [1, 1.5]}
              camera={{ fov: 36, near: 0.035, far: 50 }}
              gl={{ antialias: quality !== "low" }}
              onCreated={({ gl }) =>
                gl.domElement.addEventListener(
                  "webglcontextlost",
                  () => {
                    director.setPlaying(false);
                    setLost(true);
                  },
                  { once: true },
                )
              }
            >
              <Suspense fallback={null}>
                <EntranceScene
                  pack={pack}
                  model={model}
                  preview={preview}
                  director={director}
                  presence={presence}
                />
                <primitive object={model.scene} dispose={null} />
                <Progress director={director} frame={time} report={setTime} />
                {quality === "high" && !director.reduced && (
                  <Focus director={director} />
                )}
              </Suspense>
            </Canvas>
          </Boundary>
        )}
      </div>
      <div
        className={
          chrome +
          " absolute inset-x-0 top-0 flex flex-wrap items-center justify-between gap-2 p-5 transition-opacity"
        }
      >
        <button className={control} onClick={exit}>
          <ArrowLeft size={16} />
          Phòng mẫu
        </button>
        <div className="flex gap-2">
          {!director.reduced && (
            <button
              className={control}
              aria-expanded={review}
              onClick={() => setReview(!review)}
            >
              Storyboard
            </button>
          )}
          <button
            className={control}
            aria-label={muted ? "Bật âm thanh" : "Tắt âm thanh"}
            disabled={!director.audio}
            onClick={() => {
              director.audio?.mute(!muted);
              setMuted(!muted);
            }}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>
      </div>
      <footer
        className={
          chrome +
          " absolute inset-x-0 bottom-0 space-y-3 bg-gradient-to-t from-black/65 to-transparent p-5 pl-16 transition-opacity"
        }
      >
        {review && (
          <div className="flex justify-center-safe gap-2 overflow-x-auto whitespace-nowrap p-1 [&>button]:shrink-0">
            {storyboard.map(([t, label]) => (
              <button key={t} className={control} onClick={() => seek(t)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-3">
          <>
            {!director.reduced && (
              <button
                aria-label="Phát lại"
                className={control}
                onClick={() => seek(0, true)}
              >
                <RotateCcw size={16} />
              </button>
            )}
            <button
              aria-label={playing ? "Tạm dừng" : "Tiếp tục"}
              className={control}
              onClick={() => {
                director.setPlaying(!playing);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
          </>
          {review && (
            <>
              <input
                aria-label="Thời gian intro"
                className="min-w-0 flex-1 accent-amber-200"
                type="range"
                min="0"
                max={duration}
                step="0.1"
                value={time}
                onChange={(e) => seek(e.target.valueAsNumber)}
              />
              <span className="text-sm tabular-nums">{time.toFixed(1)} s</span>
            </>
          )}
          <div className="ml-auto">
            {done ? (
              <button
                className={control}
                onClick={() => {
                  director.write();
                  setPlaying(true);
                }}
              >
                <PenLine size={16} />
                Ghi chú
              </button>
            ) : (
              <button className={control} onClick={() => seek(duration, true)}>
                Bỏ qua
                <SkipForward size={16} />
              </button>
            )}
          </div>
        </div>
      </footer>
    </main>
  );
}
