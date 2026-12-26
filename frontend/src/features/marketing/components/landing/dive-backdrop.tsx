import type { Ref } from "react";
import { hugeText } from "../rolecue-landing-styles";
import { cn } from "@/lib/utils";

const FISH = "M0 14c12-12 28-12 40 0l12-9v18l-12-9C28 26 12 26 0 14z";
const SHOAL = [
  [0, 0],
  [60, 22],
  [118, 4],
  [30, 50],
  [104, 46],
  [164, 28],
] as const;

/** Everything behind the pictures: the water, which darkens with `--depth`, the light, the fish and the sea floor. */
export function DiveBackdrop({
  word,
  wordRef,
  fishRef,
  torchRef,
  waterRef,
}: {
  word: string;
  wordRef: Ref<HTMLDivElement>;
  fishRef: Ref<SVGSVGElement>;
  torchRef: Ref<HTMLDivElement>;
  waterRef: Ref<HTMLCanvasElement>;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      <div className="absolute inset-0 bg-[linear-gradient(var(--landing-sea),#4a8fe0)]" />
      <div className="absolute inset-0 bg-[linear-gradient(#2a62b4,#123a78)] opacity-[clamp(0,var(--depth)*2.2,1)]" />
      <div className="absolute inset-0 bg-[linear-gradient(#0d2a5a,var(--landing-deep))] opacity-[clamp(0,var(--depth)*2-0.9,1)]" />
      <div className="absolute inset-x-[-20%] top-[-10%] bottom-[20%] bg-[repeating-linear-gradient(104deg,transparent_0_90px,rgb(255_255_255/16%)_120px_170px,transparent_210px_330px)] mask-[linear-gradient(transparent_10%,black_38%,transparent_88%)] opacity-[calc(0.55-var(--depth)*0.5)] motion-safe:animate-sea-sway" />
      <div
        ref={wordRef}
        className={cn(
          "absolute top-1/2 left-0 text-[clamp(8rem,23vw,26rem)] whitespace-nowrap text-white/7.5 will-change-transform max-[860px]:top-[64%]",
          hugeText,
        )}
      >
        {word}
      </div>
      <svg
        ref={fishRef}
        viewBox="0 0 220 90"
        fill="currentColor"
        className="absolute top-0 left-0 w-55 text-white/28 will-change-transform motion-reduce:hidden max-[860px]:hidden"
      >
        {SHOAL.map(([x, y]) => (
          <path key={`${x}-${y}`} d={FISH} transform={`translate(${x} ${y})`} />
        ))}
      </svg>
      <svg
        viewBox="0 0 1440 300"
        preserveAspectRatio="none"
        className="absolute inset-x-0 bottom-0 h-[34vh] w-full translate-y-[calc((1-var(--depth))*24vh)] opacity-[clamp(0,var(--depth)*2.4-1.2,1)]"
      >
        <path
          fill="#0a2149"
          d="M0 170C160 90 300 110 430 160s250 60 400 0 260-90 360-40 170 60 250 20v160H0z"
        />
        <path
          fill="#061429"
          d="M0 240c200-60 380-40 560 0s360 40 520-10 260-30 360 0v70H0z"
        />
        <path
          fill="none"
          stroke="#134a72"
          strokeWidth="9"
          strokeLinecap="round"
          d="M120 250c-20-40 20-60 0-110M150 255c-14-30 16-50 4-86M1250 250c-22-46 22-70 0-128M1290 250c-14-34 16-54 4-96M1220 255c-10-24 12-40 2-66"
        />
      </svg>
      <canvas ref={waterRef} className="absolute inset-0 size-full" />
      <div
        ref={torchRef}
        className="absolute top-0 left-0 -m-112.5 size-225 rounded-full bg-[radial-gradient(circle,rgb(160_205_255/34%),rgb(120_180_255/12%)_38%,transparent_66%)] opacity-[clamp(0,var(--depth)*2-0.9,1)] will-change-transform motion-reduce:hidden"
      />
    </div>
  );
}
