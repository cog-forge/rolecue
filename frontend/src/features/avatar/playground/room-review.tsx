"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Button } from "@/components/ui/button";
import type { AvatarPerformance } from "@/components/avatar-viewer/avatar-director";
import { IntroDirector } from "@/components/avatar-viewer/intro/director";
import { RoomScene } from "@/components/avatar-viewer/intro/room-scene";
import {
  duration,
  storyboard,
} from "@/components/avatar-viewer/intro/timeline";
import { roomCanvas } from "@/components/avatar-viewer/rooms/room-canvas";
import { loadVrm } from "@/components/avatar-viewer/load-vrm";
import {
  defaultRoom,
  roomBackgrounds,
  type RoomBackground,
} from "@/features/interview/components/room-backgrounds";
import { Boundary } from "./stage";

/** What the interviewer does after the entrance. */
const moods = [
  ["idle", "Chờ"],
  ["speaking", "Nói"],
  ["listening", "Nghe"],
  ["processing", "Ghi chú"],
  ["farewell", "Tạm biệt"],
] as const;
type Mood = (typeof moods)[number][0];

/** Reports the clock of the scene, and draws one frame when something changes while it stands still. */
function Clock({
  director,
  report,
  frame,
}: {
  director: IntroDirector;
  report: (time: number) => void;
  frame: unknown;
}) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [invalidate, frame]);
  const last = useRef(-1);
  useFrame(() => {
    const now = Math.min(duration, Math.floor(director.time * 10) / 10);
    if (now === last.current) return;
    last.current = now;
    report(now);
  });
  return null;
}

/** Shows both rooms with a VRM of this computer. Nothing is sent anywhere. */
export function RoomReview() {
  const [room, setRoom] = useState<RoomBackground>(defaultRoom);
  const [director] = useState(() => {
    const made = new IntroDirector(false, () => {});
    made.seek(duration, true);
    return made;
  });
  const [model, setModel] = useState<VRM | null>(null);
  const [file, setFile] = useState<File>();
  const [error, setError] = useState(false);
  const [time, setTime] = useState(duration);
  const [playing, setPlaying] = useState(true);
  const [mood, setMood] = useState<Mood>("idle");
  const [close, setClose] = useState(false);
  // What the Candidate "says" while the interviewer listens, to try the reactions.
  const heard = useRef("");
  useEffect(() => () => director.audio?.dispose(), [director]);
  useEffect(() => {
    if (!file) return;
    const abort = new AbortController();
    let loaded: VRM | undefined;
    file
      .arrayBuffer()
      .then((bytes) =>
        loadVrm({ kind: "listing-preview", bytes }, abort.signal),
      )
      .then((vrm) => {
        loaded = vrm;
        setModel(vrm);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => {
      abort.abort();
      setModel(null);
      if (loaded) VRMUtils.deepDispose(loaded.scene);
    };
  }, [file]);
  const performance = useMemo<AvatarPerformance>(
    () => ({
      state: mood === "farewell" ? "idle" : mood,
      candidateSpeaking: mood === "listening",
      heard: () => heard.current,
      emotion: { relaxed: 0.2 },
    }),
    [mood],
  );
  function seek(at: number, play: boolean) {
    if (play) {
      // Called from a click, which is what the browser asks for before it plays sound.
      if (!director.audio) director.enableAudio();
      setMood("idle");
    }
    director.seek(at, play);
    setPlaying(play);
    setTime(at);
  }
  return (
    <main className="min-h-screen space-y-4 bg-zinc-950 p-4 text-white md:px-10">
      <header className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <h1 className="text-xl font-semibold">{room.title}</h1>
        <select
          aria-label="Phòng phỏng vấn"
          className="bg-zinc-900 p-2"
          value={room.id}
          onChange={(event) =>
            setRoom(
              roomBackgrounds.find(({ id }) => id === event.target.value) ??
                defaultRoom,
            )
          }
        >
          {roomBackgrounds.map(({ id, title }) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
      </header>
      <div className="mx-auto aspect-video max-h-[74vh] overflow-hidden rounded-xl bg-zinc-900">
        <Boundary>
          <Canvas
            frameloop={playing ? "always" : "demand"}
            {...roomCanvas}
            dpr={[1, 1.75]}
          >
            <Suspense fallback={null}>
              <RoomScene
                key={room.id}
                pack={room.pack}
                model={model}
                director={director}
                performance={performance}
                farewell={mood === "farewell"}
                fov={close ? 24 : 30}
              />
              <Clock director={director} report={setTime} frame={time} />
            </Suspense>
          </Canvas>
        </Boundary>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button onClick={() => seek(0, true)}>Phát từ đầu</Button>
        <Button
          variant="ghost"
          onClick={() => {
            director.setPlaying(!playing);
            setPlaying(!playing);
          }}
        >
          {playing ? "Tạm dừng" : "Tiếp tục"}
        </Button>
        {storyboard.map(([at, label]) => (
          <Button key={at} variant="ghost" onClick={() => seek(at, false)}>
            {label}
          </Button>
        ))}
        <input
          aria-label="Thời gian"
          className="min-w-40 flex-1 accent-amber-200"
          type="range"
          min={0}
          max={duration}
          step={0.1}
          value={time}
          onChange={(event) => seek(event.target.valueAsNumber, false)}
        />
        <span className="tabular-nums">{time.toFixed(1)} s</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input
          aria-label="Lời ứng viên"
          placeholder="Chọn Nghe, rồi gõ lời ứng viên (tiếng Anh)"
          className="min-w-72 rounded-md border border-white/30 bg-zinc-900 px-3 py-2"
          onChange={(event) => (heard.current = event.target.value)}
        />
        <label className="cursor-pointer rounded-md border border-white/30 px-3 py-2 focus-within:ring">
          Chọn VRM từ máy
          <input
            className="sr-only"
            type="file"
            accept=".vrm"
            onChange={(event) => {
              const next = event.target.files?.[0];
              event.target.value = "";
              if (!next) return;
              setError(false);
              setFile(next);
            }}
          />
        </label>
        {file && (
          <Button variant="ghost" onClick={() => setFile(undefined)}>
            Phòng trống
          </Button>
        )}
        {model &&
          moods.map(([key, label]) => (
            <Button
              key={key}
              variant="ghost"
              aria-pressed={mood === key}
              className="aria-pressed:bg-white/15"
              onClick={() => {
                if (time < duration || !playing) seek(duration, true);
                setMood(key);
              }}
            >
              {label}
            </Button>
          ))}
        <Button
          variant="ghost"
          aria-pressed={close}
          className="aria-pressed:bg-white/15"
          onClick={() => setClose(!close)}
        >
          Gần mặt
        </Button>
        {!model && (
          <span role="status" className="text-zinc-300">
            {error
              ? "Không đọc được avatar."
              : file
                ? "Đang tải…"
                : "Xem phòng trống hoặc chọn avatar trên máy."}
          </span>
        )}
      </div>
    </main>
  );
}
