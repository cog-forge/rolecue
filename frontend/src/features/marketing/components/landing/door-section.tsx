"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { FilmCaptions } from "./film-captions";
import { SoundToggle } from "./sound-toggle";
import { useScrollFilm } from "./use-scroll-film";
import { Wave } from "./wave";

/** The start of a real session, from the candidate's chair: the door opens and the interviewer walks in. */
export function DoorSection() {
  const t = useTranslations("public.landing.door");
  const voice = useRef<HTMLAudioElement>(null);
  const [sound, setSound] = useState(false);
  const say = () => {
    if (!voice.current) return;
    voice.current.currentTime = 0;
    // The browser may still refuse; the caption says the same.
    void voice.current.play().catch(() => undefined);
  };
  const { section, title, frame, canvas, caption, open, failed } =
    useScrollFilm(() => {
      if (sound) say();
    });
  const toggle = () => {
    // The greeting plays at once, so the visitor hears that the sound is on.
    if (sound) voice.current?.pause();
    else say();
    setSound(!sound);
  };

  return (
    <section
      ref={section}
      id="room"
      aria-labelledby="landing-door-title"
      className="relative h-[620vh] bg-(--rolecue-canvas) motion-reduce:h-auto"
    >
      <Wave shape="hanging" className="z-10 text-(--landing-sea-under)" />
      <div className="sticky top-0 h-svh overflow-hidden motion-reduce:relative">
        <h2
          ref={title}
          id="landing-door-title"
          className="absolute inset-x-5 top-[13%] m-0 text-center text-[clamp(40px,7vw,108px)] leading-[1.04] font-extrabold tracking-[-0.045em] text-balance text-(--rolecue-ink)"
        >
          {t("title")}
        </h2>
        <div
          ref={frame}
          className="absolute inset-0 bg-(--landing-night) [clip-path:inset(34%_14%_-2%_round_44px)] motion-reduce:[clip-path:none] max-[860px]:[clip-path:inset(34%_6%_-2%_round_44px)]"
        >
          <canvas
            ref={canvas}
            role="img"
            aria-label={t("alt")}
            className={cn(
              "absolute inset-0 size-full motion-reduce:hidden",
              failed && "hidden",
            )}
          />
          <Image
            src="/landing/room-executive.webp"
            alt={t("alt")}
            fill
            quality={90}
            sizes="100vw"
            className={cn(
              "object-cover motion-reduce:block",
              failed ? "block" : "hidden",
            )}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[46%] bg-[linear-gradient(transparent,rgb(4_2_1/78%))]"
          />
          <FilmCaptions current={caption} />
          <SoundToggle on={sound} shown={open} onToggle={toggle} />
          <audio ref={voice} src="/intro/hello.mp3" preload="none" />
        </div>
      </div>
    </section>
  );
}
