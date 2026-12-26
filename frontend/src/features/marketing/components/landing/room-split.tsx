"use client";

import { useState, type CSSProperties } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { ChevronsLeftRight } from "lucide-react";
import { cn } from "@/lib/utils";

const label =
  "absolute bottom-6.5 z-10 rounded-full bg-white/94 px-4.5 py-2 text-[17px] font-bold text-(--rolecue-ink)";
const picture = "object-cover object-[50%_40%] select-none";

/**
 * Two rooms in one picture: the same interviewer in the same pose, with a line to drag between them. A native range
 * input lies over the picture, so the keyboard, touch and screen readers work without more code.
 */
export function RoomSplit() {
  const t = useTranslations("public.landing.rooms");
  const [share, setShare] = useState(50);
  return (
    <div
      style={{ "--share": `${share}%` } as CSSProperties}
      className="relative h-[min(100svh,56.25vw)] min-h-115 overflow-hidden select-none has-focus-visible:outline-4 has-focus-visible:-outline-offset-4 has-focus-visible:outline-(--landing-sun) max-[860px]:h-[78svh]"
    >
      <Image
        src="/landing/room-silicon-valley.webp"
        alt={t("siliconValleyAlt")}
        fill
        quality={90}
        sizes="max(100vw, 140svh)"
        className={picture}
        draggable={false}
      />
      <Image
        src="/landing/room-executive.webp"
        alt={t("executiveAlt")}
        fill
        quality={90}
        sizes="max(100vw, 140svh)"
        className={cn(
          picture,
          "[clip-path:inset(0_calc(100%-var(--share))_0_0)]",
        )}
        draggable={false}
      />
      <span className={cn(label, "left-[max(20px,calc((100vw-1240px)/2))]")}>
        Executive
      </span>
      <span className={cn(label, "right-[max(20px,calc((100vw-1240px)/2))]")}>
        Silicon Valley
      </span>
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-(--share) z-20 w-0.75 -translate-x-1/2 bg-white"
      >
        <span className="absolute top-1/2 left-1/2 grid size-16 -translate-1/2 place-items-center rounded-full bg-white text-(--rolecue-ink) shadow-[0_10px_34px_rgb(0_0_0/40%)]">
          <ChevronsLeftRight className="size-8" strokeWidth={2.2} />
        </span>
      </span>
      <input
        type="range"
        min={4}
        max={96}
        value={share}
        onChange={(event) => setShare(event.target.valueAsNumber)}
        aria-label={t("drag")}
        aria-valuetext={t("shareOfExecutive", { share })}
        className="absolute inset-0 z-30 m-0 size-full cursor-ew-resize touch-pan-y opacity-0"
      />
    </div>
  );
}
