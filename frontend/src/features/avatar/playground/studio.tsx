import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { VRM } from "@pixiv/three-vrm";
import { useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import {
  loadEntrance,
  phases,
  seatedAt,
} from "@/components/avatar-viewer/motions/entrance";
import { INTERVIEW_REST } from "@/components/avatar-viewer/motions/presets";
import { AvatarDirector } from "@/components/avatar-viewer/avatar-director";
import {
  createMouthForSource,
  type InterviewerMouth,
} from "@/components/avatar-viewer/lipsync/interviewer-mouth";
import { sharedMotionLibrary } from "@/components/avatar-viewer/motions/motion-library";
import {
  MOTION_NAMES,
  MOTION_CLIPS,
  type MotionName,
} from "@/components/avatar-viewer/motions/vocabulary";
import { baseline, Stage, type Settings } from "./stage";

const controls = [
  ["happy", "Happy", 0, 1],
  ["relaxed", "Relaxed", 0, 1],
  ["brow", "Nhướng mày", 0, 1],
  ["cheek", "Nâng má", 0, 1],
  ["key", "Key", 0, 5],
  ["fill", "Fill", 0, 4],
  ["rim", "Rim", 0, 4],
  ["exposure", "Exposure", 0.25, 2],
  ["zoom", "Camera zoom", 0.5, 2],
] as const;

async function loadClips(name: MotionName) {
  const library = sharedMotionLibrary();
  const [idle, clip] = await Promise.all([
    library.load("idle"),
    library.load(name),
  ]);
  if (!idle || !clip) throw new Error("Motion unavailable");
  return { idle, clip };
}

export default function Studio({
  ids,
  userId,
}: {
  ids: string[];
  userId: string;
}) {
  const [a, setA] = useState<VRM | null>(null);
  const [b, setB] = useState<VRM | null>(null);
  const compare = ids[0] === "before";
  const initial = compare ? { ...baseline, zoom: 1.8 } : baseline;
  const [settings, setSettings] = useState([initial, initial]);
  const [release, setRelease] = useState(false);
  const [body, setBody] = useState(false);
  const clock = useRef(0);
  const [seconds, setSeconds] = useState(0);
  const entrance = useQuery({
    queryKey: ["playground", "entrance"],
    queryFn: ({ signal }) => loadEntrance(signal),
    enabled: body,
    staleTime: Infinity,
  });
  function seek(t: number) {
    clock.current = t;
    setSeconds(t);
  }
  const [name, setName] = useState<MotionName>("idle");
  const [run, replay] = useState(0);
  const reduced = useReducedMotion();
  const [animate, setAnimate] = useState<boolean>();
  const playing = animate ?? (!compare && !reduced);
  const audio = useRef<HTMLAudioElement>(null);
  const mouth = useRef<InterviewerMouth | null>(null);
  const [analysis, setAnalysis] = useState("Chưa phát");
  const motions = useQuery({
    queryKey: ["playground", "motion", name],
    queryFn: () => loadClips(name),
    staleTime: Infinity,
  });
  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    const source = createMouthForSource(
      element,
      { words: [], visemes: [], blend_shapes: [] },
      "auto",
    );
    mouth.current = source;
    return () => {
      element.pause();
      source.dispose();
      mouth.current = null;
    };
  }, []);
  const tick = useEffectEvent((directors: AvatarDirector[], delta: number) => {
    const speaking =
      !!audio.current && !audio.current.paused && !audio.current.ended;
    const sample = speaking ? (mouth.current?.sample() ?? null) : null;
    if (speaking) {
      const status = mouth.current?.status();
      if (status) setAnalysis(status.source + " · " + status.state);
    }
    directors.forEach((director, index) => {
      director.update(
        delta,
        {
          state: speaking
            ? "speaking"
            : name === "thinking" && !release
              ? "processing"
              : name === "listen"
                ? "listening"
                : "idle",
          candidateSpeaking: name === "listen",
          emotion: {
            happy: settings[index].happy,
            relaxed: settings[index].relaxed,
          },
          mouth: { sample: () => sample },
        },
        !playing,
      );
      // Preview extra upper-face weights after the director applies its baseline.
      const manager = (index ? b : a)?.expressionManager;
      const { brow, cheek } = settings[index];
      if (manager && (brow || cheek)) {
        for (const [channel, weight] of [
          ["browInnerUp", brow],
          ["cheekSquintLeft", cheek],
          ["cheekSquintRight", cheek],
        ] as const) {
          const current = manager.getValue(channel);
          if (current !== null)
            manager.setValue(channel, Math.min(1, current + weight));
        }
        manager.update();
      }
    });
  });
  const clips = motions.data;
  const entranceClip = entrance.data;
  const preview = useMemo(
    () =>
      body && entranceClip ? { clip: entranceClip, time: clock } : undefined,
    [body, entranceClip],
  );
  useEffect(() => {
    if (!a || !b || !body || !playing || !entranceClip) return;
    const duration = entranceClip.duration;
    let last = performance.now(),
      frame = 0;
    function advance(now: number) {
      const t = clock.current + Math.min(0.12, (now - last) / 1000);
      const previous = clock.current;
      last = now;
      clock.current = t >= duration ? seatedAt + (t - duration) : t;
      if (Math.floor(t * 10) !== Math.floor(previous * 10))
        setSeconds(clock.current);
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [a, b, body, playing, entranceClip]);
  useEffect(() => {
    if (body || !a || !b || !clips) return;
    // Match blink timing and advance both mixers from the same frame and mouth sample.
    const directors = [a, b].map((model) => {
      // Restart the same random sequence for paired blink and gaze targets.
      let seed = 427;
      const director = new AvatarDirector(
        model,
        () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed / 4294967296;
        },
        null,
      );
      director.registerClip("idle", clips.idle, "idle");
      if (name !== "idle") {
        director.registerClip(
          name,
          clips.clip,
          MOTION_CLIPS[name].loop ? "loop" : "gesture",
        );
        if (name !== "thinking" && !MOTION_CLIPS[name].loop)
          director.triggerGesture(name);
      }
      return director;
    });
    let last = performance.now();
    let frame = requestAnimationFrame(update);
    function update(now: number) {
      tick(directors, (now - last) / 1000);
      last = now;
      frame = requestAnimationFrame(update);
    }
    return () => {
      cancelAnimationFrame(frame);
      directors.forEach((d) => d.dispose());
    };
  }, [a, b, clips, name, run, body]);
  function change(index: number, key: keyof Settings, value: number) {
    setSettings((prev) =>
      prev.map((s, i) => (i === index ? { ...s, [key]: value } : s)),
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          aria-pressed={body}
          variant={body ? "default" : "outline"}
          onClick={() => {
            audio.current?.pause();
            setBody(true);
            setAnimate(true);
            seek(0);
          }}
        >
          Toàn thân
        </Button>
        {MOTION_NAMES.map((clip) => (
          <Button
            key={clip}
            variant={!body && name === clip ? "default" : "outline"}
            aria-pressed={!body && name === clip}
            onClick={() => {
              setRelease(false);
              setBody(false);
              setName(clip);
              setAnimate(true);
              replay(run + 1);
            }}
          >
            {clip}
          </Button>
        ))}
        {!body && name === "thinking" && (
          <Button
            variant="outline"
            onClick={() => {
              setRelease(!release);
              setAnimate(true);
            }}
          >
            {release ? "Đưa tay lên" : "Hạ tay"}
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => {
            audio.current?.pause();
            setBody(false);
            setName("idle");
            setAnimate(false);
            setSettings((prev) =>
              prev.map((s) => ({
                ...s,
                happy: 0,
                brow: 0,
                cheek: 0,
                ...INTERVIEW_REST,
              })),
            );
          }}
        >
          Biểu cảm lúc nghỉ
        </Button>
        <Button variant="secondary" onClick={() => setAnimate(!playing)}>
          {playing ? "Dừng chuyển động" : "Chạy chuyển động"}
        </Button>
        <Button
          variant="outline"
          onClick={() => setSettings([settings[0], settings[0]])}
        >
          Sao chép A → B
        </Button>
        <Button variant="ghost" onClick={() => setSettings([initial, initial])}>
          Đặt lại
        </Button>
      </div>
      {body ? (
        entrance.isError ? (
          <p role="alert">
            Lỗi tải chuyển động{" "}
            <Button onClick={() => void entrance.refetch()}>Thử lại</Button>
          </p>
        ) : !entranceClip ? (
          <p role="status">Đang tải chuyển động…</p>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {phases.map(([frame, label]) => (
                <Button
                  key={frame}
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setAnimate(false);
                    seek(frame / 30);
                  }}
                >
                  {label}
                </Button>
              ))}
              <span className="font-mono text-sm">{seconds.toFixed(2)} s</span>
            </div>
            <input
              className="w-full"
              type="range"
              aria-label="Thời gian toàn thân"
              min={0}
              max={entranceClip.duration}
              step={1 / 30}
              value={seconds}
              onChange={(e) => {
                setAnimate(false);
                seek(e.target.valueAsNumber);
              }}
            />
          </div>
        )
      ) : motions.isError ? (
        <p role="alert">
          Lỗi tải clip{" "}
          <Button onClick={() => void motions.refetch()}>Thử lại</Button>
        </p>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {a && b && clips
            ? `${name} · ${clips.clip.duration.toFixed(2)} s · ${name === "thinking" ? (release ? "Hạ tay" : "Giữ đến khi trả lời") : MOTION_CLIPS[name].loop ? "Lặp" : "Nhấn lại clip để phát lại"}`
            : "Đang chuẩn bị A/B…"}
        </p>
      )}
      <div className="grid grid-cols-2 gap-4">
        {ids.map((id, i) => (
          <div key={i} className="min-w-0 space-y-3">
            <Stage
              preview={preview}
              key={id}
              id={id}
              userId={userId}
              settings={settings[i]}
              onModel={i ? setB : setA}
            />
            <fieldset
              disabled={body}
              className="grid gap-x-6 gap-y-2 lg:grid-cols-2"
            >
              <legend className="sr-only">{i ? "B" : "A"}</legend>
              {controls.map(([key, label, min, max]) => (
                <label key={key} className="text-sm">
                  {label}{" "}
                  <span className="float-right font-mono text-xs">
                    {settings[i][key].toFixed(2)}
                  </span>
                  <input
                    type="range"
                    className="block w-full accent-blue-600"
                    min={min}
                    max={max}
                    step={0.05}
                    value={settings[i][key]}
                    onChange={(e) => change(i, key, e.target.valueAsNumber)}
                  />
                </label>
              ))}
            </fieldset>
          </div>
        ))}
      </div>
      <div
        hidden={body}
        className="flex flex-wrap items-center gap-4 border-t pt-3 text-sm"
      >
        <strong>Lip-sync</strong>
        <audio
          ref={audio}
          controls
          loop={false}
          src="/lipsync/count.mp3"
          aria-label="Đếm từ 1 đến 5"
          onPause={() => setAnalysis("Đã dừng")}
          onError={() => setAnalysis("Lỗi âm thanh")}
        />
        <span>{analysis}</span>
        <span className="text-xs text-muted-foreground">
          Mẫu ghép 1–5 ·{" "}
          <a
            className="underline"
            href="https://github.com/Jakobovski/free-spoken-digit-dataset"
          >
            FSDD / Jackson
          </a>{" "}
          ·{" "}
          <a
            className="underline"
            href="https://creativecommons.org/licenses/by-sa/4.0/"
          >
            CC BY-SA 4.0
          </a>
        </span>
      </div>
      <p hidden={body} className="text-xs text-muted-foreground">
        Khi nói, director ưu tiên khẩu hình. Thinking dùng biểu cảm riêng. Phát
        audio tạm thay tư thế nghe và suy nghĩ. FPS và thời gian khung hình là
        trung bình khi cả hai khung cùng chạy.
      </p>
    </>
  );
}
